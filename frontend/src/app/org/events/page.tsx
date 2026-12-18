"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { Plus, RefreshCw, Search, Zap } from "lucide-react";
import OrgSidebar from "@/components/shared/OrgSidebar";
import {
  RollingNumber,
  SPRING_SNAPPY,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { orgAPI, type EventTelemetry, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import {
  buildDropUrl,
  fetchEventsTelemetryMap,
  getApiErrorMessage,
  runEventStatusAction,
} from "../_lib/org-utils";
import { OrgEventRow } from "../_components/OrgEventRow";

type StatusFilter = "all" | "live" | "paused" | "draft" | "sold_out" | "ended";

const FILTER_TABS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "paused", label: "Paused" },
  { key: "draft", label: "Draft" },
  { key: "sold_out", label: "Sold Out" },
  { key: "ended", label: "Ended" },
];

export default function OrgEventsPage() {
  const { user, authLoading } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  const [events, setEvents] = useState<FlashEvent[]>([]);
  const [telemetryMap, setTelemetryMap] = useState<Record<string, EventTelemetry>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>("all");
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "organizer")) {
      router.push("/org/auth/login");
    }
  }, [user, authLoading, router]);

  const loadEvents = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    try {
      const res = await orgAPI.listEvents();
      const fetched = res.data;
      setEvents(fetched);
      setLoading(false);

      if (fetched.some((ev) => ev.status !== "draft")) {
        const map = await fetchEventsTelemetryMap(fetched);
        setTelemetryMap(map);
      } else {
        setTelemetryMap({});
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, "Failed to load events"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (authLoading || user?.role !== "organizer") return;
    let cancelled = false;
    const init = async () => {
      await Promise.resolve();
      if (!cancelled) {
        await loadEvents(false);
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, loadEvents]);

  const handleStatusAction = async (event: FlashEvent) => {
    setBusyActionId(event.id);
    try {
      const msg = await runEventStatusAction(event);
      playConfirm();
      toast.success(msg);
      await loadEvents(false);
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Failed to update event"));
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

  const normalizedQuery = search.trim().toLowerCase();
  const filtered = events.filter((e) => {
    const matchesStatus = filter === "all" || e.status === filter;
    if (!matchesStatus) return false;
    if (!normalizedQuery) return true;
    return (
      e.name.toLowerCase().includes(normalizedQuery) ||
      e.slug.toLowerCase().includes(normalizedQuery) ||
      (e.venue || "").toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex">
      <OrgSidebar />

      <main className="flex-1 min-w-0 pt-16 md:pt-8 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-14 pb-safe">
        <div className="max-w-[1220px] mx-auto pt-4 md:pt-0 space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-[#F5F5F4] inline-flex items-center gap-2.5">
                My Events
                {!loading && (
                  <span className="text-xs font-mono-tabular px-2 py-0.5 rounded bg-[#111114] border border-white/10 text-[#A1A1AA]">
                    <RollingNumber value={events.length} />
                  </span>
                )}
              </h1>
              <p className="text-sm text-[#A1A1AA] mt-1">
                Manage drop lifecycle, inspect confirmed sales, and launch live War Rooms.
              </p>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <TactileButton
                variant="secondary"
                size="md"
                loading={refreshing}
                onClick={() => void loadEvents(true)}
                aria-label="Refresh events"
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

          {/* Filters + Search */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-white/10 pb-3">
            <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
              {FILTER_TABS.map((tab) => {
                const active = filter === tab.key;
                const count =
                  tab.key === "all"
                    ? events.length
                    : events.filter((e) => e.status === tab.key).length;

                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => {
                      playTap();
                      setFilter(tab.key);
                    }}
                    className={cn(
                      "relative inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-lg text-xs sm:text-[13px] font-medium whitespace-nowrap bg-transparent border-none cursor-pointer transition-colors",
                      active ? "text-[#F5F5F4]" : "text-[#71717A] hover:text-[#A1A1AA]"
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId="org-events-filter-pill"
                        transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                        className="absolute inset-0 rounded-lg bg-[#111114] border border-white/15"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                    <span
                      className={cn(
                        "relative z-10 text-[10px] font-mono-tabular px-1.5 py-0.5 rounded",
                        active ? "text-[#D9FF00]" : "text-[#52525B]"
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-72 shrink-0">
              <Search
                size={15}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#71717A] pointer-events-none"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, slug, venue..."
                aria-label="Search organizer events"
                className="input-base min-h-[44px] pl-10 text-sm"
              />
            </div>
          </div>

          {/* Events list */}
          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-24 rounded-lg bg-[#111114] border border-white/10 animate-pulse"
                />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="border border-white/10 rounded-lg bg-[#111114] px-6 py-16 text-center space-y-3">
              <div className="w-11 h-11 mx-auto rounded-lg bg-[#09090B] border border-white/10 flex items-center justify-center text-[#71717A]">
                <Zap size={20} />
              </div>
              <div className="text-sm font-medium text-[#F5F5F4]">
                {search
                  ? `No events matching "${search}"`
                  : `No ${filter !== "all" ? filter.replace("_", " ") : ""} events yet`}
              </div>
              <p className="text-xs text-[#71717A]">
                {events.length === 0
                  ? "Create your first event to start selling tickets."
                  : "Try switching filter tabs or clearing your search query."}
              </p>
            </div>
          ) : (
            <div className="border border-white/10 rounded-lg bg-[#111114] overflow-hidden">
              {/* Desktop column header */}
              <div className="hidden md:grid md:grid-cols-[minmax(0,1.65fr)_minmax(200px,1.05fr)_140px_auto] gap-5 px-6 py-2.5 border-b border-white/10 bg-[#09090B] text-[10px] font-semibold uppercase tracking-[0.08em] text-[#71717A] font-mono-tabular">
                <span>Event</span>
                <span>Inventory &amp; Holds</span>
                <span className="text-right">Confirmed Rev / Queue</span>
                <span className="text-right">Controls</span>
              </div>

              <div>
                {filtered.map((event) => (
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
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
