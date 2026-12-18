"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Copy,
  Download,
  ExternalLink,
  Flame,
  Pause,
  Play,
  Radio,
  RefreshCw,
  X,
  Zap,
} from "lucide-react";
import EventPoster, { getPresetPosterForSlug } from "@/components/ui/EventPoster";
import { SPRING_SNAPPY, TactileButton, useReducedMotionSafe } from "@/components/motion";
import type { FlashEvent } from "@/lib/api";
import { useFeedback } from "@/lib/feedback";
import { cn, formatDate, statusBadgeClass } from "@/lib/utils";

export interface ActiveSimulationState {
  simulationId: string;
  virtualUsers: number;
  abandonRate: number;
}

export interface WarRoomHeaderProps {
  event: FlashEvent;
  isPolling: boolean;
  onTogglePolling: () => void;
  onManualRefresh: () => void;
  actionLoading: boolean;
  exportLoading: boolean;
  confirmedCount: number;
  pendingHolds: number;
  queueDepth: number;
  totalInventory: number;
  activeSimulation: ActiveSimulationState | null;
  onDismissSimulation: () => void;
  telemetryError: string | null;
  onPublish: () => void;
  onPauseResume: () => void;
  onCopyLink: () => void;
  onExportCsv: () => void;
  onOpenStampede: () => void;
}

export function WarRoomHeader({
  event,
  isPolling,
  onTogglePolling,
  onManualRefresh,
  actionLoading,
  exportLoading,
  confirmedCount,
  pendingHolds,
  queueDepth,
  totalInventory,
  activeSimulation,
  onDismissSimulation,
  telemetryError,
  onPublish,
  onPauseResume,
  onCopyLink,
  onExportCsv,
  onOpenStampede,
}: WarRoomHeaderProps) {
  const { playTap } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  return (
    <>
      <header className="border border-white/10 rounded-lg bg-[#111114] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/10">
          <Link
            href="/org/events"
            onClick={() => playTap()}
            className="inline-flex items-center gap-1.5 min-h-[36px] text-xs font-mono-tabular text-[#71717A] hover:text-[#F5F5F4] no-underline transition-colors"
          >
            <ArrowLeft size={14} />
            ALL EVENTS
          </Link>
          <a
            href={`/e/${event.slug}`}
            target="_blank"
            rel="noreferrer"
            onClick={() => playTap()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded border border-white/10 bg-[#09090B] text-xs font-mono-tabular text-[#A1A1AA] hover:text-[#F5F5F4] hover:border-white/20 no-underline transition-colors"
          >
            <span>/e/{event.slug}</span>
            <ExternalLink size={12} />
          </a>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <EventPoster
              aspect="square"
              bannerUrl={event.banner_url || getPresetPosterForSlug(event.slug)}
              title={event.name}
              slug={event.slug}
              venue={event.venue}
              className="w-14 h-14 sm:w-16 sm:h-16 rounded-md border border-white/10 shrink-0"
            />
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F4] break-words">
                  {event.name}
                </h1>
                <span className={cn("badge", statusBadgeClass(event.status))}>
                  {event.status === "live" && <span className="live-dot" />}
                  {event.status.replace("_", " ")}
                </span>
              </div>
              <div className="text-xs font-mono-tabular text-[#71717A] truncate">
                {event.venue || "Venue TBD"} · {formatDate(event.starts_at)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playTap();
                onTogglePolling();
              }}
              className={cn(
                "inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg border text-xs font-mono-tabular font-semibold cursor-pointer transition-colors",
                isPolling
                  ? "bg-[#10B981]/10 border-[#10B981]/30 text-[#10B981]"
                  : "bg-[#F59E0B]/10 border-[#F59E0B]/30 text-[#F59E0B]"
              )}
            >
              <span
                className={cn(
                  "w-2 h-2 rounded-full",
                  isPolling ? "bg-[#10B981] animate-pulse" : "bg-[#F59E0B]"
                )}
              />
              <span>{isPolling ? "LIVE · 2s" : "PAUSED"}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playTap();
                onManualRefresh();
              }}
              aria-label="Poll telemetry now"
              title="Sync telemetry now"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#09090B] hover:bg-white/[0.06] border border-white/10 text-[#A1A1AA] hover:text-[#F5F5F4] cursor-pointer transition-colors"
            >
              <RefreshCw size={14} />
            </button>

            {event.status === "draft" && (
              <TactileButton
                variant="electric"
                size="sm"
                loading={actionLoading}
                onClick={onPublish}
              >
                <Play size={14} />
                Publish
              </TactileButton>
            )}

            {(event.status === "live" || event.status === "paused") && (
              <TactileButton
                variant="secondary"
                size="sm"
                loading={actionLoading}
                onClick={onPauseResume}
              >
                {event.status === "paused" ? <Play size={14} /> : <Pause size={14} />}
                {event.status === "paused" ? "Resume" : "Pause"}
              </TactileButton>
            )}

            <TactileButton variant="secondary" size="sm" onClick={onCopyLink}>
              <Copy size={14} />
              Copy Link
            </TactileButton>

            {confirmedCount > 0 && (
              <TactileButton
                variant="secondary"
                size="sm"
                loading={exportLoading}
                onClick={onExportCsv}
              >
                <Download size={14} />
                CSV
              </TactileButton>
            )}

            <TactileButton variant="acid" size="sm" onClick={onOpenStampede}>
              <Flame size={14} />
              Simulate Stampede
            </TactileButton>
          </div>
        </div>
      </header>

      <AnimatePresence>
        {activeSimulation && (
          <motion.div
            initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={SPRING_SNAPPY}
            className="p-4 rounded-lg bg-[#111114] border border-[#D9FF00]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-3">
              <div className="w-9 h-9 rounded-md bg-[#D9FF00]/15 border border-[#D9FF00]/35 flex items-center justify-center text-[#D9FF00] shrink-0">
                <Radio size={16} className="animate-pulse" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-[#F5F5F4]">
                    Stampede Active — Watching Live Redis &amp; Postgres Locks
                  </span>
                  <span className="text-[10px] font-mono-tabular uppercase px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] border border-[#10B981]/30">
                    {activeSimulation.virtualUsers} Users · {activeSimulation.abandonRate}% Abandon
                  </span>
                </div>
                <div className="text-xs text-[#A1A1AA] mt-0.5 font-mono-tabular">
                  Wave {activeSimulation.simulationId.slice(0, 8)} · Expiring holds reclaimed by reaper_worker
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                playTap();
                onDismissSimulation();
              }}
              aria-label="Dismiss stampede banner"
              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F5F5F4] hover:bg-white/[0.06] bg-transparent border-none cursor-pointer self-end sm:self-center shrink-0"
            >
              <X size={16} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {event.status === "sold_out" && (
        <div className="p-4 rounded-lg bg-[#111114] border border-[#10B981]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Zap size={17} className="text-[#10B981] shrink-0" />
            <div>
              <div className="text-sm font-semibold text-[#10B981]">
                All {totalInventory.toLocaleString("en-US")} tickets allocated — Zero oversells
              </div>
              <div className="text-xs font-mono-tabular text-[#A1A1AA] mt-0.5">
                {confirmedCount.toLocaleString("en-US")} confirmed ·{" "}
                {pendingHolds.toLocaleString("en-US")} pending holds ·{" "}
                {queueDepth.toLocaleString("en-US")} in queue
              </div>
            </div>
          </div>
          {confirmedCount > 0 && (
            <TactileButton
              variant="secondary"
              size="sm"
              loading={exportLoading}
              onClick={onExportCsv}
            >
              <Download size={14} />
              Export CSV
            </TactileButton>
          )}
        </div>
      )}

      {telemetryError && (
        <div className="p-3.5 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center gap-2.5 text-xs font-mono-tabular text-[#F59E0B]">
          <AlertTriangle size={15} className="shrink-0" />
          <span>Telemetry connection issue: {telemetryError}. Retrying on next tick.</span>
        </div>
      )}
    </>
  );
}
