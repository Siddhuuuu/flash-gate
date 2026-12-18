import type { FlashEvent } from "@/lib/api";

export function getErrorInfo(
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

export function getAvail(event: FlashEvent): number {
  return Math.max(0, event.available_count ?? event.total_inventory);
}

export function isEventSoldOut(event: FlashEvent): boolean {
  return event.status === "sold_out" || getAvail(event) <= 0;
}

export function isEventLive(event: FlashEvent): boolean {
  return event.status === "live" && !isEventSoldOut(event);
}

export function getDropStatusMeta(event: FlashEvent) {
  const avail = getAvail(event);
  const queueDepth = Math.max(0, event.queue_depth ?? 0);
  const soldOut = isEventSoldOut(event);
  const isLive = event.status === "live" && !soldOut;
  const statusKey = soldOut ? "sold_out" : event.status;
  const badgeLabel = isLive
    ? `LIVE · ${avail.toLocaleString("en-US")} LEFT`
    : statusKey.replace("_", " ").toUpperCase();

  return {
    avail,
    queueDepth,
    soldOut,
    isLive,
    statusKey,
    badgeLabel,
  };
}
