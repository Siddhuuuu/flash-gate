"use client";

import Link from "next/link";
import { ArrowRight, Copy, Pause, Play, Radio } from "lucide-react";
import EventPoster, { getPresetPosterForSlug } from "@/components/ui/EventPoster";
import InventoryBar from "@/components/ui/InventoryBar";
import { RollingNumber, TactileButton } from "@/components/motion";
import type { EventTelemetry, FlashEvent } from "@/lib/api";
import { useFeedback } from "@/lib/feedback";
import { cn, formatDateShort, formatPrice, statusBadgeClass } from "@/lib/utils";

export interface OrgEventRowProps {
  event: FlashEvent;
  telemetry?: EventTelemetry;
  busy?: boolean;
  onStatusAction: (event: FlashEvent) => void;
  onCopyLink: (event: FlashEvent) => void;
}

/**
 * Responsive organizer event item: renders a thumb-friendly Swiss card on mobile
 * and a hairline command row with poster thumbnail on desktop.
 */
export function OrgEventRow({
  event,
  telemetry,
  busy = false,
  onStatusAction,
  onCopyLink,
}: OrgEventRowProps) {
  const { playTap } = useFeedback();

  const available = telemetry
    ? telemetry.redis_available
    : (event.available_count ?? event.total_inventory);
  const queueDepth = telemetry ? telemetry.queue_depth : (event.queue_depth ?? 0);
  const reservedOrSold = Math.max(0, event.total_inventory - available);
  const posterSrc = event.banner_url || getPresetPosterForSlug(event.slug);

  const actionMeta =
    event.status === "draft"
      ? { label: "Publish", icon: Play, variant: "electric" as const }
      : event.status === "live"
      ? { label: "Pause", icon: Pause, variant: "secondary" as const }
      : event.status === "paused"
      ? { label: "Resume", icon: Play, variant: "electric" as const }
      : null;

  const inventorySummary = telemetry ? (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#A1A1AA]">
      <span>
        <span className="text-[#10B981] font-semibold">
          <RollingNumber value={telemetry.confirmed_count} /> confirmed
        </span>
        {telemetry.pending_holds_count > 0 && (
          <span className="text-[#F59E0B]">
            {" "}
            · {telemetry.pending_holds_count.toLocaleString("en-US")} held
          </span>
        )}
      </span>
      <span className="text-[#71717A]">
        {available.toLocaleString("en-US")} / {event.total_inventory.toLocaleString("en-US")} left
      </span>
    </div>
  ) : event.status === "draft" ? (
    <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#71717A]">
      <span>0 confirmed</span>
      <span>{event.total_inventory.toLocaleString("en-US")} capacity</span>
    </div>
  ) : (
    <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#A1A1AA]">
      <span>{reservedOrSold.toLocaleString("en-US")} Reserved / Sold</span>
      <span className="text-[#71717A]">{available.toLocaleString("en-US")} left</span>
    </div>
  );

  const revenueDisplay = telemetry
    ? formatPrice(telemetry.revenue_paise)
    : event.status === "draft"
    ? formatPrice(0)
    : "—";

  return (
    <div className="group border-b border-white/10 last:border-b-0 transition-colors hover:bg-white/[0.02]">
      {/* Mobile card (< md) */}
      <div className="md:hidden p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <Link
              href={`/org/events/${event.id}`}
              onClick={() => playTap()}
              className="shrink-0 no-underline"
            >
              <EventPoster
                aspect="square"
                bannerUrl={posterSrc}
                title={event.name}
                slug={event.slug}
                venue={event.venue}
                className="w-12 h-12 rounded-md border border-white/10"
              />
            </Link>
            <div className="min-w-0 flex-1">
              <Link
                href={`/org/events/${event.id}`}
                onClick={() => playTap()}
                className="block no-underline"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-display text-[15px] font-semibold text-[#F5F5F4] truncate">
                    {event.name}
                  </span>
                  <span className={cn("badge", statusBadgeClass(event.status))}>
                    {event.status === "live" && <span className="live-dot" />}
                    {event.status.replace("_", " ")}
                  </span>
                </div>
              </Link>
              <div className="mt-1 text-xs text-[#71717A] truncate">
                {event.venue || "No venue"} · {formatDateShort(event.starts_at)}
              </div>
              <div className="mt-0.5 text-[11px] font-mono-tabular text-[#52525B] truncate">
                /e/{event.slug}
              </div>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-mono uppercase tracking-wider text-[#71717A]">
              {telemetry ? "Confirmed Rev" : "Price"}
            </div>
            <div className="text-sm font-semibold font-mono-tabular text-[#F5F5F4] mt-0.5">
              {telemetry ? revenueDisplay : formatPrice(event.price_paise)}
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <InventoryBar
            available={available}
            total={event.total_inventory}
            showLabel={false}
            height={4}
          />
          {inventorySummary}
        </div>

        <div className="flex items-center justify-between gap-2 text-xs font-mono-tabular text-[#A1A1AA]">
          <span className="inline-flex items-center gap-1.5">
            <Radio
              size={12}
              className={queueDepth > 0 ? "text-[#D9FF00]" : "text-[#52525B]"}
            />
            {queueDepth > 0 ? `${queueDepth.toLocaleString("en-US")} queued` : "Queue idle"}
          </span>
          {telemetry && (
            <span
              className={cn(
                "text-[10px] px-1.5 py-0.5 rounded border",
                telemetry.in_sync
                  ? "text-[#10B981] bg-[#10B981]/10 border-[#10B981]/30"
                  : "text-[#EF4444] bg-[#EF4444]/10 border-[#EF4444]/30"
              )}
            >
              {telemetry.in_sync ? "IN SYNC" : "DRIFT"}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 pt-1">
          {actionMeta && (
            <TactileButton
              size="sm"
              variant={actionMeta.variant}
              loading={busy}
              onClick={() => onStatusAction(event)}
              className="flex-1"
            >
              <actionMeta.icon size={13} />
              {actionMeta.label}
            </TactileButton>
          )}
          <TactileButton
            size="sm"
            variant="secondary"
            onClick={() => onCopyLink(event)}
            aria-label={`Copy drop link for ${event.name}`}
          >
            <Copy size={13} />
            <span className="sr-only sm:not-sr-only">Copy</span>
          </TactileButton>
          <Link
            href={`/org/events/${event.id}`}
            onClick={() => playTap()}
            className="inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-lg text-xs font-semibold text-[#F5F5F4] bg-[#09090B] hover:border-[#D9FF00]/50 hover:text-[#D9FF00] border border-white/15 no-underline transition-colors shrink-0"
          >
            War Room
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      {/* Desktop row (>= md) */}
      <div className="hidden md:grid md:grid-cols-[minmax(0,1.65fr)_minmax(200px,1.05fr)_140px_auto] gap-5 items-center px-6 py-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <Link
            href={`/org/events/${event.id}`}
            onClick={() => playTap()}
            className="shrink-0 no-underline"
          >
            <EventPoster
              aspect="square"
              bannerUrl={posterSrc}
              title={event.name}
              slug={event.slug}
              venue={event.venue}
              className="w-11 h-11 rounded-md border border-white/10"
            />
          </Link>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5">
              <Link
                href={`/org/events/${event.id}`}
                onClick={() => playTap()}
                className="font-display text-sm font-semibold text-[#F5F5F4] hover:text-[#D9FF00] truncate no-underline transition-colors"
              >
                {event.name}
              </Link>
              <span className={cn("badge shrink-0", statusBadgeClass(event.status))}>
                {event.status === "live" && <span className="live-dot" />}
                {event.status.replace("_", " ")}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-[#71717A] truncate">
              <span className="truncate">{event.venue || "No venue"}</span>
              <span>·</span>
              <span className="shrink-0 font-mono-tabular">{formatDateShort(event.starts_at)}</span>
              <span>·</span>
              <span className="font-mono-tabular text-[#52525B] truncate">
                flashgate.live/e/{event.slug}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <InventoryBar
            available={available}
            total={event.total_inventory}
            showLabel={false}
            height={4}
          />
          {inventorySummary}
        </div>

        <div className="text-right">
          <div className="text-sm font-semibold font-mono-tabular text-[#F5F5F4]">
            {revenueDisplay}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-0.5">
            {queueDepth > 0 ? `${queueDepth.toLocaleString("en-US")} queued` : "0 queued"}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2">
          {actionMeta && (
            <TactileButton
              size="sm"
              variant={actionMeta.variant}
              loading={busy}
              onClick={() => onStatusAction(event)}
            >
              <actionMeta.icon size={13} />
              {actionMeta.label}
            </TactileButton>
          )}
          <button
            type="button"
            onClick={() => {
              playTap();
              onCopyLink(event);
            }}
            title="Copy drop link"
            aria-label={`Copy drop link for ${event.name}`}
            className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#09090B] hover:bg-white/[0.06] border border-white/10 hover:border-white/20 text-[#A1A1AA] hover:text-[#F5F5F4] transition-colors cursor-pointer"
          >
            <Copy size={14} />
          </button>
          <Link
            href={`/org/events/${event.id}`}
            onClick={() => playTap()}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg text-xs font-semibold text-[#F5F5F4] bg-[#09090B] hover:border-[#D9FF00]/50 hover:text-[#D9FF00] border border-white/15 no-underline transition-colors whitespace-nowrap"
          >
            Open War Room
            <ArrowRight size={13} />
          </Link>
        </div>
      </div>
    </div>
  );
}
