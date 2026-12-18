"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion, type PanInfo } from "framer-motion";
import { X } from "lucide-react";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { SPRING_SMOOTH, SPRING_SNAPPY, useReducedMotionSafe } from "./presets";

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: ReactNode;
  className?: string;
  maxWidth?: number;
}

function useIsMobileViewport(): boolean {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  return isMobile;
}

export function BottomSheet({
  open,
  onClose,
  title,
  description,
  children,
  className,
  maxWidth = 480,
}: BottomSheetProps) {
  const isMobile = useIsMobileViewport();
  const reducedMotion = useReducedMotionSafe();
  const { playTap } = useFeedback();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        playTap();
        onClose();
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose, playTap]);

  const handleClose = () => {
    playTap();
    onClose();
  };

  const handleDragEnd = (
    _event: MouseEvent | TouchEvent | PointerEvent,
    info: PanInfo
  ) => {
    if (info.offset.y > 90 || info.velocity.y > 460) {
      handleClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end md:items-center justify-center md:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={title || "Panel"}
        >
          {/* Frosted backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={handleClose}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />

          {/* Mobile swipe-to-dismiss drawer / Desktop centered modal */}
          <motion.div
            initial={
              reducedMotion
                ? { opacity: 0 }
                : isMobile
                ? { y: "100%" }
                : { opacity: 0, scale: 0.96, y: 12 }
            }
            animate={
              reducedMotion
                ? { opacity: 1 }
                : isMobile
                ? { y: 0 }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              reducedMotion
                ? { opacity: 0 }
                : isMobile
                ? { y: "100%" }
                : { opacity: 0, scale: 0.96, y: 8 }
            }
            transition={isMobile ? SPRING_SMOOTH : SPRING_SNAPPY}
            drag={isMobile && !reducedMotion ? "y" : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.45 }}
            onDragEnd={isMobile ? handleDragEnd : undefined}
            style={{ maxWidth: isMobile ? "100%" : maxWidth }}
            className={cn(
              "relative z-10 w-full bg-[#111114] border border-white/[0.12] shadow-[0_24px_80px_rgba(0,0,0,0.75)]",
              "rounded-t-2xl md:rounded-2xl overflow-hidden max-h-[88dvh] flex flex-col",
              className
            )}
          >
            {/* Mobile tactile drag pill */}
            {isMobile && (
              <div className="pt-3 pb-1 flex justify-center shrink-0">
                <div className="w-10 h-1 rounded-full bg-white/20" />
              </div>
            )}

            {/* Header */}
            {(title || description) && (
              <div className="px-5 pt-3.5 pb-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0">
                  {title && (
                    <h3 className="font-display text-base font-bold text-[#F5F5F4] truncate">
                      {title}
                    </h3>
                  )}
                  {description && (
                    <p className="text-xs text-[#A1A1AA] mt-0.5">{description}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleClose}
                  aria-label="Close"
                  className="min-w-[44px] min-h-[44px] -mr-2 -mt-1.5 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
                >
                  <X size={18} />
                </button>
              </div>
            )}

            {/* Scrollable body */}
            <div className="p-5 overflow-y-auto pb-safe">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
