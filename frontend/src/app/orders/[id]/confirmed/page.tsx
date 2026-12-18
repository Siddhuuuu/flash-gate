"use client";

import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  LayoutDashboard,
  Mail,
  Ticket,
  User,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/shared/Navbar";
import {
  FADE_UP,
  HolographicTicketPass,
  SPRING_SNAPPY,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { eventsAPI, ordersAPI, type Order } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import {
  cn,
  formatCountdown,
  formatPrice,
  statusBadgeClass,
} from "@/lib/utils";
import { getErrorInfo } from "@/app/events/_components/drop-utils";

export default function OrderConfirmedPage() {
  const { id } = useParams<{ id: string }>();
  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [order, setOrder] = useState<Order | null>(null);
  const [eventSlug, setEventSlug] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [switchingDemo, setSwitchingDemo] = useState(false);

  const hasPlayedConfirmRef = useRef(false);

  useEffect(() => {
    if (authLoading) return;
    if (!user || user.role !== "buyer") {
      return;
    }

    let active = true;
    const loadOrder = async () => {
      try {
        const res = await ordersAPI.get(id);
        if (!active) return;
        const loaded = res.data;
        setOrder(loaded);
        setFetchError(null);

        if (loaded.status === "PENDING") {
          try {
            const evRes = await eventsAPI.list();
            if (!active) return;
            const match = evRes.data.find((ev) => ev.id === loaded.event_id);
            if (match) setEventSlug(match.slug);
          } catch {
            // Optional slug enrichment
          }
        }
      } catch (err: unknown) {
        if (!active) return;
        const { detail } = getErrorInfo(err, "Ticket pass could not be loaded");
        setFetchError(detail);
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadOrder();
    return () => {
      active = false;
    };
  }, [id, authLoading, user]);

  useEffect(() => {
    if (order?.status === "CONFIRMED" && !hasPlayedConfirmRef.current) {
      hasPlayedConfirmRef.current = true;
      playConfirm();
    }
  }, [order?.status, playConfirm]);

  const handleDemoBuyer = async () => {
    if (switchingDemo) return;
    setSwitchingDemo(true);
    try {
      await demoLogin("buyer");
      playConfirm();
      toast.success("Signed in as Demo Buyer");
    } catch (err: unknown) {
      playError();
      const { status, detail } = getErrorInfo(err, "Demo login unavailable");
      if (status === 403) {
        toast.error("Demo mode is disabled in this environment.");
      } else {
        toast.error(detail);
      }
    } finally {
      setSwitchingDemo(false);
    }
  };

  if (authLoading || (user?.role === "buyer" && loading)) {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
        <Navbar />
        <div className="max-w-[460px] mx-auto px-4 py-16 space-y-4">
          <div className="h-12 w-12 rounded-full bg-[#111114] border border-white/10 mx-auto animate-pulse" />
          <div className="h-[460px] rounded-2xl bg-[#111114] border border-white/10 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="max-w-md w-full p-7 rounded-xl bg-[#09090B] border border-white/10 text-center space-y-5">
            <Ticket size={28} className="mx-auto text-[#D9FF00]" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#F5F5F4]">
                Sign in to view your pass
              </h1>
              <p className="text-sm text-[#A1A1AA] mt-1.5">
                Ticket passes are bound to your buyer account.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <Link
                href={`/auth/login?redirect=${encodeURIComponent(`/orders/${id}/confirmed`)}`}
                onClick={() => playTap()}
                className="btn-primary w-full justify-center"
              >
                Sign in as Buyer
              </Link>
              <TactileButton
                variant="secondary"
                loading={switchingDemo}
                onClick={handleDemoBuyer}
                className="w-full"
              >
                <User size={15} className="text-[#D9FF00]" />
                Try Demo Buyer
              </TactileButton>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (user.role === "organizer") {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="max-w-md w-full p-7 rounded-xl bg-[#09090B] border border-[#7C3AED]/40 text-center space-y-5">
            <LayoutDashboard size={28} className="mx-auto text-[#C4B5FD]" />
            <div>
              <h1 className="font-display text-xl font-bold text-[#F5F5F4]">
                Organizer Session Active
              </h1>
              <p className="text-sm text-[#A1A1AA] mt-1.5">
                Switch to a buyer account to view buyer ticket passes.
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <TactileButton
                variant="acid"
                loading={switchingDemo}
                onClick={handleDemoBuyer}
                className="w-full"
              >
                <User size={15} />
                Switch to Demo Buyer
              </TactileButton>
              <Link
                href="/org/dashboard"
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center"
              >
                Back to Organizer Console
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (fetchError || !order) {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="max-w-md w-full p-8 rounded-xl bg-[#09090B] border border-white/10 text-center space-y-4">
            <AlertCircle size={30} className="mx-auto text-[#71717A]" />
            <h1 className="font-display text-xl font-bold text-[#F5F5F4]">
              Pass unavailable
            </h1>
            <p className="text-sm text-[#A1A1AA]">
              {fetchError || "We could not find this order on your account."}
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
              <Link
                href="/orders"
                onClick={() => playTap()}
                className="btn-primary flex-1 justify-center"
              >
                My Tickets
              </Link>
              <Link
                href="/events"
                onClick={() => playTap()}
                className="btn-secondary flex-1 justify-center"
              >
                Browse Drops
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (order.status !== "CONFIRMED") {
    const countdown =
      order.status === "PENDING" && order.expires_at
        ? formatCountdown(order.expires_at)
        : null;
    const isActiveHold =
      order.status === "PENDING" && (!countdown || countdown.totalSeconds > 0);
    const displayStatus =
      order.status === "PENDING" && !isActiveHold ? "EXPIRED" : order.status;

    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4] flex flex-col">
        <Navbar />
        <main className="flex-1 max-w-[480px] w-full mx-auto px-4 pt-8 pb-24">
          <Link
            href="/orders"
            onClick={() => playTap()}
            className="inline-flex items-center gap-2 min-h-[44px] text-sm text-[#A1A1AA] hover:text-[#F5F5F4] no-underline mb-6"
          >
            <ArrowLeft size={15} />
            Back to Ticket Wallet
          </Link>

          <div className="p-6 sm:p-7 rounded-xl bg-[#111114] border border-white/10 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <span className={cn("badge", statusBadgeClass(displayStatus))}>
                {displayStatus}
              </span>
              <span className="font-mono text-xs text-[#71717A]">
                {order.order_ref}
              </span>
            </div>

            <div>
              <h1 className="font-display text-xl font-bold text-[#F5F5F4]">
                {order.event_name || "FlashGate Order"}
              </h1>
              <p className="text-sm text-[#A1A1AA] mt-2 leading-relaxed">
                {isActiveHold
                  ? "This inventory hold is awaiting payment confirmation before your cryptographic QR pass is issued."
                  : `This order is marked ${displayStatus.toLowerCase()} and cannot be used for admission.`}
              </p>
            </div>

            {isActiveHold && countdown && (
              <div className="p-3.5 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#F59E0B] font-medium">
                  <Clock size={14} />
                  Hold window remaining
                </span>
                <span className="font-mono-tabular font-semibold text-[#F5F5F4]">
                  {countdown.text}
                </span>
              </div>
            )}

            <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
              <span className="text-[#71717A]">Admission Tier</span>
              <span className="font-mono-tabular text-[#F5F5F4]">
                GA · {formatPrice(order.price_paise || 0)}
              </span>
            </div>

            <div className="flex flex-col gap-2.5 pt-2">
              {isActiveHold && eventSlug && (
                <Link
                  href={`/e/${eventSlug}/checkout`}
                  onClick={() => playTap()}
                  className="btn-primary w-full justify-center"
                >
                  Complete Checkout →
                </Link>
              )}
              <Link
                href="/orders"
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center"
              >
                Open Ticket Wallet
              </Link>
              <Link
                href="/events"
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center"
              >
                Browse Live Drops
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
      <Navbar />

      <main className="max-w-[520px] mx-auto px-4 sm:px-6 pt-6 pb-24">
        <div className="flex items-center justify-between mb-6 pb-3 border-b border-white/10">
          <Link
            href="/orders"
            onClick={() => playTap()}
            className="inline-flex items-center gap-2 min-h-[44px] pr-3 text-sm text-[#A1A1AA] hover:text-[#F5F5F4] no-underline transition-colors"
          >
            <ArrowLeft size={15} />
            Ticket Wallet
          </Link>
          <span className="font-mono-tabular text-xs text-[#71717A]">
            {order.order_ref}
          </span>
        </div>

        <motion.div
          variants={FADE_UP}
          initial={reducedMotion ? false : "hidden"}
          animate="visible"
          className="text-center mb-6"
        >
          <motion.div
            initial={reducedMotion ? false : { scale: 0.7, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={SPRING_SNAPPY}
            className="w-12 h-12 rounded-full bg-[#10B981]/10 border border-[#10B981]/50 flex items-center justify-center mx-auto mb-3.5"
          >
            <Check size={20} className="text-[#10B981]" strokeWidth={2.5} />
          </motion.div>

          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#F5F5F4] tracking-tight">
            You&apos;re confirmed.
          </h1>
          {order.user_email && (
            <p className="text-xs sm:text-sm text-[#A1A1AA] mt-1.5 inline-flex items-center justify-center gap-1.5">
              <Mail size={13} className="text-[#10B981]" />
              <span className="font-mono-tabular">{order.user_email}</span>
            </p>
          )}
        </motion.div>

        <HolographicTicketPass
          orderId={order.id}
          orderRef={order.order_ref}
          eventName={order.event_name || "FlashGate Event"}
          venue={order.event_venue}
          startsAt={order.event_starts_at}
          holderName={order.user_name}
          holderEmail={order.user_email}
          pricePaise={order.price_paise ?? 0}
          status={order.status}
        />

        <div className="mt-5 grid grid-cols-2 gap-3 max-w-[420px] mx-auto">
          <Link
            href="/orders"
            onClick={() => playTap()}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-[#111114] hover:bg-[#18181D] border border-white/10 hover:border-white/20 text-sm font-medium text-[#F5F5F4] no-underline transition-colors"
          >
            <Wallet size={15} className="text-[#10B981]" />
            My Tickets
          </Link>
          <Link
            href="/events"
            onClick={() => playTap()}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-[#D9FF00] hover:bg-[#C5EA00] text-[#09090B] text-sm font-semibold no-underline transition-colors"
          >
            <Ticket size={15} />
            More Drops
          </Link>
        </div>
      </main>
    </div>
  );
}
