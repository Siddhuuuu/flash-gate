"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, LayoutDashboard, LogOut, Ticket, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { SPRING_SNAPPY, useReducedMotionSafe } from "@/components/motion/presets";

function SoundEqualizerToggle() {
  const { soundEnabled, toggleSound } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  return (
    <button
      type="button"
      onClick={toggleSound}
      aria-label={soundEnabled ? "Mute tactile sound effects" : "Enable tactile sound effects"}
      title={soundEnabled ? "Sound On" : "Sound Muted"}
      className={cn(
        "inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[44px] px-3 rounded-lg border text-xs font-mono transition-colors cursor-pointer",
        soundEnabled
          ? "bg-white/[0.03] border-white/10 hover:border-white/20 text-[#F5F5F4]"
          : "bg-transparent border-white/[0.08] hover:border-white/15 text-[#71717A]"
      )}
    >
      <span className="flex items-end gap-[2px] h-3.5 w-3.5 justify-center" aria-hidden="true">
        {[
          { min: 4, max: 11, duration: 0.55 },
          { min: 6, max: 13, duration: 0.42 },
          { min: 3, max: 9, duration: 0.62 },
        ].map((bar, idx) => (
          <motion.span
            key={idx}
            className={cn(
              "w-[2px] rounded-full",
              soundEnabled ? "bg-[#D9FF00]" : "bg-[#52525B]"
            )}
            animate={
              soundEnabled && !reducedMotion
                ? { height: [bar.min, bar.max, bar.min] }
                : { height: soundEnabled ? 8 : 3 }
            }
            transition={
              soundEnabled && !reducedMotion
                ? {
                    repeat: Infinity,
                    duration: bar.duration,
                    ease: "easeInOut",
                  }
                : { duration: 0.15 }
            }
          />
        ))}
      </span>
      <span className="hidden sm:inline tracking-wider uppercase text-[10px]">
        {soundEnabled ? "SFX" : "MUTE"}
      </span>
      <span className="sr-only">
        {soundEnabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
      </span>
    </button>
  );
}

export default function Navbar() {
  const { user, logout } = useAuth();
  const { playTap } = useFeedback();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKey);
    return () => {
      window.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKey);
    };
  }, [menuOpen]);

  const handleLogout = () => {
    playTap();
    logout();
    setMenuOpen(false);
    router.push("/");
  };

  return (
    <header className="sticky top-0 z-40 w-full bg-[#09090B]/90 backdrop-blur-xl border-b border-white/10 pt-safe">
      <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
        <Link
          href="/"
          onClick={() => playTap()}
          className="inline-flex items-center gap-2 no-underline min-h-[44px] pr-2"
        >
          <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
          <span className="font-display font-bold text-lg tracking-tight text-[#F5F5F4]">
            Flash<span className="text-[#D9FF00]">Gate</span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <Link
            href="/events"
            onClick={() => playTap()}
            className="hidden md:inline-flex items-center min-h-[44px] px-3 rounded-lg text-sm font-medium text-[#A1A1AA] hover:text-[#F5F5F4] hover:bg-white/[0.04] transition-colors no-underline"
          >
            Drops
          </Link>

          {user?.role === "buyer" && (
            <Link
              href="/orders"
              onClick={() => playTap()}
              className="hidden md:inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg text-sm font-medium text-[#A1A1AA] hover:text-[#F5F5F4] hover:bg-white/[0.04] transition-colors no-underline"
            >
              <Ticket size={14} className="text-[#D9FF00]" />
              Tickets
            </Link>
          )}

          <SoundEqualizerToggle />

          {user ? (
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => {
                  playTap();
                  setMenuOpen((v) => !v);
                }}
                aria-expanded={menuOpen}
                className="inline-flex items-center gap-2 min-h-[44px] px-2.5 sm:px-3 rounded-lg bg-[#111114] border border-white/10 hover:border-white/20 text-[#F5F5F4] text-sm font-medium cursor-pointer transition-colors"
              >
                <div
                  className={cn(
                    "w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0",
                    user.role === "organizer"
                      ? "bg-[#7C3AED] text-white"
                      : "bg-[#D9FF00] text-[#09090B]"
                  )}
                >
                  {(user.name || user.email)[0].toUpperCase()}
                </div>
                <span className="hidden sm:inline max-w-[120px] truncate">
                  {user.name || user.email}
                </span>
                <span
                  className={cn(
                    "hidden lg:inline-flex text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded border",
                    user.role === "organizer"
                      ? "text-[#C4B5FD] bg-[#7C3AED]/15 border-[#7C3AED]/35"
                      : "text-[#10B981] bg-[#10B981]/10 border-[#10B981]/30"
                  )}
                >
                  {user.role}
                </span>
                <ChevronDown
                  size={14}
                  className={cn(
                    "text-[#71717A] transition-transform duration-150",
                    menuOpen && "rotate-180"
                  )}
                />
              </button>

              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    initial={{ opacity: 0, y: -6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={SPRING_SNAPPY}
                    className="absolute right-0 top-[calc(100%+6px)] min-w-[216px] rounded-xl bg-[#111114] border border-white/15 shadow-[0_16px_48px_rgba(0,0,0,0.75)] overflow-hidden z-50"
                  >
                    <div className="px-3.5 py-2.5 border-b border-white/10">
                      <div className="text-xs font-medium text-[#F5F5F4] truncate">
                        {user.name || "Account"}
                      </div>
                      <div className="text-[11px] font-mono text-[#71717A] truncate">
                        {user.email}
                      </div>
                    </div>

                    {user.role === "buyer" && (
                      <Link
                        href="/orders"
                        onClick={() => {
                          playTap();
                          setMenuOpen(false);
                        }}
                        className="flex items-center gap-2.5 min-h-[44px] px-3.5 text-sm text-[#F5F5F4] hover:bg-white/[0.05] border-b border-white/10 no-underline transition-colors"
                      >
                        <Ticket size={14} className="text-[#D9FF00]" />
                        My Tickets
                      </Link>
                    )}

                    {user.role === "organizer" && (
                      <Link
                        href="/org/dashboard"
                        onClick={() => {
                          playTap();
                          setMenuOpen(false);
                        }}
                        className="flex items-center gap-2.5 min-h-[44px] px-3.5 text-sm text-[#F5F5F4] hover:bg-white/[0.05] border-b border-white/10 no-underline transition-colors"
                      >
                        <LayoutDashboard size={14} className="text-[#A78BFA]" />
                        Organizer Console
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={handleLogout}
                      className="flex items-center gap-2.5 min-h-[44px] px-3.5 w-full text-left text-sm text-[#EF4444] hover:bg-red-500/10 bg-transparent border-none cursor-pointer transition-colors"
                    >
                      <LogOut size={14} />
                      Sign out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/auth/login"
                onClick={() => playTap()}
                className="inline-flex items-center justify-center min-h-[44px] px-3.5 rounded-lg text-sm font-medium text-[#F5F5F4] bg-white/[0.03] hover:bg-white/[0.07] border border-white/10 no-underline transition-colors"
              >
                Sign in
              </Link>
              <Link
                href="/org/auth/register"
                onClick={() => playTap()}
                className="hidden sm:inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg text-sm font-semibold text-[#09090B] bg-[#D9FF00] hover:bg-[#C5EA00] border border-[#D9FF00]/45 no-underline transition-colors"
              >
                Host Drop →
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}