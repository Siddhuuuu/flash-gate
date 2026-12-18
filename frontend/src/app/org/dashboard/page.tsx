"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  Activity,
  ArrowRight,
  IndianRupee,
  Plus,
  RefreshCw,
  TicketCheck,
  Users,
  Zap,
} from "lucide-react";
import OrgSidebar from "@/components/shared/OrgSidebar";
import MetricCard from "@/components/ui/MetricCard";
import {
  FADE_UP,
  RollingNumber,
  STAGGER_CONTAINER,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { orgAPI, type EventTelemetry, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn, formatPrice } from "@/lib/utils";
import {
  buildDropUrl,
  fetchEventsTelemetryMap,
  getApiErrorMessage,
  runEventStatusAction,
} from "../_lib/org-utils";
import { OrgEventRow } from "../_components/OrgEventRow";

export default function OrgDashboardPage() {
  const { user, authLoading } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  const [events, setEvents] = useState<FlashEvent[]>([]);
  const [telemetryMap, setTelemetryMap] = useState<Record<string, EventTelemetry>>({});
  const [loading, setLoading] = useState(true);
  const [telemetryLoading, setTelemetryLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "organizer")) {
      router.push("/org/auth/login");
    }
  }, [user, authLoading, router]);

  const loadDashboard = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await orgAPI.listEvents();
      const fetchedEvents = res.data;
      setEvents(fetchedEvents);
      setLoading(false);

      const hasActiveOrPast = fetchedEvents.some((ev) => ev.status !== "draft");
      if (hasActiveOrPast) {
        setTelemetryLoading(true);
        const map = await fetchEventsTelemetryMap(fetchedEvents);
        setTelemetryMap(map);
      } else {
        setTelemetryMap({});
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load organizer dashboard"));
    } finally {
      setLoading(false);
      setTelemetryLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || user?.role !== "organizer") return;
    let cancelled = false;
    const init = async () => {
      await Promise.resolve();
      if (!cancelled) {
        await loadDashboard(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, loadDashboard]);

  const handleStatusAction = async (event: FlashEvent) => {
    setBusyActionId(event.id);
    try {
      const msg = await runEventStatusAction(event);
      playConfirm();
      toast.success(msg);
      await loadDashboard(false);
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Failed to update event status"));
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCopyLink = async (event: FlashEvent) => {
    try {
      await navigator.clipboard.writeText(buildDropUrl(event.slug));
      toast.success(`Drop link copied for ${event.name}`);
    } catch {
      playError();
      toast.error("Could not copy drop link");
    }
  };

  if (authLoading || !user || user.role !== "organizer") {
    return <div className="min-h-[100dvh] bg-[#09090B]" />;
  }

  const liveCount = events.filter((e) => e.status === "live").length;
  const nonDraftEvents = events.filter((e) => e.status !== "draft");
  const syncedNonDraftCount = nonDraftEvents.filter((e) => Boolean(telemetryMap[e.id])).length;

  const confirmedSold = nonDraftEvents.reduce(
    (sum, e) => sum + (telemetryMap[e.id]?.confirmed_count ?? 0),
    0
  );
  const pendingHolds = nonDraftEvents.reduce(
    (sum, e) => sum + (telemetryMap[e.id]?.pending_holds_count ?? 0),
    0
  );
  const confirmedRevenuePaise = nonDraftEvents.reduce(
    (sum, e) => sum + (telemetryMap[e.id]?.revenue_paise ?? 0),
    0
  );
  const inQueueNow = events.reduce(
    (sum, e) => sum + (telemetryMap[e.id]?.queue_depth ?? e.queue_depth ?? 0),
    0
  );
  const allInSync = nonDraftEvents.every(
    (e) => telemetryMap[e.id] === undefined || telemetryMap[e.id].in_sync
  );

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex">
      <OrgSidebar />

      <main className="flex-1 min-w-0 pt-16 md:pt-8 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-14 pb-safe">
        <div className="max-w-[1220px] mx-auto pt-4 md:pt-0 space-y-6">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded bg-[#111114] border border-white/10 text-[11px] font-mono-tabular uppercase tracking-[0.1em] text-[#A1A1AA] mb-2.5">
                <span
                  className={cn(
                    "w-1.5 h-1.5 rounded-full",
                    allInSync ? "bg-[#10B981]" : "bg-[#EF4444]"
                  )}
                />
                {liveCount > 0
                  ? `${liveCount} Live Drop${liveCount === 1 ? "" : "s"}`
                  : "Command Center"}
              </div>
              <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F5F5F4]">
                Welcome back{user.name ? `, ${user.name.split(" ")[0]}` : ""}
              </h1>
              <p className="text-sm text-[#A1A1AA] mt-1">
                Real-time inventory, waiting room depth, and settled revenue across your drops.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <TactileButton
                variant="secondary"
                size="md"
                loading={refreshing}
                onClick={() => void loadDashboard(true)}
                aria-label="Refresh telemetry"
              >
                <RefreshCw size={14} />
                <span className="hidden sm:inline">Refresh</span>
              </TactileButton>

              <Link
                href="/org/events/new"
                onClick={() => playTap()}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 sm:px-5 rounded-xl text-sm font-semibold text-[#09090B] bg-[#D9FF00] hover:bg-[#C5EA00] border border-[#D9FF00]/45 no-underline transition-colors"
              >
                <Plus size={16} />
                New Event
              </Link>
            </div>
          </div>

          {/* Metrics strip */}
          <motion.div
            variants={reducedMotion ? undefined : STAGGER_CONTAINER}
            initial={reducedMotion ? undefined : "hidden"}
            animate={reducedMotion ? undefined : "visible"}
            className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5"
          >
            <motion.div variants={reducedMotion ? undefined : FADE_UP}>
              <MetricCard
                label="Live drops"
                value={liveCount}
                subtext={`${events.length} total event${events.length === 1 ? "" : "s"}`}
                accent="acid"
                icon={<Zap size={18} className="text-[#D9FF00]" />}
                loading={loading}
              />
            </motion.div>

            <motion.div variants={reducedMotion ? undefined : FADE_UP}>
              <MetricCard
                label="Confirmed tickets sold"
                value={confirmedSold}
                subtext={
                  pendingHolds > 0
                    ? `${pendingHolds.toLocaleString("en-US")} active pending hold${pendingHolds === 1 ? "" : "s"}`
                    : "CONFIRMED orders only"
                }
                accent="default"
                icon={<TicketCheck size={18} />}
                loading={loading || (nonDraftEvents.length > 0 && telemetryLoading)}
              />
            </motion.div>

            <motion.div variants={reducedMotion ? undefined : FADE_UP}>
              <MetricCard
                label="In queue right now"
                value={inQueueNow}
                subtext="FIFO waiting room depth"
                accent="default"
                icon={<Users size={18} className="text-[#A1A1AA]" />}
                loading={loading}
              />
            </motion.div>

            <motion.div variants={reducedMotion ? undefined : FADE_UP}>
              <MetricCard
                label="Confirmed revenue"
                value={formatPrice(confirmedRevenuePaise)}
                subtext={
                  nonDraftEvents.length > 0 && syncedNonDraftCount < nonDraftEvents.length
                    ? `Synced ${syncedNonDraftCount}/${nonDraftEvents.length} active drops`
                    : "Settled CONFIRMED orders"
                }
                accent="green"
                icon={<IndianRupee size={18} className="text-[#10B981]" />}
                loading={loading || (nonDraftEvents.length > 0 && telemetryLoading)}
              />
            </motion.div>
          </motion.div>

          {/* Events command list */}
          <div className="border border-white/10 rounded-lg bg-[#111114] overflow-hidden">
            <div className="px-4 sm:px-6 py-4 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Activity size={14} className="text-[#D9FF00]" />
                <span className="label">Your Drops</span>
                {!loading && (
                  <span className="text-[11px] font-mono-tabular text-[#71717A]">
                    (<RollingNumber value={events.length} />)
                  </span>
                )}
              </div>
              {events.length > 0 && (
                <Link
                  href="/org/events"
                  onClick={() => playTap()}
                  className="inline-flex items-center gap-1 min-h-[44px] px-2 text-xs font-medium text-[#A1A1AA] hover:text-[#F5F5F4] no-underline transition-colors"
                >
                  View all
                  <ArrowRight size={13} />
                </Link>
              )}
            </div>

            {loading ? (
              <div className="p-4 sm:p-6 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-20 rounded-lg bg-[#09090B] border border-white/10 animate-pulse"
                  />
                ))}
              </div>
            ) : events.length === 0 ? (
              <div className="px-6 py-14 text-center space-y-4">
                <div className="w-12 h-12 mx-auto rounded-lg bg-[#09090B] border border-white/10 flex items-center justify-center text-[#D9FF00]">
                  <Zap size={22} />
                </div>
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-bold text-[#F5F5F4]">
                    No drops configured yet
                  </h2>
                  <p className="text-sm text-[#71717A] max-w-sm mx-auto">
                    Launch your first flash drop with Redis Lua atomic holds and live War Room telemetry.
                  </p>
                </div>
                <Link
                  href="/org/events/new"
                  onClick={() => playTap()}
                  className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl text-sm font-semibold text-[#09090B] bg-[#D9FF00] hover:bg-[#C5EA00] border border-[#D9FF00]/45 no-underline transition-colors"
                >
                  <Plus size={16} />
                  Create your first event
                </Link>
              </div>
            ) : (
              <>
                {/* Desktop table header */}
                <div className="hidden md:grid md:grid-cols-[minmax(0,1.65fr)_minmax(200px,1.05fr)_140px_auto] gap-5 px-6 py-2.5 border-b border-white/10 bg-[#09090B] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#71717A] font-mono-tabular">
                  <span>Event</span>
                  <span>Inventory &amp; Holds</span>
                  <span className="text-right">Confirmed Rev / Queue</span>
                  <span className="text-right">Controls</span>
                </div>

                <div>
                  {events.slice(0, 6).map((event) => (
                    <OrgEventRow
                      key={event.id}
                      event={event}
                      telemetry={telemetryMap[event.id]}
                      busy={busyActionId === event.id}
                      onStatusAction={(ev) => void handleStatusAction(ev)}
                      onCopyLink={(ev) => void handleCopyLink(ev)}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
