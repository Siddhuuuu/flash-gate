"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Calendar,
  ChevronRight,
  Clock,
  LayoutDashboard,
  MapPin,
  RefreshCw,
  ShieldCheck,
  Ticket,
  User,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/shared/Navbar";
import EventPoster from "@/components/ui/EventPoster";
import {
  FADE_UP,
  RollingNumber,
  STAGGER_CONTAINER,
  TactileButton,
  TiltCard,
  useReducedMotionSafe,
} from "@/components/motion";
import { eventsAPI, ordersAPI, type FlashEvent, type Order } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import {
  cn,
  formatCountdown,
  formatDateShort,
  formatPrice,
  formatRelative,
  statusBadgeClass,
} from "@/lib/utils";
import { getErrorInfo } from "@/app/events/_components/drop-utils";

export default function OrdersWalletPage() {
  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [orders, setOrders] = useState<Order[]>([]);
  const [eventMap, setEventMap] = useState<Record<string, FlashEvent>>({});
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [switchingDemo, setSwitchingDemo] = useState(false);
  const [, setClockTick] = useState(0);

  const loadWallet = useCallback(async () => {
    setLoading(true);
    try {
      const [ordersRes, eventsRes] = await Promise.all([
        ordersAPI.list(),
        eventsAPI.list().catch(() => ({ data: [] as FlashEvent[] })),
      ]);

      const baseOrders = Array.isArray(ordersRes.data) ? ordersRes.data : [];
      const eventsList = Array.isArray(eventsRes.data) ? eventsRes.data : [];
      const nextEventMap: Record<string, FlashEvent> = {};
      for (const ev of eventsList) {
        nextEventMap[ev.id] = ev;
      }
      setEventMap(nextEventMap);

      const detailed = await Promise.allSettled(
        baseOrders.map((o) => ordersAPI.get(o.id))
      );
      const mergedOrders = baseOrders.map((base, idx) => {
        const res = detailed[idx];
        if (res && res.status === "fulfilled" && res.value?.data) {
          return { ...base, ...res.value.data };
        }
        return base;
      });
      setOrders(mergedOrders);
    } catch {
      toast.error("Could not load your ticket wallet");
    } finally {
      setLoading(false);
      setHasLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (authLoading || user?.role !== "buyer") return;
    let active = true;
    const bootstrap = async () => {
      await Promise.resolve();
      if (!active) return;
      await loadWallet();
    };
    void bootstrap();
    return () => {
      active = false;
    };
  }, [authLoading, user?.role, loadWallet]);

  const hasActivePending = useMemo(
    () => orders.some((o) => o.status === "PENDING" && Boolean(o.expires_at)),
    [orders]
  );

  useEffect(() => {
    if (!hasActivePending) return;
    const timer = setInterval(() => {
      setClockTick((n) => n + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [hasActivePending]);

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

  const { pendingOrders, confirmedOrders, historyOrders } = useMemo(() => {
    const pending: Order[] = [];
    const confirmed: Order[] = [];
    const history: Order[] = [];

    for (const order of orders) {
      if (order.status === "CONFIRMED") {
        confirmed.push(order);
      } else if (order.status === "PENDING") {
        const isExpired =
          order.expires_at !== undefined &&
          formatCountdown(order.expires_at).totalSeconds <= 0;
        if (isExpired) {
          history.push({ ...order, status: "EXPIRED" });
        } else {
          pending.push(order);
        }
      } else {
        history.push(order);
      }
    }

    return {
      pendingOrders: pending,
      confirmedOrders: confirmed,
      historyOrders: history,
    };
  }, [orders]);

  return (
    <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
      <Navbar />

      <main className="max-w-[920px] mx-auto px-4 sm:px-6 pt-8 pb-24 md:pt-12">
        {/* Header */}
        <div className="flex items-end justify-between gap-4 pb-6 border-b border-white/10 mb-8">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.14em] text-[#D9FF00] mb-2">
              <Wallet size={13} />
              DIGITAL PASS WALLET
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F5F5F4]">
              My Tickets
            </h1>
            <p className="text-sm text-[#A1A1AA] mt-1">
              Confirmed QR entry passes, active holds, and past drops.
            </p>
          </div>

          {!authLoading && user?.role === "buyer" && (
            <TactileButton
              variant="secondary"
              size="sm"
              loading={loading}
              onClick={() => void loadWallet()}
              aria-label="Refresh ticket wallet"
              className="rounded-lg bg-[#111114] border-white/10"
            >
              <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
              <span className="hidden sm:inline">Refresh</span>
            </TactileButton>
          )}
        </div>

        {/* Auth Loading State */}
        {authLoading ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-xl bg-[#111114] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : !user ? (
          <div className="p-7 sm:p-10 rounded-xl bg-[#09090B] border border-white/10 text-center max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-xl bg-[#D9FF00]/10 border border-[#D9FF00]/30 flex items-center justify-center mx-auto mb-4">
              <Ticket size={22} className="text-[#D9FF00]" />
            </div>
            <h2 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
              Sign in to open your Ticket Wallet
            </h2>
            <p className="text-sm text-[#A1A1AA] mb-6 leading-relaxed">
              Access your holographic QR passes, resume pending holds, or jump
              in with Demo Buyer.
            </p>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/auth/login?redirect=/orders"
                onClick={() => playTap()}
                className="btn-primary w-full justify-center"
              >
                Sign in as Buyer
              </Link>
              <Link
                href="/auth/register?redirect=/orders"
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center"
              >
                Create Buyer Account
              </Link>
              <TactileButton
                variant="secondary"
                size="md"
                loading={switchingDemo}
                onClick={handleDemoBuyer}
                className="w-full"
              >
                <User size={15} className="text-[#D9FF00]" />
                Try Demo Buyer
              </TactileButton>
            </div>
          </div>
        ) : user.role === "organizer" ? (
          <div className="p-7 sm:p-10 rounded-xl bg-[#09090B] border border-[#7C3AED]/40 text-center max-w-lg mx-auto">
            <div className="w-12 h-12 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/35 flex items-center justify-center mx-auto mb-4">
              <LayoutDashboard size={22} className="text-[#C4B5FD]" />
            </div>
            <h2 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
              Organizer Session Active
            </h2>
            <p className="text-sm text-[#A1A1AA] mb-6 leading-relaxed">
              The Ticket Wallet displays buyer passes. Switch to Demo Buyer or
              sign in as a buyer to view tickets.
            </p>
            <div className="flex flex-col gap-2.5">
              <TactileButton
                variant="acid"
                size="md"
                loading={switchingDemo}
                onClick={handleDemoBuyer}
                className="w-full"
              >
                <User size={15} />
                Switch to Demo Buyer
              </TactileButton>
              <Link
                href="/auth/login?redirect=/orders"
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center"
              >
                Sign in as Buyer
              </Link>
              <Link
                href="/org/dashboard"
                onClick={() => playTap()}
                className="inline-flex items-center justify-center min-h-[44px] text-xs text-[#C4B5FD] hover:underline no-underline mt-1"
              >
                Back to Organizer Console →
              </Link>
            </div>
          </div>
        ) : loading && !hasLoaded ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-32 rounded-xl bg-[#111114] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="p-10 rounded-xl bg-[#09090B] border border-white/10 text-center max-w-lg mx-auto">
            <Ticket size={28} className="mx-auto mb-3 text-[#71717A]" />
            <h2 className="font-display text-lg font-bold text-[#F5F5F4] mb-1.5">
              Your wallet is empty
            </h2>
            <p className="text-sm text-[#A1A1AA] mb-6">
              Join a live drop queue to claim your first verified pass.
            </p>
            <Link
              href="/events"
              onClick={() => playTap()}
              className="btn-primary inline-flex justify-center"
            >
              Browse Live Drops
              <ArrowRight size={16} />
            </Link>
          </div>
        ) : (
          <motion.div
            variants={STAGGER_CONTAINER}
            initial={reducedMotion ? false : "hidden"}
            animate="visible"
            className="space-y-10"
          >
            {/* Swiss Hairline Wallet Summary Strip */}
            <motion.div
              variants={FADE_UP}
              className="grid grid-cols-3 gap-px bg-white/10 border border-white/10 rounded-xl overflow-hidden"
            >
              <div className="bg-[#09090B] p-4 sm:p-5">
                <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A]">
                  PASSES
                </div>
                <div className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#10B981] mt-1">
                  <RollingNumber value={confirmedOrders.length} />
                </div>
              </div>
              <div className="bg-[#09090B] p-4 sm:p-5">
                <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A]">
                  ACTIVE HOLDS
                </div>
                <div className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#F59E0B] mt-1">
                  <RollingNumber value={pendingOrders.length} />
                </div>
              </div>
              <div className="bg-[#09090B] p-4 sm:p-5">
                <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A]">
                  PAST
                </div>
                <div className="font-mono-tabular text-xl sm:text-2xl font-semibold text-[#A1A1AA] mt-1">
                  <RollingNumber value={historyOrders.length} />
                </div>
              </div>
            </motion.div>

            {/* 1. Active Pending Holds */}
            {pendingOrders.length > 0 && (
              <motion.section variants={FADE_UP} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="label text-[#F59E0B]">Active Checkout Holds</h2>
                  <span className="text-[11px] font-mono text-[#71717A]">
                    Complete before hold expires
                  </span>
                </div>

                <div className="space-y-3">
                  {pendingOrders.map((order) => {
                    const matchedEvent = order.event_id
                      ? eventMap[order.event_id]
                      : undefined;
                    const countdown = order.expires_at
                      ? formatCountdown(order.expires_at)
                      : null;
                    const resumeHref = matchedEvent
                      ? `/e/${matchedEvent.slug}/checkout`
                      : "/events";
                    const eventTitle =
                      order.event_name || matchedEvent?.name || "Reserved Drop";

                    return (
                      <div
                        key={order.id}
                        className="p-4 sm:p-5 rounded-xl bg-[#111114] border border-[#F59E0B]/40"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-start gap-3.5 min-w-0">
                            <div className="w-[72px] sm:w-[80px] shrink-0">
                              <EventPoster
                                bannerUrl={matchedEvent?.banner_url}
                                title={eventTitle}
                                slug={
                                  matchedEvent?.slug ||
                                  order.event_id ||
                                  order.order_ref
                                }
                                venue={order.event_venue || matchedEvent?.venue}
                                aspect="square"
                                className="rounded-lg border border-white/10"
                              />
                            </div>

                            <div className="min-w-0 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={cn(
                                    "badge",
                                    statusBadgeClass("PENDING")
                                  )}
                                >
                                  HOLD ACTIVE
                                </span>
                                <span className="font-mono text-xs text-[#A1A1AA]">
                                  {order.order_ref}
                                </span>
                                {countdown && (
                                  <span
                                    className={cn(
                                      "font-mono-tabular text-xs font-semibold inline-flex items-center gap-1 px-2 py-0.5 rounded border",
                                      countdown.state === "red" ||
                                        countdown.state === "shake"
                                        ? "text-[#EF4444] border-[#EF4444]/40 bg-[#EF4444]/10"
                                        : "text-[#F59E0B] border-[#F59E0B]/35 bg-[#F59E0B]/10"
                                    )}
                                  >
                                    <Clock size={11} />
                                    {countdown.text} left
                                  </span>
                                )}
                              </div>

                              <h3 className="font-display text-base sm:text-lg font-bold text-[#F5F5F4] truncate">
                                {eventTitle}
                              </h3>

                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A1AA]">
                                {order.event_venue && (
                                  <span className="inline-flex items-center gap-1 truncate">
                                    <MapPin
                                      size={12}
                                      className="text-[#71717A] shrink-0"
                                    />
                                    <span className="truncate">
                                      {order.event_venue}
                                    </span>
                                  </span>
                                )}
                                {typeof order.price_paise === "number" && (
                                  <span className="font-mono-tabular text-[#F5F5F4]">
                                    {formatPrice(order.price_paise)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <Link
                            href={resumeHref}
                            onClick={() => playTap()}
                            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-xl bg-[#D9FF00] hover:bg-[#C5EA00] text-[#09090B] font-semibold text-sm no-underline shrink-0 transition-colors"
                          >
                            {matchedEvent
                              ? "Resume Checkout →"
                              : "View Drops →"}
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.section>
            )}

            {/* 2. Confirmed Wallet Passes (Apple Wallet / DICE Pass Stack) */}
            <motion.section variants={FADE_UP} className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="label text-[#10B981]">Confirmed Passes</h2>
                <span className="text-[11px] font-mono text-[#71717A]">
                  Tap pass for 3D QR entry
                </span>
              </div>

              {confirmedOrders.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#111114] border border-white/10 text-sm text-[#A1A1AA]">
                  No confirmed passes yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {confirmedOrders.map((order, idx) => {
                    const matchedEvent = order.event_id
                      ? eventMap[order.event_id]
                      : undefined;
                    const eventTitle =
                      order.event_name || matchedEvent?.name || "FlashGate Pass";

                    return (
                      <Link
                        key={order.id}
                        href={`/orders/${order.id}/confirmed`}
                        onClick={() => playTap()}
                        className="block no-underline group"
                      >
                        <TiltCard
                          maxTilt={2.5}
                          spotlightColor="rgba(16, 185, 129, 0.12)"
                          className="bg-[#111114] border-white/10 hover:border-[#10B981]/50"
                        >
                          <div className="h-[2px] w-full bg-[#10B981]" />
                          <div className="p-4 sm:p-5 flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3.5 sm:gap-4 min-w-0 flex-1">
                              <div className="w-[72px] sm:w-[84px] shrink-0">
                                <EventPoster
                                  bannerUrl={matchedEvent?.banner_url}
                                  title={eventTitle}
                                  slug={
                                    matchedEvent?.slug ||
                                    order.event_id ||
                                    order.order_ref
                                  }
                                  venue={
                                    order.event_venue || matchedEvent?.venue
                                  }
                                  aspect="square"
                                  className="rounded-lg border border-white/10"
                                />
                              </div>

                              <div className="min-w-0 space-y-1.5 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={cn(
                                      "badge",
                                      statusBadgeClass("CONFIRMED")
                                    )}
                                  >
                                    <span
                                      className="live-dot"
                                      style={{ width: 5, height: 5 }}
                                    />
                                    CONFIRMED
                                  </span>
                                  <span className="font-mono text-xs text-[#D4D4D8]">
                                    {order.order_ref}
                                  </span>
                                  <span className="font-mono text-[10px] text-[#71717A] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/10">
                                    #{String(idx + 1).padStart(2, "0")}
                                  </span>
                                </div>

                                <h3 className="font-display text-base sm:text-lg font-bold text-[#F5F5F4] truncate group-hover:text-white">
                                  {eventTitle}
                                </h3>

                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A1AA]">
                                  {order.event_starts_at && (
                                    <span className="inline-flex items-center gap-1.5 font-mono-tabular">
                                      <Calendar
                                        size={12}
                                        className="text-[#10B981]"
                                      />
                                      {formatDateShort(order.event_starts_at)}
                                    </span>
                                  )}
                                  {order.event_venue && (
                                    <span className="inline-flex items-center gap-1.5 truncate">
                                      <MapPin
                                        size={12}
                                        className="text-[#71717A] shrink-0"
                                      />
                                      <span className="truncate">
                                        {order.event_venue}
                                      </span>
                                    </span>
                                  )}
                                  {typeof order.price_paise === "number" && (
                                    <span className="font-mono-tabular text-[#10B981] font-medium">
                                      {formatPrice(order.price_paise)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="shrink-0">
                              <span className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg bg-[#10B981]/10 border border-[#10B981]/30 text-xs font-medium text-[#10B981]">
                                <ShieldCheck size={14} />
                                <span className="hidden sm:inline">
                                  Open Pass
                                </span>
                                <ChevronRight size={14} />
                              </span>
                            </div>
                          </div>
                        </TiltCard>
                      </Link>
                    );
                  })}
                </div>
              )}
            </motion.section>

            {/* 3. Expired & Cancelled History */}
            {historyOrders.length > 0 && (
              <motion.section variants={FADE_UP} className="space-y-3">
                <h2 className="label">Expired &amp; Cancelled History</h2>
                <div className="rounded-xl bg-[#09090B] border border-white/10 divide-y divide-white/10 overflow-hidden">
                  {historyOrders.map((order) => {
                    const matchedEvent = order.event_id
                      ? eventMap[order.event_id]
                      : undefined;
                    const eventTitle =
                      order.event_name ||
                      matchedEvent?.name ||
                      "FlashGate Event";

                    return (
                      <div
                        key={order.id}
                        className="px-4 sm:px-5 py-4 flex items-center justify-between gap-4 opacity-80"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-[56px] shrink-0">
                            <EventPoster
                              bannerUrl={matchedEvent?.banner_url}
                              title={eventTitle}
                              slug={
                                matchedEvent?.slug ||
                                order.event_id ||
                                order.order_ref
                              }
                              venue={order.event_venue || matchedEvent?.venue}
                              aspect="square"
                              className="rounded-md border border-white/10 grayscale"
                            />
                          </div>
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  "badge",
                                  statusBadgeClass(order.status)
                                )}
                              >
                                {order.status}
                              </span>
                              <span className="font-mono text-xs text-[#71717A]">
                                {order.order_ref}
                              </span>
                            </div>
                            <div className="font-display text-sm font-bold text-[#E4E4E7] truncate">
                              {eventTitle}
                            </div>
                            {order.created_at && (
                              <div className="text-xs font-mono text-[#71717A]">
                                {formatRelative(order.created_at)}
                              </div>
                            )}
                          </div>
                        </div>

                        <Link
                          href="/events"
                          onClick={() => playTap()}
                          className="text-xs font-mono text-[#A1A1AA] hover:text-[#D9FF00] no-underline shrink-0 min-h-[44px] inline-flex items-center px-2"
                        >
                          Drops →
                        </Link>
                      </div>
                    );
                  })}
                </div>
              </motion.section>
            )}
          </motion.div>
        )}
      </main>
    </div>
  );
}
