"use client";

import axios from "axios";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";
import {
  SPRING_SMOOTH,
  SPRING_SNAPPY,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { EventPoster } from "@/components/ui/EventPoster";
import type { FlashEvent } from "@/lib/api";
import { useFeedback } from "@/lib/feedback";
import { SoundToggleControl } from "./DepartureBoard";

export interface HoldErrorState {
  title: string;
  message: string;
  canRetry: boolean;
  codeLabel?: string;
}

export function getQueueApiError(err: unknown): { status?: number; detail?: string } {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { detail?: string } | undefined;
    return { status: err.response?.status, detail: data?.detail };
  }
  if (err instanceof Error) return { detail: err.message };
  return {};
}

export function buildClosedQueueError(status: FlashEvent["status"]): HoldErrorState {
  return {
    codeLabel: status === "sold_out" ? "410 · SOLD OUT" : "QUEUE CLOSED",
    title: status === "sold_out" ? "Drop Sold Out" : "Waiting Room Closed",
    message:
      status === "sold_out"
        ? "All available passes for this event have already been claimed."
        : `This event is currently ${status.replace("_", " ")} and not admitting queue entries.`,
    canRetry: false,
  };
}

export function buildHoldErrorState(
  status: number | undefined,
  detail: string | undefined
): HoldErrorState {
  const detailLower = (detail || "").toLowerCase();
  const isSoldOut =
    detailLower.includes("sold out") ||
    detailLower.includes("not accepting orders") ||
    status === 410;
  const isTransientConflict = (status === 503 || status === 409) && !isSoldOut;

  return {
    codeLabel:
      status === 410
        ? "410 · ADMISSION EXPIRED"
        : status === 409
        ? isSoldOut
          ? "409 · SOLD OUT"
          : "409 · SLOT CONFLICT"
        : isSoldOut
        ? "DROP SOLD OUT"
        : "HOLD LOCK FAILED",
    title:
      status === 410
        ? "Admission Window Expired"
        : isSoldOut
        ? "Drop Sold Out"
        : "Hold Lock Failed",
    message:
      detail ||
      (isSoldOut
        ? "All passes were reserved moments before your slot could lock inventory."
        : "We could not lock your 10:00 checkout hold. Return to the drop to check availability."),
    canRetry: isTransientConflict,
  };
}

export function QueueStatusSpinner({ label }: { label: string }) {
  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex flex-col items-center justify-center p-6">
      <div className="w-10 h-10 border-2 border-white/10 border-t-[#10B981] rounded-full animate-spin" />
      <p className="mt-4 font-mono-tabular text-xs uppercase tracking-[0.16em] text-[#71717A]">
        {label}
      </p>
    </div>
  );
}

export function QueueDropErrorView({ message }: { message: string | null }) {
  const { playTap } = useFeedback();

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex items-center justify-center p-6">
      <div className="w-full max-w-md border border-white/10 bg-[#111114] p-7 text-center">
        <div className="w-11 h-11 border border-[#EF4444]/30 bg-[#EF4444]/10 flex items-center justify-center mx-auto mb-4 text-[#EF4444]">
          <AlertTriangle size={20} />
        </div>
        <h1 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
          Drop Unavailable
        </h1>
        <p className="font-sans text-sm text-[#A1A1AA] mb-6">
          {message || "We could not locate this event queue."}
        </p>
        <Link
          href="/events"
          onClick={() => playTap()}
          className="btn-secondary w-full justify-center rounded-none"
        >
          Browse Live Drops
        </Link>
      </div>
    </div>
  );
}

export function QueueOrganizerGuard({
  email,
  eventName,
  slug,
  switchingBuyer,
  onSwitchBuyer,
}: {
  email: string;
  eventName: string;
  slug: string;
  switchingBuyer: boolean;
  onSwitchBuyer: () => void;
}) {
  const { playTap } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  return (
    <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
      <header className="sticky top-0 z-30 bg-[#09090B] border-b border-white/10 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link
            href="/"
            onClick={() => playTap()}
            className="inline-flex items-center gap-2 no-underline min-h-[44px]"
          >
            <span className="font-display font-bold text-base text-[#F5F5F4]">
              FlashGate
            </span>
          </Link>
          <SoundToggleControl />
        </div>
      </header>
      <main className="flex-1 flex items-center justify-center p-5">
        <motion.div
          initial={reducedMotion ? undefined : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_SMOOTH}
          className="w-full max-w-md border border-white/10 bg-[#111114] p-6 sm:p-8"
        >
          <div className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B] font-mono-tabular text-[10px] uppercase tracking-[0.14em] mb-4">
            <ShieldAlert size={12} />
            ORGANIZER SESSION ACTIVE
          </div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F5F5F4] mb-2">
            Buyer Identity Required
          </h1>
          <p className="font-sans text-sm text-[#A1A1AA] leading-relaxed mb-6">
            You&apos;re signed in as an organizer ({email}). Waiting room slots and ticket holds require a buyer session.
          </p>
          <div className="space-y-3">
            <TactileButton
              variant="acid"
              size="lg"
              loading={switchingBuyer}
              onClick={onSwitchBuyer}
              className="w-full rounded-none"
            >
              <Sparkles size={16} />
              Switch to Demo Buyer
            </TactileButton>
            <Link
              href={`/e/${slug}`}
              onClick={() => playTap()}
              className="btn-secondary w-full justify-center rounded-none"
            >
              <ArrowLeft size={15} />
              Return to {eventName}
            </Link>
          </div>
        </motion.div>
      </main>
    </div>
  );
}

export interface GateUnlockOverlayProps {
  mode: "admitted" | "error";
  event: FlashEvent;
  slug: string;
  holdError?: HoldErrorState | null;
  retryingHold?: boolean;
  onRetryHold?: () => void;
}

export function GateUnlockOverlay({
  mode,
  event,
  slug,
  holdError,
  retryingHold = false,
  onRetryHold,
}: GateUnlockOverlayProps) {
  const { playTap } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  if (mode === "admitted") {
    return (
      <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
        <header className="sticky top-0 z-30 w-full bg-[#09090B] border-b border-white/10 pt-safe">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 shrink-0 border border-[#10B981]/50 overflow-hidden bg-[#111114]">
                <EventPoster
                  bannerUrl={event.banner_url}
                  title={event.name}
                  slug={event.slug}
                  venue={event.venue}
                  aspect="square"
                />
              </div>
              <div className="min-w-0">
                <div className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#10B981]">
                  GATE 01 · ADMITTED
                </div>
                <div className="font-display text-sm sm:text-base font-bold text-[#F5F5F4] truncate">
                  {event.name}
                </div>
              </div>
            </div>
            <SoundToggleControl />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4 sm:p-6 pb-safe">
          <motion.div
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={SPRING_SNAPPY}
            className="w-full max-w-xl border border-[#10B981]/60 bg-[#09090B]"
          >
            <div className="px-5 py-3.5 border-b border-[#10B981]/30 bg-[#10B981]/10 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 font-mono-tabular text-xs font-semibold uppercase tracking-[0.16em] text-[#10B981]">
                <Check size={15} strokeWidth={2.5} />
                GATE 01 · UNLOCKED
              </div>
              <span className="font-mono-tabular text-[11px] uppercase tracking-[0.12em] text-[#10B981]">
                SLOT VERIFIED
              </span>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F5F4]">
                  LOCKING 10:00 INVENTORY HOLD...
                </h1>
                <p className="mt-2 font-sans text-sm text-[#A1A1AA] leading-relaxed">
                  Reserving your exclusive pass in Redis and PostgreSQL before opening timed checkout.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 border border-white/10 divide-y sm:divide-y-0 sm:divide-x divide-white/10 bg-[#111114]">
                <div className="px-4 py-3">
                  <div className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-1">
                    PHASE 01
                  </div>
                  <div className="font-mono-tabular text-xs font-semibold text-[#10B981]">
                    ADMISSION JWT VERIFIED
                  </div>
                </div>
                <div className="px-4 py-3">
                  <div className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#71717A] mb-1">
                    PHASE 02
                  </div>
                  <div className="font-mono-tabular text-xs font-semibold text-[#F5F5F4]">
                    ATOMIC DB LOCK IN PROGRESS
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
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
              <div className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#EF4444]">
                GATE LOCKED
              </div>
              <div className="font-display text-sm sm:text-base font-bold text-[#F5F5F4] truncate">
                {event.name}
              </div>
            </div>
          </div>
          <SoundToggleControl />
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6 pb-safe">
        <motion.div
          initial={reducedMotion ? undefined : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={SPRING_SMOOTH}
          className="w-full max-w-lg border border-[#EF4444]/40 bg-[#111114]"
        >
          <div className="px-5 py-3.5 border-b border-[#EF4444]/30 bg-[#EF4444]/10 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2 font-mono-tabular text-xs font-semibold uppercase tracking-[0.14em] text-[#EF4444]">
              <AlertTriangle size={15} />
              {holdError?.codeLabel || "RESERVATION INTERRUPTED"}
            </div>
            <span className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#EF4444]">
              GATE 01 · CLOSED
            </span>
          </div>

          <div className="p-6 sm:p-7 space-y-6">
            <div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-[#F5F5F4] mb-2">
                {holdError?.title || "Hold Lock Unavailable"}
              </h1>
              <p className="font-sans text-sm text-[#A1A1AA] leading-relaxed">
                {holdError?.message ||
                  "Inventory could not be reserved for this drop. Return to the event page to check live availability."}
              </p>
            </div>

            <div className="space-y-3">
              {holdError?.canRetry && onRetryHold && (
                <TactileButton
                  variant="acid"
                  size="lg"
                  loading={retryingHold}
                  onClick={onRetryHold}
                  className="w-full rounded-none"
                >
                  <RefreshCw size={15} />
                  Retry Inventory Lock
                </TactileButton>
              )}

              <Link
                href={`/e/${slug}`}
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center rounded-none border-white/10"
              >
                <ArrowLeft size={15} />
                Return to Drop
              </Link>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
