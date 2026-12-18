"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ArrowRight, Check, ShieldCheck, Sparkles } from "lucide-react";
import { SPRING_SMOOTH, TactileButton, useReducedMotionSafe } from "@/components/motion";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { getApiErrorMessage, getApiErrorStatus } from "../../_lib/org-utils";

const PLATFORM_GUARANTEES = [
  "Drop live in under 2 minutes with instant slug check",
  "Two-phase Redis Lua + Postgres optimistic row locking",
  "Live 2-second War Room telemetry & Recharts stream",
  "Built-in browser Flash Stampede stress simulator",
  "Automatic expired hold reaper with heartbeat monitoring",
  "One-click confirmed buyer CSV export",
] as const;

export default function OrgRegisterPage() {
  const { orgRegister, demoLogin } = useAuth();
  const { playTap, playAdmit, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      playError();
      toast.error("Password must be at least 8 characters");
      return;
    }
    setLoading(true);
    try {
      await orgRegister(email, password, name);
      playConfirm();
      toast.success("Organizer account created!");
      router.push("/org/dashboard");
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Registration failed"));
    } finally {
      setLoading(false);
    }
  };

  const handleDemoOrganizer = async () => {
    setDemoLoading(true);
    try {
      await demoLogin("organizer");
      playAdmit();
      toast.success("Signed in as Demo Organizer");
      router.push("/org/dashboard");
    } catch (err) {
      playError();
      const status = getApiErrorStatus(err);
      if (status === 403) {
        toast.error("Demo mode is disabled on this server (ENABLE_DEMO_MODE=false).");
      } else {
        toast.error(getApiErrorMessage(err, "Demo sign-in unavailable"));
      }
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#09090B] grid grid-cols-1 lg:grid-cols-[460px_1fr]">
      {/* Left Swiss architecture panel (desktop) */}
      <aside className="hidden lg:flex flex-col justify-between p-12 bg-[#111114] border-r border-white/10">
        <div className="space-y-10">
          <Link
            href="/"
            onClick={() => playTap()}
            className="inline-flex items-center gap-2 no-underline"
          >
            <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
            <span className="font-display font-bold text-xl tracking-tight text-[#F5F5F4]">
              Flash<span className="text-[#D9FF00]">Gate</span>
            </span>
          </Link>

          <div className="space-y-4">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#09090B] border border-white/15 text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.1em] text-[#10B981]">
              <ShieldCheck size={12} />
              Zero-Oversell Engine
            </span>
            <h2 className="font-display text-3xl font-extrabold tracking-tight text-[#F5F5F4] leading-tight">
              Run high-concurrency drops without the ops anxiety.
            </h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              Every ticket reservation passes through a deterministic FIFO waiting room, atomic Redis
              Lua scripts, and optimistic Postgres locks.
            </p>
          </div>

          <div className="space-y-3.5">
            {PLATFORM_GUARANTEES.map((feature) => (
              <div key={feature} className="flex items-start gap-3">
                <div className="w-5 h-5 mt-0.5 rounded bg-[#10B981]/12 border border-[#10B981]/30 flex items-center justify-center shrink-0">
                  <Check size={11} className="text-[#10B981]" />
                </div>
                <span className="text-sm text-[#A1A1AA]">{feature}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="text-[11px] font-mono-tabular text-[#52525B]">
          FlashGate v2.0 · Precision Ticketing Infrastructure
        </div>
      </aside>

      {/* Right registration form */}
      <div className="flex items-center justify-center px-4 py-10 sm:px-8 pb-safe">
        <motion.div
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={reducedMotion ? { duration: 0 } : SPRING_SMOOTH}
          className="w-full max-w-[430px] space-y-6"
        >
          <div className="text-center lg:text-left space-y-2.5">
            <Link
              href="/"
              onClick={() => playTap()}
              className="lg:hidden inline-flex items-center gap-2 no-underline mb-2"
            >
              <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
              <span className="font-display font-bold text-xl tracking-tight text-[#F5F5F4]">
                Flash<span className="text-[#D9FF00]">Gate</span>
              </span>
            </Link>

            <h1 className="font-display text-2xl font-bold tracking-tight text-[#F5F5F4]">
              Create organizer studio
            </h1>
            <p className="text-sm text-[#A1A1AA]">
              Launch your first flash drop or explore instantly with Demo Mode.
            </p>
          </div>

          <div className="rounded-lg bg-[#111114] border border-white/10 p-6 sm:p-7 space-y-5">
            <TactileButton
              variant="acid"
              size="lg"
              loading={demoLoading}
              disabled={loading}
              onClick={() => void handleDemoOrganizer()}
              className="w-full"
            >
              <Sparkles size={16} />
              Try Demo Organizer (1-Tap)
            </TactileButton>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-white/10" />
              <span className="text-[10px] font-mono-tabular uppercase tracking-widest text-[#71717A]">
                Or register studio
              </span>
              <div className="h-px flex-1 bg-white/10" />
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="org-reg-name" className="label block mb-2">
                  Your Name / Studio
                </label>
                <input
                  id="org-reg-name"
                  className="input-base min-h-[44px]"
                  type="text"
                  autoComplete="organization"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Neon Horizon Live"
                  required
                />
              </div>

              <div>
                <label htmlFor="org-reg-email" className="label block mb-2">
                  Email
                </label>
                <input
                  id="org-reg-email"
                  className="input-base min-h-[44px]"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ops@studio.dev"
                  required
                />
              </div>

              <div>
                <label htmlFor="org-reg-password" className="label block mb-2">
                  Password
                </label>
                <input
                  id="org-reg-password"
                  className="input-base min-h-[44px]"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  minLength={8}
                  required
                />
              </div>

              <TactileButton
                type="submit"
                variant="electric"
                size="lg"
                loading={loading}
                disabled={demoLoading}
                className="w-full mt-1"
              >
                Create organizer account
                <ArrowRight size={16} />
              </TactileButton>
            </form>

            <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#71717A]">
              <Link
                href="/org/auth/login"
                onClick={() => playTap()}
                className="min-h-[44px] inline-flex items-center text-[#F5F5F4] hover:text-[#D9FF00] no-underline transition-colors"
              >
                Already have an account? Sign in →
              </Link>
              <Link
                href="/auth/login"
                onClick={() => playTap()}
                className="min-h-[44px] inline-flex items-center text-[#A1A1AA] hover:text-[#10B981] no-underline transition-colors"
              >
                Buyer sign in
              </Link>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}
