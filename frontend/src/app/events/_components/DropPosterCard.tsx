"use client";

import Link from "next/link";
import { Users } from "lucide-react";
import EventPoster from "@/components/ui/EventPoster";
import InventoryBar from "@/components/ui/InventoryBar";
import { RollingNumber, TiltCard } from "@/components/motion";
import type { FlashEvent } from "@/lib/api";
import { cn, formatDateShort, formatPrice, statusBadgeClass } from "@/lib/utils";
import { getDropStatusMeta } from "./drop-utils";

export interface DropPosterCardProps {
  event: FlashEvent;
  onNavigate?: () => void;
  headingAs?: "h2" | "h3";
}

export function DropPosterCard({
  event,
  onNavigate,
  headingAs = "h3",
}: DropPosterCardProps) {
  const { avail, queueDepth, isLive, statusKey, badgeLabel } =
    getDropStatusMeta(event);
  const Heading = headingAs;

  return (
    <Link
      href={`/e/${event.slug}`}
      onClick={onNavigate}
      className="block h-full no-underline group"
    >
      <TiltCard
        maxTilt={2.5}
        spotlightColor={
          isLive ? "rgba(217, 255, 0, 0.08)" : "rgba(255, 255, 255, 0.05)"
        }
        className="h-full bg-[#09090B] border-white/10 hover:border-white/25"
      >
        <EventPoster
          bannerUrl={event.banner_url}
          title={event.name}
          slug={event.slug}
          venue={event.venue}
          aspect="portrait"
        >
          <div className="flex flex-col justify-end h-full p-4">
            <div className="flex items-center justify-between gap-2">
              {isLive ? (
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] bg-[#D9FF00] text-[#09090B] font-mono-tabular text-[10px] font-bold uppercase tracking-[0.08em]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#09090B]" />
                  {badgeLabel}
                </span>
              ) : (
                <span className={cn("badge", statusBadgeClass(statusKey))}>
                  {badgeLabel}
                </span>
              )}

              <span className="font-mono-tabular text-xs font-semibold px-2 py-0.5 rounded-[4px] bg-[#09090B]/85 backdrop-blur-sm border border-white/15 text-[#F5F5F4] shrink-0">
                {formatPrice(event.price_paise)}
              </span>
            </div>

            <Heading className="font-display text-lg font-bold text-[#F5F5F4] leading-[1.15] mt-2.5 line-clamp-2 group-hover:text-[#D9FF00] transition-colors">
              {event.name}
            </Heading>

            {(event.starts_at || event.venue) && (
              <div className="mt-1.5 flex items-center gap-2 text-xs text-[#A1A1AA] min-w-0">
                {event.starts_at && (
                  <span className="font-mono-tabular text-[11px] text-[#D4D4D8] shrink-0">
                    {formatDateShort(event.starts_at)}
                  </span>
                )}
                {event.starts_at && event.venue && (
                  <span className="text-[#71717A]" aria-hidden="true">
                    ·
                  </span>
                )}
                {event.venue && <span className="truncate">{event.venue}</span>}
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-white/10">
              <InventoryBar
                available={avail}
                total={event.total_inventory}
                showLabel={false}
                height={2}
              />
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                <span className="text-[#F5F5F4] font-medium inline-flex items-center gap-1">
                  <RollingNumber value={avail} />
                  <span className="text-[#71717A]">left</span>
                </span>
                {queueDepth > 0 ? (
                  <span className="text-[#D9FF00] inline-flex items-center gap-1">
                    <Users size={11} />
                    <RollingNumber value={queueDepth} suffix=" queued" />
                  </span>
                ) : (
                  <span className="text-[#71717A]">
                    {event.total_inventory.toLocaleString("en-US")} cap
                  </span>
                )}
              </div>
            </div>
          </div>
        </EventPoster>
      </TiltCard>
    </Link>
  );
}
