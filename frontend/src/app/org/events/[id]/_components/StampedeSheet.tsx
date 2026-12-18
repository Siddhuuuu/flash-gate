"use client";

import { AlertTriangle, Flame } from "lucide-react";
import { BottomSheet, TactileButton } from "@/components/motion";
import type { FlashEvent } from "@/lib/api";

export interface StampedeSheetProps {
  open: boolean;
  onClose: () => void;
  eventStatus: FlashEvent["status"];
  virtualUsers: number;
  onVirtualUsersChange: (value: number) => void;
  abandonPercent: number;
  onAbandonPercentChange: (value: number) => void;
  submitting: boolean;
  onLaunch: () => void;
}

export function StampedeSheet({
  open,
  onClose,
  eventStatus,
  virtualUsers,
  onVirtualUsersChange,
  abandonPercent,
  onAbandonPercentChange,
  submitting,
  onLaunch,
}: StampedeSheetProps) {
  const expectedConfirms = Math.round(virtualUsers * (1 - abandonPercent / 100));
  const expectedAbandons = virtualUsers - expectedConfirms;

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Simulate Flash Stampede"
      description="Push concurrent synthetic buyers through queue admission, Redis Lua holds, and Postgres locks."
    >
      <div className="space-y-4">
        {eventStatus !== "live" && eventStatus !== "sold_out" && (
          <div className="p-3.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/35 text-xs text-[#F59E0B] flex items-start gap-2.5">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <div>
              This event is currently{" "}
              <strong className="uppercase font-mono-tabular">{eventStatus}</strong>. Publish it
              first so synthetic buyers can enter the live queue.
            </div>
          </div>
        )}

        {/* Virtual Users Slider */}
        <div className="p-4 rounded-lg bg-[#09090B] border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sim-users" className="text-sm font-semibold text-[#F5F5F4]">
              Virtual Users
            </label>
            <span className="px-2.5 py-1 rounded bg-[#D9FF00] text-sm font-bold font-mono-tabular text-[#09090B]">
              {virtualUsers}
            </span>
          </div>
          <input
            id="sim-users"
            type="range"
            min={10}
            max={150}
            step={5}
            value={virtualUsers}
            onChange={(e) => onVirtualUsersChange(Number(e.target.value))}
            className="w-full h-7 cursor-pointer accent-[#D9FF00]"
          />
          <div className="flex justify-between text-[11px] font-mono-tabular text-[#71717A]">
            <span>10 buyers</span>
            <span>80 buyers</span>
            <span>150 buyers</span>
          </div>
        </div>

        {/* Checkout Abandon Rate Slider */}
        <div className="p-4 rounded-lg bg-[#09090B] border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="sim-abandon" className="text-sm font-semibold text-[#F5F5F4]">
              Checkout Abandon Rate
            </label>
            <span className="px-2.5 py-1 rounded bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-sm font-bold font-mono-tabular text-[#F59E0B]">
              {abandonPercent}%
            </span>
          </div>
          <input
            id="sim-abandon"
            type="range"
            min={0}
            max={80}
            step={5}
            value={abandonPercent}
            onChange={(e) => onAbandonPercentChange(Number(e.target.value))}
            className="w-full h-7 cursor-pointer accent-[#F59E0B]"
          />
          <div className="flex justify-between text-[11px] font-mono-tabular text-[#71717A]">
            <span>0% (all pay)</span>
            <span>40%</span>
            <span>80% (reaper test)</span>
          </div>
        </div>

        {/* Wave Forecast */}
        <div className="grid grid-cols-2 gap-px bg-white/10 border border-white/10 rounded-lg overflow-hidden text-xs font-mono-tabular">
          <div className="p-3.5 bg-[#09090B]">
            <div className="text-[10px] uppercase tracking-[0.08em] text-[#71717A]">
              Projected Confirms
            </div>
            <div className="text-base font-semibold text-[#10B981] mt-1">
              ~{expectedConfirms} orders
            </div>
          </div>
          <div className="p-3.5 bg-[#09090B]">
            <div className="text-[10px] uppercase tracking-[0.08em] text-[#71717A]">
              Pending → Reaped
            </div>
            <div className="text-base font-semibold text-[#F59E0B] mt-1">
              ~{expectedAbandons} holds (15s TTL)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <TactileButton
            variant="secondary"
            size="md"
            disabled={submitting}
            onClick={onClose}
          >
            Cancel
          </TactileButton>
          <TactileButton
            variant="acid"
            size="md"
            loading={submitting}
            onClick={onLaunch}
            className="flex-1"
          >
            <Flame size={15} />
            Launch {virtualUsers}-User Wave
          </TactileButton>
        </div>
      </div>
    </BottomSheet>
  );
}
