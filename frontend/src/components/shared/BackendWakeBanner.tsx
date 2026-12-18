"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { getApiBaseUrl } from "@/lib/api";
import { SPRING_SNAPPY, useReducedMotionSafe } from "@/components/motion/presets";

type WakeState = "hidden" | "waking" | "online";

const COLD_START_THRESHOLD_MS = 3000;
const RETRY_INTERVAL_MS = 3000;
const ONLINE_DISMISS_MS = 2200;
const MAX_WAKE_WINDOW_MS = 90000;

export default function BackendWakeBanner() {
  const [wakeState, setWakeState] = useState<WakeState>("hidden");
  const reducedMotion = useReducedMotionSafe();

  useEffect(() => {
    let cancelled = false;
    let shownWaking = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let dismissTimer: ReturnType<typeof setTimeout> | null = null;
    let activeController: AbortController | null = null;
    const startedAt = Date.now();

    const thresholdTimer = setTimeout(() => {
      if (!cancelled) {
        shownWaking = true;
        setWakeState("waking");
      }
    }, COLD_START_THRESHOLD_MS);

    const pingHealth = async () => {
      if (cancelled) return;
      activeController = new AbortController();
      const requestTimeout = setTimeout(() => activeController?.abort(), 8000);

      try {
        const res = await fetch(`${getApiBaseUrl()}/health`, {
          method: "GET",
          cache: "no-store",
          signal: activeController.signal,
        });
        clearTimeout(requestTimeout);

        if (cancelled) return;

        if (res.ok) {
          clearTimeout(thresholdTimer);
          if (shownWaking) {
            setWakeState("online");
            dismissTimer = setTimeout(() => {
              if (!cancelled) setWakeState("hidden");
            }, ONLINE_DISMISS_MS);
          } else {
            setWakeState("hidden");
          }
          return;
        }
      } catch {
        clearTimeout(requestTimeout);
      }

      if (cancelled) return;

      if (Date.now() - startedAt >= MAX_WAKE_WINDOW_MS) {
        clearTimeout(thresholdTimer);
        setWakeState("hidden");
        return;
      }

      retryTimer = setTimeout(pingHealth, RETRY_INTERVAL_MS);
    };

    void pingHealth();

    return () => {
      cancelled = true;
      clearTimeout(thresholdTimer);
      if (retryTimer) clearTimeout(retryTimer);
      if (dismissTimer) clearTimeout(dismissTimer);
      activeController?.abort();
    };
  }, []);

  return (
    <AnimatePresence>
      {wakeState !== "hidden" && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
          animate={reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
          transition={SPRING_SNAPPY}
          className="pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 md:bottom-5 md:left-auto md:right-5 md:translate-x-0"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2.5 border border-white/10 bg-[#09090B]/95 px-3.5 py-2 backdrop-blur-md">
            <span
              className={
                wakeState === "online"
                  ? "h-2 w-2 rounded-full bg-[#10B981]"
                  : "h-2 w-2 animate-pulse rounded-full bg-[#F59E0B]"
              }
              aria-hidden="true"
            />
            <span className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#F5F5F4]">
              {wakeState === "online" ? "ENGINE ONLINE" : "ENGINE WAKING · ~60s"}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
