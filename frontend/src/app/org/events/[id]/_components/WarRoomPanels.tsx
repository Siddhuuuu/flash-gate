"use client";

import { Flame } from "lucide-react";
import InventoryBar from "@/components/ui/InventoryBar";
import { RollingNumber, TactileButton } from "@/components/motion";
import type { FlashEvent } from "@/lib/api";
import { cn, formatDate, formatPrice } from "@/lib/utils";
import { WarRoomChart, type TelemetryPoint } from "../../../_components/WarRoomChart";

export interface WarRoomPanelsProps {
  event: FlashEvent;
  history: TelemetryPoint[];
  redisAvailable: number;
  totalInventory: number;
  confirmedCount: number;
  pendingHolds: number;
  reclaimedCount: number;
  onOpenStampede: () => void;
}

export function WarRoomPanels({
  event,
  history,
  redisAvailable,
  totalInventory,
  confirmedCount,
  pendingHolds,
  reclaimedCount,
  onOpenStampede,
}: WarRoomPanelsProps) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-4">
      <div className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <span className="label block">Real-Time Lock &amp; Queue Stream</span>
            <p className="text-xs text-[#71717A] mt-0.5">
              30-sample rolling window across Redis inventory, queue depth, holds, and confirmed sales.
            </p>
          </div>
          <span className="text-[11px] font-mono-tabular text-[#71717A] shrink-0">
            {history.length} / 30 samples
          </span>
        </div>

        <WarRoomChart data={history} />

        <div className="border-t border-white/10 pt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs font-mono-tabular">
            <span className="text-[#A1A1AA]">Pool Utilization</span>
            <span className="text-[#F5F5F4]">
              <RollingNumber value={redisAvailable} /> available of{" "}
              {totalInventory.toLocaleString("en-US")}
            </span>
          </div>
          <InventoryBar available={redisAvailable} total={totalInventory} showLabel={false} height={6} />
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#71717A]">
            <span className="text-[#10B981]">
              {confirmedCount.toLocaleString("en-US")} confirmed
            </span>
            <span className="text-[#F59E0B]">
              {pendingHolds.toLocaleString("en-US")} pending holds
            </span>
            <span>{reclaimedCount.toLocaleString("en-US")} reclaimed</span>
          </div>
        </div>
      </div>

      <div className="space-y-4">
        <div className="border border-white/10 rounded-lg bg-[#111114] overflow-hidden">
          <div className="px-5 py-3 border-b border-white/10 bg-[#09090B]">
            <span className="label">Drop Configuration</span>
          </div>
          <div className="divide-y divide-white/10">
            <DetailRow label="Event ID" value={event.id.slice(0, 8)} mono />
            <DetailRow label="Public Slug" value={`/e/${event.slug}`} mono />
            <DetailRow label="Schedule" value={formatDate(event.starts_at)} />
            <DetailRow label="Venue" value={event.venue || "Not specified"} />
            <DetailRow
              label="Total Capacity"
              value={totalInventory.toLocaleString("en-US")}
              mono
            />
            <DetailRow label="Ticket Price" value={formatPrice(event.price_paise)} mono />
            <DetailRow label="Created" value={formatDate(event.created_at)} />
          </div>
        </div>

        <div className="border border-white/10 rounded-lg bg-[#111114] p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#F5F5F4]">
            <Flame size={15} className="text-[#D9FF00]" />
            Stress-Test Atomic Locks Live
          </div>
          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            Launch synthetic buyers through the FIFO queue, Redis Lua holds, and Postgres locks —
            and watch expired holds get reclaimed live.
          </p>
          <TactileButton variant="acid" size="md" className="w-full" onClick={onOpenStampede}>
            <Flame size={14} />
            Open Stampede Simulator
          </TactileButton>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="px-5 py-3 flex items-center justify-between gap-4 text-xs sm:text-[13px]">
      <span className="text-[#71717A] shrink-0">{label}</span>
      <span
        className={cn(
          "text-[#F5F5F4] text-right truncate",
          mono && "font-mono-tabular text-[#A1A1AA]"
        )}
      >
        {value}
      </span>
    </div>
  );
}
