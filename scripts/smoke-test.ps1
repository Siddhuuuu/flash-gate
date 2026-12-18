<#
.SYNOPSIS
  FlashGate Pre-Flight End-to-End Smoke Test (Windows PowerShell)
.DESCRIPTION
  Verifies Docker stack health, Nginx route disambiguation, PWA assets,
  payment_service isolation, demo auth, telemetry sync, and Stampede Simulator.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\smoke-test.ps1
#>
param(
  [string]$BaseUrl = "http://localhost:8000"
)

$ErrorActionPreference = "Stop"

function Assert-True {
  param([bool]$Condition, [string]$Message)
  if (-not $Condition) {
    Write-Host "[FAIL] $Message" -ForegroundColor Red
    exit 1
  }
  Write-Host "[PASS] $Message" -ForegroundColor Green
}

function Get-ResponseText {
  param($Response)
  if ($null -eq $Response -or $null -eq $Response.Content) {
    return ""
  }
  if ($Response.Content -is [byte[]]) {
    return [System.Text.Encoding]::UTF8.GetString($Response.Content)
  }
  return [string]$Response.Content
}

Write-Host "=== FlashGate Live Smoke Test ($BaseUrl) ===" -ForegroundColor Cyan

# 1. Container & Migrator Health (if running via docker compose)
if (Get-Command docker -ErrorAction SilentlyContinue) {
  Write-Host "Checking docker compose ps..." -ForegroundColor Gray
  docker compose ps
}

# 2. Gateway Health & PWA Assets
$health = Invoke-RestMethod -Uri "$BaseUrl/health" -Method Get
Assert-True ($health.status -eq "ok" -and $health.gateway -eq "nginx") "Nginx /health returns ok"

$manifestResp = Invoke-WebRequest -Uri "$BaseUrl/manifest.webmanifest" -UseBasicParsing
$manifestBody = Get-ResponseText $manifestResp
Assert-True ($manifestResp.StatusCode -eq 200 -and $manifestBody -match "FlashGate") "PWA /manifest.webmanifest returns HTTP 200"

$iconResp = Invoke-WebRequest -Uri "$BaseUrl/icon.svg" -UseBasicParsing
$iconBody = Get-ResponseText $iconResp
Assert-True ($iconResp.StatusCode -eq 200 -and $iconBody -match "<svg") "PWA /icon.svg returns HTTP 200"

$homeResp = Invoke-WebRequest -Uri "$BaseUrl/" -Headers @{ Accept = "text/html" } -UseBasicParsing
$homeBody = Get-ResponseText $homeResp
Assert-True ($homeResp.StatusCode -eq 200 -and $homeBody -match "viewport") "Home page / renders HTML with viewport meta"

# 3. Nginx Same-Origin Route Disambiguation & Internal Isolation
$eventsHtml = Invoke-WebRequest -Uri "$BaseUrl/events" -Headers @{ Accept = "text/html,application/xhtml+xml" } -UseBasicParsing
$eventsBody = Get-ResponseText $eventsHtml
Assert-True ($eventsHtml.StatusCode -eq 200 -and $eventsBody -match "<html") "Browser Accept: text/html on /events hits Next.js"

$ordersHtml = Invoke-WebRequest -Uri "$BaseUrl/orders" -Headers @{ Accept = "text/html,application/xhtml+xml" } -UseBasicParsing
$ordersBody = Get-ResponseText $ordersHtml
Assert-True ($ordersHtml.StatusCode -eq 200 -and $ordersBody -match "<html") "Browser Accept: text/html on /orders hits Next.js"

$ordersApiStatus = 0
try {
  Invoke-WebRequest -Uri "$BaseUrl/orders" -Headers @{ "X-FG-Client" = "api"; Accept = "application/json" } -UseBasicParsing | Out-Null
} catch {
  $ordersApiStatus = [int]$_.Exception.Response.StatusCode
}
Assert-True ($ordersApiStatus -eq 401 -or $ordersApiStatus -eq 403) "API X-FG-Client: api on /orders routes to order_service ($ordersApiStatus)"

$paymentsStatus = 0
try {
  Invoke-WebRequest -Uri "$BaseUrl/payments/charge" -Method Post -ContentType "application/json" -Body "{}" -UseBasicParsing | Out-Null
} catch {
  $paymentsStatus = [int]$_.Exception.Response.StatusCode
}
Assert-True ($paymentsStatus -eq 404 -or $paymentsStatus -eq 405) "Public /payments/charge is blocked by Nginx ($paymentsStatus)"

# 4. Demo Login (Organizer & Buyer)
$orgAuth = Invoke-RestMethod -Uri "$BaseUrl/auth/demo-login" -Method Post -ContentType "application/json" `
  -Headers @{ "X-FG-Client" = "api" } -Body '{"role":"organizer"}'
Assert-True (-not [string]::IsNullOrWhiteSpace($orgAuth.access_token)) "Demo organizer login returns access_token"

$buyerAuth = Invoke-RestMethod -Uri "$BaseUrl/auth/demo-login" -Method Post -ContentType "application/json" `
  -Headers @{ "X-FG-Client" = "api" } -Body '{"role":"buyer"}'
Assert-True (-not [string]::IsNullOrWhiteSpace($buyerAuth.access_token)) "Demo buyer login returns access_token"

# 5. Fetch Seeded Live Event
$events = Invoke-RestMethod -Uri "$BaseUrl/events" -Method Get -Headers @{ "X-FG-Client" = "api"; Accept = "application/json" }
$liveEvent = $events | Where-Object { $_.status -eq "live" } | Select-Object -First 1
if (-not $liveEvent) {
  $orgEvents = Invoke-RestMethod -Uri "$BaseUrl/org/events" -Method Get `
    -Headers @{ "X-FG-Client" = "api"; Authorization = "Bearer $($orgAuth.access_token)" }
  $liveEvent = $orgEvents | Where-Object { $_.status -eq "live" } | Select-Object -First 1
}
Assert-True ($null -ne $liveEvent) "Found a live event ($($liveEvent.slug) / $($liveEvent.id))"

# 6. Initial Telemetry Check
$orgHeaders = @{
  "X-FG-Client" = "api"
  Authorization = "Bearer $($orgAuth.access_token)"
}
$t1 = Invoke-RestMethod -Uri "$BaseUrl/org/events/$($liveEvent.id)/telemetry" -Method Get -Headers $orgHeaders
Assert-True ($t1.in_sync -eq $true) "Initial telemetry in_sync == true (Redis=$($t1.redis_available), PG=$($t1.postgres_available))"
Assert-True ($t1.oversell_count -eq 0) "Initial telemetry oversell_count == 0"

# 7. Launch Live Stampede Simulator (25 VUs, 30% abandon rate)
$simResp = Invoke-RestMethod -Uri "$BaseUrl/org/events/$($liveEvent.id)/simulate-stampede" -Method Post `
  -ContentType "application/json" -Headers $orgHeaders -Body '{"virtual_users":25,"abandon_rate":0.3}'
Assert-True ($simResp.started -eq $true -and $simResp.virtual_users -eq 25) "Stampede simulation started ($($simResp.simulation_id))"

Write-Host "Waiting 5s for synthetic stampede wave to exercise Redis Lua + Postgres optimistic lock..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

# 8. Post-Wave Telemetry Invariant Verification
$t2 = Invoke-RestMethod -Uri "$BaseUrl/org/events/$($liveEvent.id)/telemetry" -Method Get -Headers $orgHeaders
Assert-True ($t2.oversell_count -eq 0) "Post-stampede oversell_count == 0"
Assert-True ($t2.redis_available -eq $t2.postgres_available -and $t2.in_sync -eq $true) `
  "Post-stampede Redis == Postgres ($($t2.redis_available) == $($t2.postgres_available))"

Write-Host ""
Write-Host "ALL SMOKE CHECKS PASSED! Confirmed=$($t2.confirmed_count), Pending=$($t2.pending_holds_count), Reclaimed=$($t2.expired_reclaimed_count), Queue=$($t2.queue_depth)" -ForegroundColor Green
