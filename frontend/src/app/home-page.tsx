"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowRight,
  Calendar,
  LayoutDashboard,
  MapPin,
  Ticket,
  User,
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
import { eventsAPI, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn, formatDateShort, formatPrice, statusBadgeClass } from "@/lib/utils";
import { DropPosterCard } from "./events/_components/DropPosterCard";
import { EmptyDropsState } from "./events/_components/EmptyDropsState";
import { getDropStatusMeta, getErrorInfo, isEventLive } from "./events/_components/drop-utils";

export default function HomePage() {
  const router = useRouter();
  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [events, setEvents] = useState<FlashEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [demoLoading, setDemoLoading] = useState<"buyer" | "organizer" | null>(
    null
  );

  const loadEvents = useCallback(async () => {
    try {
      const r = await eventsAPI.list();
      setEvents(Array.isArray(r.data) ? r.data.slice(0, 9) : []);
    } catch {
      setEvents((prev) => prev);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    eventsAPI
      .list()
      .then((r) => {
        if (!active) return;
        setEvents(Array.isArray(r.data) ? r.data.slice(0, 9) : []);
      })
      .catch(() => {
        if (!active) return;
        setEvents([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDemoLogin = async (role: "buyer" | "organizer") => {
    if (demoLoading) return;
    setDemoLoading(role);
    try {
      await demoLogin(role);
      playConfirm();
      if (role === "buyer") {
        toast.success("Signed in as Demo Buyer");
        router.push("/events");
      } else {
        toast.success("Signed in as Demo Organizer");
        router.push("/org/dashboard");
      }
    } catch (err: unknown) {
      playError();
      const { status, detail } = getErrorInfo(err, "Demo login unavailable");
      if (status === 403) {
        toast.error("Demo mode is disabled in this environment.");
      } else {
        toast.error(detail);
      }
    } finally {
      setDemoLoading(null);
    }
  };

  const featuredEvent = useMemo(() => {
    if (events.length === 0) return null;
    return events.find((e) => isEventLive(e)) ?? events[0];
  }, [events]);

  const liveCount = useMemo(
    () => events.filter((e) => isEventLive(e)).length,
    [events]
  );

  const featuredMeta = featuredEvent ? getDropStatusMeta(featuredEvent) : null;

  return (
    <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
      <Navbar />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-5 pb-24 md:pt-8 md:pb-16 space-y-8 sm:space-y-10">
        {/* Compact Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10">
          <div className="inline-flex items-center gap-2.5">
            <span
              className={cn(
                "w-2 h-2 rounded-full shrink-0",
                liveCount > 0 ? "bg-[#D9FF00]" : "bg-[#71717A]"
              )}
            />
            <span className="font-mono-tabular text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A1A1AA]">
              TONIGHT &amp; UPCOMING DROPS
            </span>
            {!loading && events.length > 0 && (
              <span className="font-mono-tabular text-[11px] text-[#71717A]">
                · <RollingNumber value={liveCount} suffix=" LIVE" />
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!authLoading && user?.role === "buyer" && (
              <Link
                href="/orders"
                onClick={() => playTap()}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg bg-[#111114] hover:bg-[#18181D] border border-white/10 hover:border-white/20 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
              >
                <Ticket size={14} className="text-[#D9FF00]" />
                My Tickets
              </Link>
            )}

            {!authLoading && user?.role === "organizer" && (
              <Link
                href="/org/dashboard"
                onClick={() => playTap()}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg bg-[#111114] hover:bg-[#18181D] border border-white/10 hover:border-white/20 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
              >
                <LayoutDashboard size={14} className="text-[#A78BFA]" />
                Organizer Console
              </Link>
            )}

            {(!user || user.role !== "buyer") && (
              <TactileButton
                variant="secondary"
                size="sm"
                loading={demoLoading === "buyer"}
                disabled={demoLoading !== null}
                onClick={() => handleDemoLogin("buyer")}
                className="rounded-lg bg-[#111114] border-white/10 text-xs font-mono text-[#A1A1AA] hover:text-[#F5F5F4]"
              >
                <User size={13} className="text-[#D9FF00]" />
                Demo Buyer
              </TactileButton>
            )}

            {(!user || user.role !== "organizer") && (
              <TactileButton
                variant="secondary"
                size="sm"
                loading={demoLoading === "organizer"}
                disabled={demoLoading !== null}
                onClick={() => handleDemoLogin("organizer")}
                className="rounded-lg bg-[#111114] border-white/10 text-xs font-mono text-[#A1A1AA] hover:text-[#F5F5F4]"
              >
                <LayoutDashboard size={13} className="text-[#A78BFA]" />
                Demo Organizer
              </TactileButton>
            )}
          </div>
        </div>

        {/* Drops Content */}
        {loading ? (
          <div className="space-y-8">
            <div className="aspect-[4/5] md:aspect-[16/10] w-full rounded-xl bg-[#111114] border border-white/10 animate-pulse" />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="aspect-[4/5] rounded-xl bg-[#111114] border border-white/10 animate-pulse"
                />
              ))}
            </div>
          </div>
        ) : events.length === 0 ? (
          <EmptyDropsState onLoaded={loadEvents} />
        ) : (
          <>
            {/* Featured Drop Spotlight */}
            {featuredEvent && featuredMeta && (
              <motion.section
                variants={FADE_UP}
                initial={reducedMotion ? false : "hidden"}
                animate="visible"
                aria-label="Featured Drop Spotlight"
              >
                <Link
                  href={`/e/${featuredEvent.slug}`}
                  onClick={() => playTap()}
                  className="block rounded-xl overflow-hidden border border-white/10 hover:border-white/25 bg-[#09090B] no-underline group transition-colors"
                >
                  <EventPoster
                    bannerUrl={featuredEvent.banner_url}
                    title={featuredEvent.name}
                    slug={featuredEvent.slug}
                    venue={featuredEvent.venue}
                    aspect="portrait"
                    className="md:aspect-[16/10]"
                  >
                    <div className="flex flex-col justify-end h-full p-5 sm:p-8 lg:p-10">
                      <div className="flex flex-wrap items-center gap-2">
                        {featuredMeta.isLive ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] bg-[#D9FF00] text-[#09090B] font-mono-tabular text-[11px] font-bold uppercase tracking-[0.1em]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#09090B]" />
                            {featuredMeta.badgeLabel}
                          </span>
                        ) : (
                          <span
                            className={cn(
                              "badge",
                              statusBadgeClass(featuredMeta.statusKey)
                            )}
                          >
                            {featuredMeta.badgeLabel}
                          </span>
                        )}

                        <span className="font-mono-tabular text-xs font-semibold px-2.5 py-1 rounded-[4px] bg-[#09090B]/85 backdrop-blur-md border border-white/15 text-[#F5F5F4]">
                          {formatPrice(featuredEvent.price_paise)}
                        </span>
                      </div>

                      <h1 className="font-display text-2xl sm:text-4xl lg:text-[46px] font-extrabold tracking-[-0.03em] leading-[1.06] text-[#F5F5F4] mt-3 max-w-[780px] group-hover:text-white">
                        {featuredEvent.name}
                      </h1>

                      {(featuredEvent.starts_at || featuredEvent.venue) && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs sm:text-sm text-[#A1A1AA]">
                          {featuredEvent.starts_at && (
                            <span className="inline-flex items-center gap-1.5 font-mono-tabular text-[#D4D4D8]">
                              <Calendar size={14} className="text-[#D9FF00]" />
                              {formatDateShort(featuredEvent.starts_at)}
                            </span>
                          )}
                          {featuredEvent.venue && (
                            <span className="inline-flex items-center gap-1.5">
                              <MapPin size={14} className="text-[#A1A1AA]" />
                              {featuredEvent.venue}
                            </span>
                          )}
                        </div>
                      )}

                      <div className="mt-5 pt-4 border-t border-white/10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                        <div className="flex-1 max-w-[360px] space-y-2">
                          <InventoryBar
                            available={featuredMeta.avail}
                            total={featuredEvent.total_inventory}
                            showLabel={false}
                            height={2}
                          />
                          <div className="flex items-center justify-between text-xs font-mono-tabular text-[#A1A1AA]">
                            <span className="text-[#F5F5F4]">
                              <RollingNumber value={featuredMeta.avail} /> /{" "}
                              {featuredEvent.total_inventory.toLocaleString("en-US")}{" "}
                              left
                            </span>
                            {featuredMeta.queueDepth > 0 && (
                              <span className="text-[#D9FF00]">
                                <RollingNumber
                                  value={featuredMeta.queueDepth}
                                  suffix=" in queue"
                                />
                              </span>
                            )}
                          </div>
                        </div>

                        <span className="inline-flex items-center justify-center gap-2 min-h-[48px] px-6 rounded-xl bg-[#D9FF00] group-hover:bg-[#C5EA00] text-[#09090B] font-semibold text-sm shrink-0 transition-colors">
                          Enter Drop →
                        </span>
                      </div>
                    </div>
                  </EventPoster>
                </Link>
              </motion.section>
            )}

            {/* Drops Grid / Mobile Snap Rail */}
            <section aria-label="Live Drops">
              <div className="flex items-end justify-between gap-4 mb-5">
                <div>
                  <div className="font-mono-tabular text-[11px] uppercase tracking-[0.12em] text-[#71717A] mb-1">
                    LIVE INVENTORY
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F5F5F4] tracking-tight">
                    Drops on Deck
                  </h2>
                </div>

                <Link
                  href="/events"
                  onClick={() => playTap()}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs font-mono uppercase tracking-wider text-[#A1A1AA] hover:text-[#D9FF00] no-underline transition-colors"
                >
                  All Drops
                  <ArrowRight size={14} />
                </Link>
              </div>

              {/* Mobile (< md): horizontal touch-snap poster rail */}
              <div className="flex md:hidden gap-3.5 overflow-x-auto snap-x snap-mandatory -mx-4 px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {events.slice(0, 6).map((event) => (
                  <div
                    key={event.id}
                    className="snap-center shrink-0 w-[80vw] max-w-[320px]"
                  >
                    <DropPosterCard
                      event={event}
                      headingAs="h3"
                      onNavigate={() => playTap()}
                    />
                  </div>
                ))}
              </div>

              {/* Desktop (>= md): 3-column aspect-[4/5] poster grid */}
              <div className="hidden md:grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {events.slice(0, 6).map((event) => (
                  <DropPosterCard
                    key={event.id}
                    event={event}
                    headingAs="h3"
                    onNavigate={() => playTap()}
                  />
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-white/10 py-6 px-4 sm:px-6 text-center text-xs text-[#71717A] pb-24 md:pb-8">
        <span className="font-display font-bold text-[#F5F5F4]">
          Flash<span className="text-[#D9FF00]">Gate</span>
        </span>{" "}
        <span className="font-mono-tabular text-[11px] uppercase tracking-wider text-[#71717A]">
          · Fair Queue Drops
        </span>
      </footer>
    </div>
  );
}
