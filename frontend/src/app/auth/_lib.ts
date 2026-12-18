export function sanitizeRedirectPath(
  raw: string | null,
  fallback = "/events"
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith("/") ||
    trimmed.startsWith("//") ||
    trimmed.startsWith("/\\")
  ) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, "https://flashgate.local");
    if (parsed.origin !== "https://flashgate.local") {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function getAuthErrorInfo(
  err: unknown,
  fallback: string
): { status?: number; detail: string } {
  if (typeof err === "object" && err !== null && "response" in err) {
    const resp = (
      err as { response?: { status?: number; data?: { detail?: unknown } } }
    ).response;
    return {
      status: resp?.status,
      detail:
        typeof resp?.data?.detail === "string" && resp.data.detail.trim()
          ? resp.data.detail
          : fallback,
    };
  }
  return { detail: fallback };
}
