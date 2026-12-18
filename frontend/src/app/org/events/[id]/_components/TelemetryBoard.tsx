"use client";

import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  IndianRupee,
  Lock,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  TicketCheck,
  Timer,
  Users,
} from "lucide-react";
import { RollingNumber } from "@/components/motion";
import { cn, formatPrice } from "@/lib/utils";

export interface TelemetryBoardProps {
  totalInventory: number;
  redisAvailable: number;
  postgresAvailable: number;
  inSync: boolean;
  oversellCount: number;
  reaperLastIso: string | null;
  reaperStatusText: string;
  reclaimedCount: number;
  cancelledCount: number;
  queueDepth: number;
  activeSlots: number;
  pendingHolds: number;
  confirmedCount: number;
  revenuePaise: number;
  pricePaise: number;
  lastUpdatedText: string;
}

export function TelemetryBoard({
  totalInventory,
  redisAvailable,
  postgresAvailable,
  inSync,
  oversellCount,
  reaperLastIso,
  reaperStatusText,
  reclaimedCount,
  cancelledCount,
  queueDepth,
  activeSlots,
  pendingHolds,
  confirmedCount,
  revenuePaise,
  pricePaise,
  lastUpdatedText,
}: TelemetryBoardProps) {
  const driftDelta = Math.abs(redisAvailable - postgresAvailable);

  return (
    <section
      aria-label="Live telemetry board"
      className="border border-white/10 rounded-lg bg-[#09090B] overflow-hidden"
    >
      {/* Swiss Board Header Strip */}
      <div className="px-4 py-2 border-b border-white/10 bg-[#111114] flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono-tabular uppercase tracking-[0.12em] text-[#71717A]">
        <span>DISTRIBUTED INVARIANTS // REDIS LUA + POSTGRES ROW LOCK</span>
        <span>SAMPLE {lastUpdatedText}</span>
      </div>

      {/* Parity & Integrity Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-px bg-white/10 border-b border-white/10">
        {/* REDIS AVAILABLE */}
        <div className="bg-[#09090B] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
            <span>REDIS AVAILABLE</span>
            <Database size={12} className="text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-tabular text-2xl sm:text-[28px] font-semibold leading-none text-[#F5F5F4] mt-2.5">
            <RollingNumber value={redisAvailable} />
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2">
            Lua atomic pool
          </div>
        </div>

        {/* POSTGRES AVAILABLE */}
        <div className="bg-[#09090B] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
            <span>POSTGRES AVAILABLE</span>
            <Database size={12} className="text-[#71717A] shrink-0" />
          </div>
          <div className="font-mono-tabular text-2xl sm:text-[28px] font-semibold leading-none text-[#F5F5F4] mt-2.5">
            <RollingNumber value={postgresAvailable} />
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2">
            Row version lock
          </div>
        </div>

        {/* PARITY */}
        <div className="bg-[#09090B] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
            <span>PARITY</span>
            {inSync ? (
              <CheckCircle2 size={13} className="text-[#10B981] shrink-0" />
            ) : (
              <AlertTriangle size={13} className="text-[#EF4444] shrink-0" />
            )}
          </div>
          <div
            className={cn(
              "font-mono-tabular text-xl sm:text-2xl font-bold leading-none mt-2.5 tracking-tight",
              inSync ? "text-[#10B981]" : "text-[#EF4444]"
            )}
          >
            {inSync ? "IN SYNC" : "DRIFT"}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2">
            {inSync ? "Redis == Postgres" : `Delta ${driftDelta.toLocaleString("en-US")}`}
          </div>
        </div>

        {/* OVERSELLS */}
        <div className="bg-[#09090B] p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
            <span>OVERSELLS</span>
            {oversellCount === 0 ? (
              <ShieldCheck size={13} className="text-[#10B981] shrink-0" />
            ) : (
              <ShieldAlert size={13} className="text-[#EF4444] shrink-0" />
            )}
          </div>
          <div
            className={cn(
              "font-mono-tabular text-2xl sm:text-[28px] font-semibold leading-none mt-2.5",
              oversellCount === 0 ? "text-[#10B981]" : "text-[#EF4444]"
            )}
          >
            <RollingNumber value={oversellCount} />
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2 truncate">
            {(confirmedCount + pendingHolds).toLocaleString("en-US")} /{" "}
            {totalInventory.toLocaleString("en-US")} cap
          </div>
        </div>

        {/* REAPER HEARTBEAT */}
        <div className="bg-[#09090B] p-4 sm:p-5 col-span-2 sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
            <span>REAPER HEARTBEAT</span>
            <Timer
              size={13}
              className={reaperLastIso ? "text-[#10B981] shrink-0" : "text-[#F59E0B] shrink-0"}
            />
          </div>
          <div className="font-mono-tabular text-base sm:text-lg font-semibold leading-tight text-[#F5F5F4] mt-2.5 truncate">
            {reaperStatusText}
          </div>
          <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2 truncate">
            {reaperLastIso ? "Hold expiry sweep active" : "Key reaper:heartbeat empty"}
          </div>
        </div>
      </div>

      {/* Live Flow Counters Row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-px bg-white/10">
        <FlowCell
          label="QUEUE DEPTH"
          value={queueDepth}
          subtext="Waiting room"
          icon={<Users size={12} className="text-[#71717A]" />}
        />
        <FlowCell
          label="ACTIVE SLOTS"
          value={activeSlots}
          subtext="Admitted checkout"
          icon={<Activity size={12} className="text-[#71717A]" />}
        />
        <FlowCell
          label="PENDING HOLDS"
          value={pendingHolds}
          subtext="Unpaid TTL locks"
          valueClassName={pendingHolds > 0 ? "text-[#F59E0B]" : "text-[#F5F5F4]"}
          icon={
            <Lock
              size={12}
              className={pendingHolds > 0 ? "text-[#F59E0B]" : "text-[#71717A]"}
            />
          }
        />
        <FlowCell
          label="CONFIRMED SOLD"
          value={confirmedCount}
          subtext={`of ${totalInventory.toLocaleString("en-US")} total`}
          valueClassName="text-[#10B981]"
          icon={<TicketCheck size={12} className="text-[#10B981]" />}
        />
        <FlowCell
          label="RECLAIMED"
          value={reclaimedCount}
          subtext={
            cancelledCount > 0
              ? `${cancelledCount.toLocaleString("en-US")} cancelled`
              : "Expired holds freed"
          }
          icon={<RotateCcw size={12} className="text-[#71717A]" />}
        />
        <FlowCell
          label="CONFIRMED REVENUE"
          value={formatPrice(revenuePaise)}
          subtext={
            pricePaise === 0 ? "Free drop" : `${formatPrice(pricePaise)} / ticket`
          }
          valueClassName="text-[#10B981]"
          icon={<IndianRupee size={12} className="text-[#10B981]" />}
        />
      </div>
    </section>
  );
}

function FlowCell({
  label,
  value,
  subtext,
  valueClassName = "text-[#F5F5F4]",
  icon,
}: {
  label: string;
  value: number | string;
  subtext: string;
  valueClassName?: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-[#09090B] px-4 py-4">
      <div className="flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.1em] text-[#71717A]">
        <span className="truncate">{label}</span>
        <span className="shrink-0">{icon}</span>
      </div>
      <div
        className={cn(
          "font-mono-tabular text-xl sm:text-2xl font-semibold leading-none mt-2",
          valueClassName
        )}
      >
        <RollingNumber value={value} />
      </div>
      <div className="text-[11px] font-mono-tabular text-[#71717A] mt-2 truncate">
        {subtext}
      </div>
    </div>
  );
}
