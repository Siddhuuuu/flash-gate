import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatDistanceToNow, format } from "date-fns";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPrice(paise: number): string {
  if (paise === 0) return "Free";
  return `₹${(paise / 100).toFixed(0)}`;
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "TBD";
  try {
    return format(new Date(iso), "EEE, d MMM yyyy · h:mm a");
  } catch {
    return "TBD";
  }
}

export function formatDateShort(iso: string | undefined): string {
  if (!iso) return "TBD";
  try {
    return format(new Date(iso), "d MMM · h:mm a");
  } catch {
    return "TBD";
  }
}

export function formatRelative(iso: string): string {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true });
  } catch {
    return "";
  }
}

/** Returns the inventory bar color based on % remaining */
export function inventoryBarColor(available: number, total: number): string {
  const pct = total > 0 ? available / total : 0;
  if (pct > 0.4) return "#16A34A";   // green — plenty left
  if (pct > 0.15) return "#D97706";  // amber — running low
  return "#DC2626";                  // red — almost gone
}

/** Returns % sold for bar width */
export function soldPercent(available: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round(((total - available) / total) * 100));
}

export function estimatedWait(position: number, capacity = 200, intervalSeconds = 5): string {
  const minutes = Math.max(1, Math.round((position / capacity) * intervalSeconds / 60));
  if (minutes < 60) return `~${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  return `~${hours}h ${rem}m`;
}

export function formatCountdown(expiresAt: string): {
  text: string;
  state: "normal" | "amber" | "red" | "shake";
  totalSeconds: number;
} {
  const diff = Math.max(0, (new Date(expiresAt).getTime() - Date.now()) / 1000);
  const mins = Math.floor(diff / 60);
  const secs = Math.floor(diff % 60);
  const text = `${mins}:${String(secs).padStart(2, "0")}`;
  let state: "normal" | "amber" | "red" | "shake" = "normal";
  if (diff <= 30) state = "shake";
  else if (diff <= 60) state = "red";
  else if (diff <= 180) state = "amber";
  return { text, state, totalSeconds: diff };
}

export function statusBadgeClass(status: string): string {
  const map: Record<string, string> = {
    live: "badge-live",
    draft: "badge-draft",
    sold_out: "badge-sold-out",
    paused: "badge-paused",
    ended: "badge-draft",
    CONFIRMED: "badge-confirmed",
    PENDING: "badge-paused",
    EXPIRED: "badge-expired",
    FAILED: "badge-sold-out",
  };
  return map[status] || "badge-draft";
}

export function generateIdempotencyKey(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}
