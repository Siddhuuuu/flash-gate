"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  LayoutDashboard,
  MapPin,
  Share2,
  ShieldCheck,
  Ticket,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/shared/Navbar";
import EventPoster from "@/components/ui/EventPoster";
import InventoryBar from "@/components/ui/InventoryBar";
import {
  FADE_UP,
  RollingNumber,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { eventsAPI, queueAPI, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import {
  cn,
  formatDate,
  formatPrice,
  statusBadgeClass,
} from "@/lib/utils";
import {
  getDropStatusMeta,
  getErrorInfo,
} from "@/app/events/_components/drop-utils";

interface JoinQueueResponse {
  status?: string;
  position?: number;
  queue_depth?: number;
  admission_token?: string;
  message?: string;
}

export default function EventPage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playAdmit, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [event, setEvent] = useState<FlashEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [joiningQueue, setJoiningQueue] = useState(false);
  const [switchingDemo, setSwitchingDemo] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!slug) return;
    let active = true;

    const loadEvent = async (isInitial: boolean) => {
      try {
        const r = await eventsAPI.getBySlug(slug);
        if (!active) return;
        setEvent(r.data);
        setNotFound(false);
      } catch (err: unknown) {
        if (!active) return;
        if (isInitial) {
          const { status } = getErrorInfo(err, "Event not found");
          if (status === 404) {
            setNotFound(true);
          } else {
            toast.error("Could not load event details");
          }
        }
      } finally {
        if (active && isInitial) setLoading(false);
      }
    };

    void loadEvent(true);
    const interval = setInterval(() => {
      void loadEvent(false);
    }, 8000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [slug]);

  const handleShare = async () => {
    if (!event || typeof window === "undefined") return;
    playTap();
    const url = `${window.location.origin}/e/${event.slug}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: event.name,
          text: `Join the fair drop queue for ${event.name} on FlashGate`,
          url,
        });
        toast.success("Drop link shared");
        return;
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Drop link copied!");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      playError();
      toast.error("Could not copy link");
    }
  };

  const handleSwitchToDemoBuyer = async () => {
    if (switchingDemo) return;
    setSwitchingDemo(true);
    try {
      await demoLogin("buyer");
      playConfirm();
      toast.success("Switched to Demo Buyer — ready to join waiting room");
    } catch (err: unknown) {
      playError();
      const { status, detail } = getErrorInfo(err, "Demo mode unavailable");
      if (status === 403) {
        toast.error("Demo mode is disabled in this environment.");
      } else {
        toast.error(detail);
      }
    } finally {
      setSwitchingDemo(false);
    }
  };

  const handleJoinQueue = async () => {
    if (authLoading || !event) return;
    if (!user) {
      router.push(`/auth/login?redirect=${encodeURIComponent(`/e/${slug}`)}`);
      return;
    }
    if (user.role === "organizer") {
      playError();
      toast.error(
        "Organizer sessions cannot join buyer queues. Switch to a buyer account."
      );
      return;
    }

    setJoiningQueue(true);
    try {
      const res = await queueAPI.join(event.id);
      const data = (res.data || {}) as JoinQueueResponse;
      if (data.status === "admitted" && data.admission_token) {
        localStorage.setItem("fg_admission_token", data.admission_token);
        playAdmit();
      } else {
        playConfirm();
      }
      router.push(`/e/${slug}/queue`);
    } catch (err: unknown) {
      const { detail } = getErrorInfo(err, "Could not join waiting room");
      if (detail.toLowerCase().includes("admitted")) {
        playAdmit();
        router.push(`/e/${slug}/queue`);
        return;
      }
      playError();
      toast.error(detail);
    } finally {
      setJoiningQueue(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
        <Navbar />
        <div className="max-w-[1160px] mx-auto md:px-6 md:pt-6 space-y-6">
          <div className="aspect-[4/5] max-h-[420px] md:aspect-[16/10] md:max-h-[460px] md:rounded-xl bg-[#111114] border-b md:border border-white/10 animate-pulse" />
          <div className="px-4 md:px-0 grid grid-cols-1 md:grid-cols-[1fr_360px] gap-6">
            <div className="h-[240px] rounded-xl bg-[#111114] border border-white/10 animate-pulse" />
            <div className="h-[280px] rounded-xl bg-[#111114] border border-white/10 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (notFound || !event) {
    return (
      <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4] flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center px-4 py-16">
          <div className="max-w-md w-full p-8 rounded-xl bg-[#111114] border border-white/10 text-center">
            <AlertCircle size={32} className="mx-auto mb-3 text-[#71717A]" />
            <h1 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
              Drop not found
            </h1>
            <p className="text-sm text-[#A1A1AA] mb-6">
              This drop link may have expired or been unpublished by the organizer.
            </p>
            <Link
              href="/events"
              onClick={() => playTap()}
              className="btn-secondary w-full justify-center"
            >
              Browse Live Drops
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { avail, queueDepth, soldOut, isLive, statusKey, badgeLabel } =
    getDropStatusMeta(event);
  const isOrganizerSession = !authLoading && user?.role === "organizer";
  const inactiveLabel =
    event.status === "draft"
      ? "Not Live Yet"
      : event.status === "paused"
        ? "Admissions Paused"
        : "Drop Ended";

  return (
    <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
      <Navbar />

      {/* Full-Bleed Hero Poster (edge-to-edge on mobile, hairline frame on desktop) */}
      <div className="w-full md:max-w-[1160px] md:mx-auto md:px-6 md:pt-6">
        <div className="relative overflow-hidden border-b border-white/10 md:border md:rounded-xl bg-[#09090B]">
          {/* Floating Glass Back & Share Controls */}
          <div className="pointer-events-none absolute top-3 inset-x-3 sm:top-4 sm:inset-x-4 z-20 flex items-center justify-between gap-2">
            <Link
              href="/events"
              onClick={() => playTap()}
              aria-label="Back to drops"
              className="pointer-events-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#09090B]/75 backdrop-blur-md border border-white/15 hover:border-white/30 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
            >
              <ArrowLeft size={15} />
              <span className="hidden sm:inline">Drops</span>
            </Link>

            <button
              type="button"
              onClick={handleShare}
              aria-label="Share drop link"
              className="pointer-events-auto inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-3.5 rounded-xl bg-[#09090B]/75 backdrop-blur-md border border-white/15 hover:border-white/30 text-xs font-medium text-[#F5F5F4] cursor-pointer transition-colors"
            >
              {copied ? (
                <Check size={14} className="text-[#D9FF00]" />
              ) : (
                <Share2 size={14} className="text-[#D9FF00]" />
              )}
              <span className="hidden sm:inline">
                {copied ? "Copied" : "Share"}
              </span>
            </button>
          </div>

          <EventPoster
            bannerUrl={event.banner_url}
            title={event.name}
            slug={event.slug}
            venue={event.venue}
            aspect="portrait"
            className="aspect-[4/5] max-h-[420px] md:aspect-[16/10] md:max-h-[460px]"
          >
            <div className="flex flex-col justify-end h-full p-4 sm:p-6 md:p-8">
              <div className="flex flex-wrap items-center gap-2">
                {isLive ? (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#D9FF00] text-[#09090B] font-mono-tabular text-[11px] font-bold uppercase tracking-[0.1em]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#09090B]" />
                    {badgeLabel}
                  </span>
                ) : (
                  <span className={cn("badge", statusBadgeClass(statusKey))}>
                    {badgeLabel}
                  </span>
                )}
                {event.organizer_name && (
                  <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-[#D4D4D8] px-2.5 py-1 rounded-[4px] bg-[#09090B]/80 backdrop-blur-md border border-white/15">
                    HOST · {event.organizer_name}
                  </span>
                )}
              </div>
            </div>
          </EventPoster>
        </div>
      </div>

      {/* Tight Editorial Detail Layout */}
      <main className="max-w-[1160px] mx-auto px-4 sm:px-6 pt-6 pb-40 md:pt-8 md:pb-20">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_360px] gap-6 lg:gap-8 items-start">
          <motion.div
            variants={FADE_UP}
            initial={reducedMotion ? false : "hidden"}
            animate="visible"
            className="space-y-6 min-w-0"
          >
            {/* Title + Date/Time + Venue */}
            <div>
              <h1 className="font-display text-[clamp(28px,4.8vw,46px)] font-extrabold tracking-[-0.03em] leading-[1.06] text-[#F5F5F4]">
                {event.name}
              </h1>

              {(event.starts_at || event.venue) && (
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#A1A1AA]">
                  {event.starts_at && (
                    <div className="inline-flex items-center gap-2 font-mono-tabular text-xs sm:text-sm text-[#D4D4D8]">
                      <Calendar size={15} className="text-[#D9FF00] shrink-0" />
                      <span>{formatDate(event.starts_at)}</span>
                    </div>
                  )}
                  {event.venue && (
                    <div className="inline-flex items-center gap-2 text-xs sm:text-sm">
                      <MapPin size={15} className="text-[#A1A1AA] shrink-0" />
                      <span>{event.venue}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Strict 1px border-white/10 Swiss Hairline Telemetry Strip */}
            <section
              aria-label="Live drop telemetry"
              className="border border-white/10 rounded-xl overflow-hidden bg-[#09090B]"
            >
              <div className="grid grid-cols-3 gap-px bg-white/10">
                <div className="bg-[#09090B] p-4 sm:p-5">
                  <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A] mb-1.5">
                    REMAINING
                  </div>
                  <div
                    className={cn(
                      "font-mono-tabular text-xl sm:text-3xl font-semibold",
                      soldOut ? "text-[#EF4444]" : "text-[#F5F5F4]"
                    )}
                  >
                    <RollingNumber value={avail} />
                  </div>
                </div>

                <div className="bg-[#09090B] p-4 sm:p-5">
                  <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A] mb-1.5">
                    IN QUEUE
                  </div>
                  <div className="font-mono-tabular text-xl sm:text-3xl font-semibold text-[#10B981] inline-flex items-center gap-1.5">
                    <Users size={15} className="hidden sm:inline shrink-0" />
                    <RollingNumber value={queueDepth} />
                  </div>
                </div>

                <div className="bg-[#09090B] p-4 sm:p-5">
                  <div className="text-[10px] font-mono uppercase tracking-[0.12em] text-[#71717A] mb-1.5">
                    PRICE
                  </div>
                  <div className="font-mono-tabular text-xl sm:text-3xl font-semibold text-[#F5F5F4]">
                    {formatPrice(event.price_paise)}
                  </div>
                </div>
              </div>

              <div className="border-t border-white/10 px-4 sm:px-5 py-3 space-y-2">
                <InventoryBar
                  available={avail}
                  total={event.total_inventory}
                  showLabel={false}
                  height={2}
                />
                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#71717A]">
                  <span>
                    {avail.toLocaleString("en-US")} /{" "}
                    {event.total_inventory.toLocaleString("en-US")} remaining
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#10B981]" />
                    Live · 8s sync
                  </span>
                </div>
              </div>
            </section>

            {/* Organizer Role Guard (preserved for authLoading === false) */}
            {isOrganizerSession && (
              <div
                role="alert"
                className="p-5 rounded-xl bg-[#111114] border border-[#7C3AED]/40 space-y-3"
              >
                <div className="flex items-start gap-3">
                  <LayoutDashboard
                    size={18}
                    className="text-[#C4B5FD] shrink-0 mt-0.5"
                  />
                  <div className="min-w-0">
                    <h2 className="font-display text-sm font-bold text-[#F5F5F4]">
                      Organizer session active
                    </h2>
                    <p className="text-xs text-[#A1A1AA] mt-1 leading-relaxed">
                      Waiting rooms require a buyer account. Switch to Demo Buyer
                      or sign in as a buyer to enter the queue &amp; checkout.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <TactileButton
                    variant="acid"
                    size="sm"
                    loading={switchingDemo}
                    onClick={handleSwitchToDemoBuyer}
                  >
                    <User size={14} />
                    Switch to Demo Buyer
                  </TactileButton>
                  <Link
                    href={`/auth/login?redirect=${encodeURIComponent(`/e/${slug}`)}`}
                    onClick={() => playTap()}
                    className="inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
                  >
                    Sign in as Buyer
                  </Link>
                </div>
              </div>
            )}

            {/* Drop Notes */}
            {event.description && (
              <section className="p-5 sm:p-6 rounded-xl bg-[#111114] border border-white/10">
                <div className="label mb-2.5">Drop Notes</div>
                <p className="text-sm text-[#A1A1AA] leading-relaxed whitespace-pre-wrap">
                  {event.description}
                </p>
              </section>
            )}
          </motion.div>

          {/* Desktop Right Sticky Ticket Console (>= md) */}
          <aside className="hidden md:block sticky top-20 space-y-3">
            <div className="p-6 rounded-xl bg-[#111114] border border-white/10">
              <div className="flex items-center justify-between mb-4">
                <span className="label">Ticket Tier</span>
                <span className="font-mono-tabular text-[11px] text-[#71717A]">
                  1 PER BUYER
                </span>
              </div>

              <div className="flex items-baseline justify-between gap-2 mb-1">
                <span className="text-base font-semibold text-[#F5F5F4]">
                  General Admission
                </span>
                <span className="font-mono-tabular text-2xl font-bold text-[#F5F5F4]">
                  {formatPrice(event.price_paise)}
                </span>
              </div>
              <p className="text-xs text-[#71717A] mb-5">
                Cryptographic QR pass issued upon confirmation
              </p>

              <hr className="divider mb-5" />

              {soldOut ? (
                <div className="py-4 text-center space-y-1.5">
                  <div className="font-display text-2xl font-extrabold text-[#EF4444]">
                    Sold Out
                  </div>
                  <p className="text-xs text-[#71717A]">
                    All {event.total_inventory.toLocaleString("en-US")} passes claimed.
                  </p>
                </div>
              ) : !isLive ? (
                <div className="py-4 text-center space-y-1.5">
                  <div className="text-sm font-semibold text-[#F59E0B]">
                    {inactiveLabel}
                  </div>
                  <p className="text-xs text-[#71717A]">
                    Status checks automatically every 8 seconds.
                  </p>
                </div>
              ) : authLoading ? (
                <TactileButton
                  variant="secondary"
                  size="lg"
                  disabled
                  className="w-full"
                >
                  Checking session...
                </TactileButton>
              ) : isOrganizerSession ? (
                <div className="space-y-2.5">
                  <TactileButton
                    variant="acid"
                    size="lg"
                    loading={switchingDemo}
                    onClick={handleSwitchToDemoBuyer}
                    className="w-full"
                  >
                    <User size={16} />
                    Switch to Demo Buyer
                  </TactileButton>
                  <Link
                    href={`/auth/login?redirect=${encodeURIComponent(`/e/${slug}`)}`}
                    onClick={() => playTap()}
                    className="btn-secondary w-full justify-center text-xs"
                  >
                    Sign in with Buyer Account
                  </Link>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <TactileButton
                    variant="acid"
                    size="lg"
                    loading={joiningQueue}
                    onClick={handleJoinQueue}
                    className="w-full"
                  >
                    <Ticket size={17} />
                    Join Waiting Room
                  </TactileButton>
                  {!user && (
                    <TactileButton
                      variant="secondary"
                      size="md"
                      loading={switchingDemo}
                      onClick={handleSwitchToDemoBuyer}
                      className="w-full text-xs"
                    >
                      <User size={14} className="text-[#D9FF00]" />
                      Or 1-Tap Demo Buyer
                    </TactileButton>
                  )}
                  <p className="text-[11px] font-mono text-[#71717A] text-center pt-1">
                    Timestamp-ordered FIFO gate
                  </p>
                </div>
              )}

              <div className="mt-5 pt-4 border-t border-white/10 space-y-2">
                {[
                  "Atomic Redis + Postgres hold lock",
                  "Live WebSocket queue updates",
                  "Zero-oversell verified admission",
                ].map((sig) => (
                  <div
                    key={sig}
                    className="flex items-center gap-2 text-xs text-[#A1A1AA]"
                  >
                    <ShieldCheck size={13} className="text-[#10B981] shrink-0" />
                    <span>{sig}</span>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Thumb-Zone Dock (< md) */}
      <div className="md:hidden fixed inset-x-0 bottom-[calc(61px+env(safe-area-inset-bottom,0px))] z-30 bg-[#09090B]/92 backdrop-blur-xl border-t border-white/10 px-4 py-3">
        <div className="max-w-[540px] mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono-tabular text-lg font-bold text-[#F5F5F4] leading-tight">
              {formatPrice(event.price_paise)}
            </div>
            <div className="font-mono-tabular text-xs text-[#A1A1AA] inline-flex items-center gap-1.5 mt-0.5">
              <span
                className={cn(
                  "w-1.5 h-1.5 rounded-full shrink-0",
                  isLive ? "bg-[#D9FF00]" : soldOut ? "bg-[#EF4444]" : "bg-[#F59E0B]"
                )}
              />
              <RollingNumber value={avail} suffix=" left" />
            </div>
          </div>

          {soldOut ? (
            <div className="min-h-[48px] px-5 rounded-xl bg-[#EF4444]/10 border border-[#EF4444]/30 flex items-center justify-center text-xs font-mono font-semibold uppercase text-[#EF4444] shrink-0">
              Sold Out
            </div>
          ) : !isLive ? (
            <div className="min-h-[48px] px-4 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/30 flex items-center justify-center text-xs font-mono font-semibold text-[#F59E0B] shrink-0">
              {inactiveLabel}
            </div>
          ) : authLoading ? (
            <TactileButton
              variant="secondary"
              size="lg"
              disabled
              className="min-h-[48px] px-5 shrink-0"
            >
              Checking...
            </TactileButton>
          ) : isOrganizerSession ? (
            <TactileButton
              variant="acid"
              size="lg"
              loading={switchingDemo}
              onClick={handleSwitchToDemoBuyer}
              className="min-h-[48px] px-4 shrink-0"
            >
              <User size={16} />
              Switch to Demo Buyer
            </TactileButton>
          ) : (
            <TactileButton
              variant="acid"
              size="lg"
              loading={joiningQueue}
              onClick={handleJoinQueue}
              className="min-h-[48px] px-5 shrink-0"
            >
              Join Waiting Room
            </TactileButton>
          )}
        </div>
      </div>
    </div>
  );
}
