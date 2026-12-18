"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowLeft, Volume2, VolumeX } from "lucide-react";
import {
  RollingNumber,
  SPRING_SNAPPY,
  useReducedMotionSafe,
} from "@/components/motion";
import { EventPoster } from "@/components/ui/EventPoster";
import type { FlashEvent } from "@/lib/api";
import { useFeedback } from "@/lib/feedback";
import { cn, estimatedWait } from "@/lib/utils";

export type ConnectionState = "connecting" | "connected" | "reconnecting";

export type QueuePhase = "waiting" | "admitted" | "hold_error";

export type WSMessage =
  | { type: "position"; position: number; queue_depth: number; estimated_wait_minutes: number; event_id: string }
  | { type: "admitted"; token?: string; admission_token?: string; event_id?: string }
  | { type: "not_in_queue" };

export type QueueStatusResponse =
  | { status: "admitted"; position: number; admission_token: string; event_id: string }
  | { status: "queued"; position: number; queue_depth?: number; estimated_wait_minutes?: number; event_id?: string }
  | { status: "not_queued"; position: null };

export interface DepartureBoardProps {
  event: FlashEvent;
  slug: string;
  position: number | null;
  queueDepth: number | null;
  waitMinutes: number | null;
  connectionState: ConnectionState;
}

function formatQueuePosition(pos: number): string {
  if (pos >= 1000) return pos.toLocaleString("en-US");
  return String(pos).padStart(3, "0");
}

function ConnectionReadout({ state }: { state: ConnectionState }) {
  const reducedMotion = useReducedMotionSafe();

  const config =
    state === "connected"
      ? {
          dot: "bg-[#10B981]",
          text: "text-[#10B981]",
          label: "WS LIVE",
          pulse: true,
        }
      : state === "connecting"
      ? {
          dot: "bg-[#F59E0B]",
          text: "text-[#F59E0B]",
          label: "CONNECTING",
          pulse: false,
        }
      : {
          dot: "bg-[#F59E0B]",
          text: "text-[#F59E0B]",
          label: "RECONNECTING",
          pulse: true,
        };

  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 min-h-[44px] px-3 border border-white/10 bg-[#111114] font-mono-tabular text-[11px] uppercase tracking-[0.12em]"
    >
      <span
        className={cn(
          "h-2 w-2 rounded-full shrink-0",
          config.dot,
          config.pulse && !reducedMotion && "animate-pulse"
        )}
      />
      <span className={cn("font-semibold whitespace-nowrap", config.text)}>
        {config.label}
      </span>
    </div>
  );
}

export function SoundToggleControl() {
  const { soundEnabled, toggleSound } = useFeedback();

  return (
    <button
      type="button"
      onClick={toggleSound}
      aria-label={soundEnabled ? "Mute tactile audio" : "Enable tactile audio"}
      className={cn(
        "inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[44px] px-3 border border-white/10 font-mono-tabular text-[11px] uppercase tracking-[0.12em] transition-colors cursor-pointer",
        soundEnabled
          ? "bg-[#111114] text-[#F5F5F4] hover:border-white/25"
          : "bg-[#09090B] text-[#71717A] hover:border-white/20 hover:text-[#A1A1AA]"
      )}
    >
      {soundEnabled ? (
        <Volume2 size={15} className="text-[#10B981] shrink-0" />
      ) : (
        <VolumeX size={15} className="text-[#71717A] shrink-0" />
      )}
      <span className="hidden sm:inline">{soundEnabled ? "SFX ON" : "MUTED"}</span>
    </button>
  );
}

export function DepartureBoard({
  event,
  slug,
  position,
  queueDepth,
  waitMinutes,
  connectionState,
}: DepartureBoardProps) {
  const { playTap } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const progressPercent =
    position !== null && queueDepth !== null && queueDepth > 0
      ? Math.min(
          98,
          Math.max(4, Math.round((1 - (position - 1) / Math.max(queueDepth, 1)) * 100))
        )
      : position === 1
      ? 98
      : 6;

  const displayWait =
    waitMinutes !== null
      ? `~${waitMinutes} MIN`
      : position !== null
      ? estimatedWait(position).toUpperCase()
      : "—";

  const isApproaching = position !== null && position <= 5;
  const gateStatus =
    event.status !== "live"
      ? { label: "LOCKED", color: "text-[#EF4444]" }
      : isApproaching
      ? { label: "ADMITTING", color: "text-[#10B981]" }
      : { label: "HOLDING", color: "text-[#F59E0B]" };

  return (
    <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
      {/* Top Strip: Poster Thumbnail + Event Title + WS Status + Sound Toggle */}
      <header className="sticky top-0 z-30 w-full bg-[#09090B] border-b border-white/10 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 shrink-0 border border-white/10 overflow-hidden bg-[#111114]">
              <EventPoster
                bannerUrl={event.banner_url}
                title={event.name}
                slug={event.slug}
                venue={event.venue}
                aspect="square"
              />
            </div>

            <div className="min-w-0">
              <div className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#71717A] truncate">
                FLASHGATE // WAITING ROOM
              </div>
              <h1 className="font-display text-sm sm:text-base font-bold tracking-tight text-[#F5F5F4] truncate">
                {event.name}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ConnectionReadout state={connectionState} />
            <SoundToggleControl />
          </div>
        </div>
      </header>

      {/* Main Swiss Departure Board Grid */}
      <main className="flex-1 flex flex-col justify-center w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-10 pb-safe">
        <div className="border border-white/10 bg-[#09090B]">
          {/* Board Metadata Strip */}
          <div className="px-4 sm:px-6 py-3 border-b border-white/10 bg-[#111114] flex items-center justify-between gap-3 font-mono-tabular text-[10px] sm:text-[11px] uppercase tracking-[0.14em] text-[#A1A1AA]">
            <span className="truncate">
              TERMINAL // {event.venue ? event.venue.toUpperCase() : "GATE 01"}
            </span>
            <span className="shrink-0 text-[#71717A]">FIFO TIMESTAMP LOCKED</span>
          </div>

          {/* Primary Split-Flap Readout Cell */}
          <div className="px-4 sm:px-8 py-10 sm:py-14 flex flex-col items-center justify-center text-center bg-[#09090B]">
            <span className="font-mono-tabular text-[10px] sm:text-[11px] uppercase tracking-[0.2em] text-[#71717A] mb-5">
              QUEUE POSITION
            </span>

            <div className="w-full max-w-md border-y border-white/10 py-6 sm:py-8 flex items-center justify-center">
              {position === null ? (
                <div className="font-mono-tabular text-6xl sm:text-8xl font-semibold tracking-tighter text-[#52525B] leading-none">
                  #---
                </div>
              ) : (
                <motion.div
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={SPRING_SNAPPY}
                >
                  <RollingNumber
                    value={position}
                    prefix="#"
                    format={formatQueuePosition}
                    className="font-mono-tabular text-6xl sm:text-8xl font-semibold tracking-tighter text-[#F5F5F4] leading-none"
                  />
                </motion.div>
              )}
            </div>

            {/* Ultra-Thin 2px Progress Rail */}
            <div className="w-full max-w-md mt-6">
              <div className="flex items-center justify-between font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#71717A] mb-2">
                <span>FRONT PROXIMITY</span>
                <span className={isApproaching ? "text-[#10B981]" : "text-[#D9FF00]"}>
                  {position !== null ? `${progressPercent}%` : "SYNCING"}
                </span>
              </div>
              <div className="h-[2px] w-full bg-white/10 overflow-hidden">
                <motion.div
                  className={cn(
                    "h-full",
                    isApproaching ? "bg-[#10B981]" : "bg-[#D9FF00]"
                  )}
                  initial={false}
                  animate={{ width: `${progressPercent}%` }}
                  transition={
                    reducedMotion
                      ? { duration: 0 }
                      : { duration: 0.45, ease: "easeOut" }
                  }
                />
              </div>
            </div>
          </div>

          {/* 3-Column Swiss Telemetry Row */}
          <div className="grid grid-cols-3 border-t border-white/10 divide-x divide-white/10 bg-[#111114]">
            <div className="px-2.5 py-4 sm:px-6 sm:py-5">
              <div className="font-mono-tabular text-[9px] sm:text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-1.5 truncate">
                TOTAL IN QUEUE
              </div>
              <div className="font-mono-tabular text-lg sm:text-2xl font-semibold text-[#F5F5F4] leading-none">
                {queueDepth !== null ? (
                  <RollingNumber
                    value={queueDepth}
                    className="font-mono-tabular text-lg sm:text-2xl font-semibold text-[#F5F5F4]"
                  />
                ) : (
                  "—"
                )}
              </div>
            </div>

            <div className="px-2.5 py-4 sm:px-6 sm:py-5">
              <div className="font-mono-tabular text-[9px] sm:text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-1.5 truncate">
                EST. ADMIT WINDOW
              </div>
              <div className="font-mono-tabular text-lg sm:text-2xl font-semibold text-[#F5F5F4] leading-none truncate">
                {displayWait}
              </div>
            </div>

            <div className="px-2.5 py-4 sm:px-6 sm:py-5">
              <div className="font-mono-tabular text-[9px] sm:text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-1.5 truncate">
                GATE STATUS
              </div>
              <div
                className={cn(
                  "font-mono-tabular text-lg sm:text-2xl font-semibold leading-none truncate",
                  gateStatus.color
                )}
              >
                {gateStatus.label}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Guidance + Leave Control */}
        <div className="mt-5 flex flex-col sm:flex-row items-center justify-between gap-3 px-1">
          <p className="font-mono-tabular text-[11px] uppercase tracking-[0.1em] text-[#71717A] text-center sm:text-left">
            KEEP WINDOW OPEN · 10:00 HOLD LOCKS AUTOMATICALLY ON ADMIT
          </p>

          <Link
            href={`/e/${slug}`}
            onClick={() => playTap()}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 border border-white/10 bg-[#111114] hover:border-white/25 text-xs font-mono-tabular uppercase tracking-[0.1em] text-[#A1A1AA] hover:text-[#F5F5F4] no-underline transition-colors shrink-0"
          >
            <ArrowLeft size={13} />
            Leave Queue
          </Link>
        </div>
      </main>
    </div>
  );
}
