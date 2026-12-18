"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  LayoutDashboard,
  Lock,
  Mail,
  User,
} from "lucide-react";
import { toast } from "sonner";
import {
  FADE_UP,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { getAuthErrorInfo, sanitizeRedirectPath } from "../_lib";

export default function RegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[100dvh] bg-[#09090B] flex items-center justify-center">
          <div className="w-8 h-8 rounded-full border-2 border-white/10 border-t-[#D9FF00] animate-spin" />
        </div>
      }
    >
      <RegisterForm />
    </Suspense>
  );
}

function RegisterForm() {
  const { buyerRegister, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawRedirect = searchParams.get("redirect");
  const safeRedirect = sanitizeRedirectPath(rawRedirect, "/events");
  const loginHref =
    safeRedirect !== "/events"
      ? `/auth/login?redirect=${encodeURIComponent(safeRedirect)}`
      : "/auth/login";

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState<"buyer" | "organizer" | null>(
    null
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || demoLoading) return;
    if (password.length < 8) {
      playError();
      toast.error("Password must be at least 8 characters");
      return;
    }
    playTap();
    setLoading(true);
    try {
      await buyerRegister(email.trim(), password, name.trim());
      playConfirm();
      toast.success("Account created!");
      router.push(safeRedirect);
    } catch (err: unknown) {
      playError();
      const { detail } = getAuthErrorInfo(err, "Registration failed");
      toast.error(detail);
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async (role: "buyer" | "organizer") => {
    if (loading || demoLoading) return;
    setDemoLoading(role);
    try {
      await demoLogin(role);
      playConfirm();
      if (role === "buyer") {
        toast.success("Signed in as Demo Buyer");
        router.push(safeRedirect);
      } else {
        toast.success("Signed in as Demo Organizer");
        router.push("/org/dashboard");
      }
    } catch (err: unknown) {
      playError();
      const { status, detail } = getAuthErrorInfo(err, "Demo login unavailable");
      if (status === 403) {
        toast.error("Demo mode is disabled in this environment.");
      } else {
        toast.error(detail);
      }
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col justify-center px-4 py-8 sm:py-12">
      <motion.div
        variants={FADE_UP}
        initial={reducedMotion ? false : "hidden"}
        animate="visible"
        className="w-full max-w-[420px] mx-auto"
      >
        <div className="mb-5">
          <Link
            href="/events"
            onClick={() => playTap()}
            className="inline-flex items-center gap-1.5 min-h-[44px] pr-3 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F4] no-underline transition-colors"
          >
            <ArrowLeft size={14} />
            Back to drops
          </Link>
        </div>

        <div className="text-center mb-6">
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
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#F5F5F4] mt-5">
            Create Buyer Account
          </h1>
          <p className="text-sm text-[#A1A1AA] mt-1">
            Join waiting rooms and receive verified QR passes
          </p>
        </div>

        <div className="p-6 sm:p-7 rounded-xl bg-[#09090B] border border-white/10">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="reg-name" className="label block mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#71717A] pointer-events-none"
                />
                <input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  required
                  className="input-base min-h-[44px] pl-10 bg-[#18181D] border-white/10"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-email" className="label block mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#71717A] pointer-events-none"
                />
                <input
                  id="reg-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  required
                  className="input-base min-h-[44px] pl-10 bg-[#18181D] border-white/10"
                />
              </div>
            </div>

            <div>
              <label htmlFor="reg-password" className="label block mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock
                  size={15}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#71717A] pointer-events-none"
                />
                <input
                  id="reg-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Min 8 characters"
                  required
                  minLength={8}
                  className="input-base min-h-[44px] pl-10 pr-12 bg-[#18181D] border-white/10"
                />
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    setShowPassword((v) => !v);
                  }}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-[#71717A] hover:text-[#F5F5F4] bg-transparent border-none cursor-pointer"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              <p className="text-[11px] font-mono text-[#71717A] mt-1.5">
                Minimum 8 characters · bcrypt secured
              </p>
            </div>

            <TactileButton
              type="submit"
              variant="acid"
              size="lg"
              haptic="none"
              loading={loading}
              disabled={demoLoading !== null}
              className="w-full mt-2"
            >
              {loading ? "Creating account..." : "Create account"}
            </TactileButton>
          </form>

          {/* Compact Demo Quick-Access */}
          <div className="mt-6 pt-5 border-t border-white/10 space-y-2.5">
            <div className="label text-center mb-2">Quick Demo Access</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <TactileButton
                variant="secondary"
                size="sm"
                loading={demoLoading === "buyer"}
                disabled={loading || demoLoading !== null}
                onClick={() => handleDemo("buyer")}
                className="w-full text-xs font-mono"
              >
                <User size={14} className="text-[#D9FF00]" />
                Demo Buyer
              </TactileButton>
              <TactileButton
                variant="secondary"
                size="sm"
                loading={demoLoading === "organizer"}
                disabled={loading || demoLoading !== null}
                onClick={() => handleDemo("organizer")}
                className="w-full text-xs font-mono"
              >
                <LayoutDashboard size={14} className="text-[#A78BFA]" />
                Demo Organizer
              </TactileButton>
            </div>
          </div>

          <div className="mt-6 text-center text-xs text-[#A1A1AA]">
            Already have an account?{" "}
            <Link
              href={loginHref}
              onClick={() => playTap()}
              className="text-[#D9FF00] hover:underline font-medium no-underline"
            >
              Sign in
            </Link>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
