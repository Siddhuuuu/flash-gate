"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Copy, LogOut, ShieldCheck, Volume2, VolumeX } from "lucide-react";
import OrgSidebar from "@/components/shared/OrgSidebar";
import { SPRING_SMOOTH, TactileButton, useReducedMotionSafe } from "@/components/motion";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export default function OrgSettingsPage() {
  const { user, authLoading, logout } = useAuth();
  const { soundEnabled, toggleSound, playTap, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "organizer")) {
      router.push("/org/auth/login");
    }
  }, [user, authLoading, router]);

  if (authLoading || !user || user.role !== "organizer") {
    return <div className="min-h-[100dvh] bg-[#09090B]" />;
  }

  const handleCopyId = async () => {
    playTap();
    try {
      await navigator.clipboard.writeText(user.id);
      toast.success("Organizer ID copied");
    } catch {
      playError();
      toast.error("Could not copy Organizer ID");
    }
  };

  const handleSignOut = () => {
    logout();
    toast.success("Signed out");
    router.push("/");
  };

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex">
      <OrgSidebar />

      <main className="flex-1 min-w-0 pt-16 md:pt-8 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-14 pb-safe">
        <motion.div
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : SPRING_SMOOTH}
          className="max-w-[680px] mx-auto pt-4 md:pt-0 space-y-6"
        >
          <div>
            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F5F5F4]">
              Studio Settings
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-1">
              Authenticated organizer identity, console feedback preferences, and session controls.
            </p>
          </div>

          {/* Authenticated Organizer Profile */}
          <section className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <span className="label">Authenticated Organizer</span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#10B981]/12 border border-[#10B981]/30 text-[10px] font-mono-tabular font-semibold uppercase tracking-wider text-[#10B981]">
                <ShieldCheck size={12} />
                {user.role}
              </span>
            </div>

            <div className="flex items-center gap-4 p-4 rounded-lg bg-[#09090B] border border-white/10">
              <div className="w-12 h-12 rounded-lg bg-[#18181D] border border-white/15 flex items-center justify-center text-base font-display font-bold text-[#D9FF00] shrink-0">
                {(user.name || user.email)[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-display text-base font-bold text-[#F5F5F4] truncate">
                  {user.name || "FlashGate Organizer"}
                </div>
                <div className="text-xs font-mono-tabular text-[#A1A1AA] truncate mt-0.5">
                  {user.email}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-px bg-white/10 border border-white/10 rounded-lg overflow-hidden">
              <div className="p-3.5 bg-[#09090B]">
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#71717A]">
                  Display Name
                </div>
                <div className="text-sm font-medium text-[#F5F5F4] mt-1 truncate">
                  {user.name || "Not provided"}
                </div>
              </div>

              <div className="p-3.5 bg-[#09090B]">
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#71717A]">
                  Verified Email
                </div>
                <div className="text-sm font-mono-tabular text-[#F5F5F4] mt-1 truncate">
                  {user.email}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-3.5 rounded-lg bg-[#09090B] border border-white/10">
              <div className="min-w-0">
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#71717A]">
                  Organizer UUID
                </div>
                <div className="text-xs font-mono-tabular text-[#A1A1AA] truncate mt-0.5">
                  {user.id}
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyId()}
                aria-label="Copy organizer UUID"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg bg-[#111114] hover:bg-white/[0.06] border border-white/10 text-[#A1A1AA] hover:text-[#F5F5F4] cursor-pointer transition-colors shrink-0"
              >
                <Copy size={14} />
              </button>
            </div>
          </section>

          {/* Console Feedback (persisted via SoundProvider / localStorage) */}
          <section className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-4">
            <span className="label block">Hardware Feedback</span>

            <button
              type="button"
              onClick={toggleSound}
              role="switch"
              aria-checked={soundEnabled}
              className="w-full min-h-[60px] p-4 rounded-lg bg-[#09090B] border border-white/10 hover:border-white/20 flex items-center justify-between gap-4 text-left cursor-pointer transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={cn(
                    "w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 transition-colors",
                    soundEnabled
                      ? "bg-[#10B981]/12 border-[#10B981]/30 text-[#10B981]"
                      : "bg-[#111114] border-white/10 text-[#71717A]"
                  )}
                >
                  {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#F5F5F4]">
                    Tactile Sound &amp; Haptics
                  </div>
                  <div className="text-xs text-[#A1A1AA] mt-0.5">
                    Web Audio telemetry ticks, confirmation chimes, and mobile haptic cues.
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <span
                  className={cn(
                    "text-[11px] font-mono-tabular font-semibold uppercase tracking-wider",
                    soundEnabled ? "text-[#10B981]" : "text-[#71717A]"
                  )}
                >
                  {soundEnabled ? "ON" : "MUTED"}
                </span>
                <span
                  className={cn(
                    "w-11 h-6 rounded-full p-0.5 transition-colors inline-flex items-center",
                    soundEnabled ? "bg-[#10B981]" : "bg-white/[0.14]"
                  )}
                >
                  <span
                    className={cn(
                      "w-5 h-5 rounded-full bg-[#09090B] transition-transform",
                      soundEnabled ? "translate-x-5" : "translate-x-0"
                    )}
                  />
                </span>
              </div>
            </button>
          </section>

          {/* Session Controls */}
          <section className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-[#F5F5F4]">Session Access</div>
              <div className="text-xs text-[#71717A] mt-0.5">
                Clear your organizer JWT and refresh tokens from this browser.
              </div>
            </div>
            <TactileButton
              variant="danger"
              size="md"
              onClick={handleSignOut}
              className="shrink-0"
            >
              <LogOut size={15} />
              Sign out
            </TactileButton>
          </section>
        </motion.div>
      </main>
    </div>
  );
}
