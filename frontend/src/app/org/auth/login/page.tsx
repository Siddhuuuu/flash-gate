"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ArrowRight, ShieldCheck, Sparkles } from "lucide-react";
import { SPRING_SMOOTH, TactileButton, useReducedMotionSafe } from "@/components/motion";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { getApiErrorMessage, getApiErrorStatus } from "../../_lib/org-utils";

export default function OrgLoginPage() {
  const { user, orgLogin, demoLogin } = useAuth();
  const { playTap, playAdmit, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      await orgLogin(email, password);
      playConfirm();
      toast.success("Welcome back to Organizer Console");
      router.push("/org/dashboard");
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Invalid organizer credentials"));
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
    <div className="min-h-[100dvh] bg-[#09090B] flex items-center justify-center px-4 py-10 pb-safe">
      <motion.div
        initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={reducedMotion ? { duration: 0 } : SPRING_SMOOTH}
        className="w-full max-w-[420px] space-y-6"
      >
        <div className="text-center space-y-3">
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

          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#111114] border border-white/15 text-[10px] font-mono-tabular font-semibold uppercase tracking-[0.1em] text-[#A1A1AA]">
              <ShieldCheck size={12} className="text-[#10B981]" />
              Organizer Console
            </span>
          </div>

          <h1 className="font-display text-2xl font-bold tracking-tight text-[#F5F5F4]">
            Sign in to Ops Console
          </h1>
          <p className="text-sm text-[#A1A1AA]">
            Monitor Redis locks, queue depth, and settled revenue live.
          </p>
        </div>

        {user?.role === "organizer" && (
          <Link
            href="/org/dashboard"
            onClick={() => playTap()}
            className="flex items-center justify-between gap-3 min-h-[48px] px-4 rounded-lg bg-[#111114] border border-white/15 text-xs text-[#F5F5F4] no-underline hover:border-[#D9FF00]/45 transition-colors"
          >
            <span className="truncate">
              Already signed in as <strong className="font-mono-tabular">{user.email}</strong>
            </span>
            <span className="inline-flex items-center gap-1 font-semibold text-[#D9FF00] shrink-0">
              Dashboard <ArrowRight size={13} />
            </span>
          </Link>
        )}

        <div className="rounded-lg bg-[#111114] border border-white/10 p-6 sm:p-7 space-y-5">
          {/* 1-tap Demo Organizer */}
          <div className="space-y-2">
            <TactileButton
              variant="acid"
              size="lg"
              loading={demoLoading}
              disabled={loading}
              onClick={() => void handleDemoOrganizer()}
              className="w-full"
            >
              <Sparkles size={16} />
              Try Demo Organizer
            </TactileButton>
            <p className="text-[11px] font-mono-tabular text-center text-[#71717A]">
              Instant studio session with a pre-seeded live drop &amp; War Room
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-[10px] font-mono-tabular uppercase tracking-widest text-[#71717A]">
              Or sign in with email
            </span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="org-login-email" className="label block mb-2">
                Email
              </label>
              <input
                id="org-login-email"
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
              <label htmlFor="org-login-password" className="label block mb-2">
                Password
              </label>
              <input
                id="org-login-password"
                className="input-base min-h-[44px]"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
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
              Sign in to dashboard
              <ArrowRight size={16} />
            </TactileButton>
          </form>

          <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#71717A]">
            <Link
              href="/org/auth/register"
              onClick={() => playTap()}
              className="min-h-[44px] inline-flex items-center text-[#F5F5F4] hover:text-[#D9FF00] no-underline transition-colors"
            >
              Create organizer account →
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
  );
}
