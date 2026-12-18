"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  ArrowUpDown,
  LayoutDashboard,
  Search,
  SlidersHorizontal,
  Ticket,
  User,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import Navbar from "@/components/shared/Navbar";
import {
  BottomSheet,
  FADE_UP,
  RollingNumber,
  STAGGER_CONTAINER,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { eventsAPI, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { DropPosterCard } from "./_components/DropPosterCard";
import { EmptyDropsState } from "./_components/EmptyDropsState";
import {
  getAvail,
  getErrorInfo,
  isEventLive,
  isEventSoldOut,
} from "./_components/drop-utils";

type FilterKey = "all" | "live" | "sold_out" | "free" | "paid";
type SortKey = "soonest" | "scarcity" | "price";

const FILTER_OPTIONS: { key: FilterKey; label: string }[] = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "sold_out", label: "Sold Out" },
  { key: "free", label: "Free" },
  { key: "paid", label: "Paid" },
];

const SORT_OPTIONS: { key: SortKey; label: string }[] = [
  { key: "soonest", label: "Soonest" },
  { key: "scarcity", label: "Scarcity" },
  { key: "price", label: "Price" },
];

export default function EventsPage() {
  const router = useRouter();
  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [events, setEvents] = useState<FlashEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [sortBy, setSortBy] = useState<SortKey>("soonest");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState<"buyer" | "organizer" | null>(
    null
  );

  const loadEvents = useCallback(async () => {
    try {
      const r = await eventsAPI.list();
      setEvents(Array.isArray(r.data) ? r.data : []);
    } catch {
      // Preserve last loaded events if a background poll fails
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const poll = async () => {
      try {
        const r = await eventsAPI.list();
        if (!active) return;
        setEvents(Array.isArray(r.data) ? r.data : []);
      } catch {
        // Preserve last loaded events if a background poll fails
      } finally {
        if (active) setLoading(false);
      }
    };

    void poll();
    const timer = setInterval(() => {
      void poll();
    }, 12000);

    return () => {
      active = false;
      clearInterval(timer);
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

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matching = events.filter((event) => {
      if (q) {
        const hay =
          `${event.name} ${event.venue || ""} ${event.organizer_name || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const soldOut = isEventSoldOut(event);
      if (filter === "live") return isEventLive(event);
      if (filter === "sold_out") return soldOut;
      if (filter === "free") return event.price_paise === 0;
      if (filter === "paid") return event.price_paise > 0;
      return true;
    });

    return [...matching].sort((a, b) => {
      if (sortBy === "price") {
        if (a.price_paise !== b.price_paise) return a.price_paise - b.price_paise;
      } else if (sortBy === "scarcity") {
        const aRatio =
          a.total_inventory > 0 ? getAvail(a) / a.total_inventory : 1;
        const bRatio =
          b.total_inventory > 0 ? getAvail(b) / b.total_inventory : 1;
        const aSold = isEventSoldOut(a);
        const bSold = isEventSoldOut(b);
        if (aSold !== bSold) return aSold ? 1 : -1;
        if (aRatio !== bRatio) return aRatio - bRatio;
      }
      const aTime = a.starts_at
        ? new Date(a.starts_at).getTime()
        : Number.MAX_SAFE_INTEGER;
      const bTime = b.starts_at
        ? new Date(b.starts_at).getTime()
        : Number.MAX_SAFE_INTEGER;
      return aTime - bTime;
    });
  }, [events, search, filter, sortBy]);

  const activeFilterLabel =
    FILTER_OPTIONS.find((f) => f.key === filter)?.label || "All";
  const activeSortLabel =
    SORT_OPTIONS.find((s) => s.key === sortBy)?.label || "Soonest";
  const hasCustomFilter =
    filter !== "all" || sortBy !== "soonest" || search.trim() !== "";

  const resetFilters = () => {
    playTap();
    setFilter("all");
    setSortBy("soonest");
    setSearch("");
  };

  return (
    <div className="min-h-[100dvh] bg-[#050506] text-[#F5F5F4]">
      <Navbar />

      <main className="max-w-[1200px] mx-auto px-4 sm:px-6 pt-6 pb-24 md:pt-10 md:pb-16">
        {/* Header Bar */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-white/10 mb-6">
          <div>
            <div className="inline-flex items-center gap-2 text-[11px] font-mono-tabular uppercase tracking-[0.14em] text-[#A1A1AA] mb-2">
              <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
              LIVE CATALOG ·{" "}
              {loading ? (
                "LOADING"
              ) : (
                <RollingNumber value={filteredAndSorted.length} suffix=" DROPS" />
              )}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-[#F5F5F4]">
              Browse Drops
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!authLoading && user?.role === "buyer" && (
              <Link
                href="/orders"
                onClick={() => playTap()}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#111114] hover:bg-[#18181D] border border-white/10 hover:border-white/20 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
              >
                <Ticket size={14} className="text-[#D9FF00]" />
                My Tickets
              </Link>
            )}
            {!authLoading && user?.role === "organizer" && (
              <Link
                href="/org/dashboard"
                onClick={() => playTap()}
                className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-lg bg-[#111114] hover:bg-[#18181D] border border-white/10 hover:border-white/20 text-xs font-medium text-[#F5F5F4] no-underline transition-colors"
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

        {/* Search + Filter Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-6">
          <div className="flex items-center gap-2.5 w-full md:max-w-[360px]">
            <div className="relative flex-1">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#71717A] pointer-events-none"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search drops, venues..."
                aria-label="Search events or venues"
                className="input-base min-h-[44px] pl-10 pr-11 bg-[#111114] border-white/10"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    playTap();
                    setSearch("");
                  }}
                  aria-label="Clear search"
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-[#71717A] hover:text-[#F5F5F4] bg-transparent border-none cursor-pointer"
                >
                  <X size={15} />
                </button>
              )}
            </div>

            {/* Mobile (< md) Filter/Sort BottomSheet Trigger */}
            <TactileButton
              variant="secondary"
              size="md"
              onClick={() => setSheetOpen(true)}
              className="md:hidden shrink-0 bg-[#111114] border-white/10 px-3.5 rounded-lg"
              aria-label="Open filters and sort"
            >
              <SlidersHorizontal size={16} className="text-[#D9FF00]" />
              <span>Filter</span>
              {(filter !== "all" || sortBy !== "soonest") && (
                <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
              )}
            </TactileButton>
          </div>

          {/* Desktop (>= md) Inline Segmented Pills */}
          <div className="hidden md:flex items-center gap-3 flex-wrap">
            <div
              role="group"
              aria-label="Filter drops"
              className="inline-flex items-center p-1 rounded-xl bg-[#111114] border border-white/10"
            >
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      playTap();
                      setFilter(opt.key);
                    }}
                    className={cn(
                      "min-h-[36px] px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer border-none",
                      active
                        ? "bg-[#D9FF00] text-[#09090B] font-semibold"
                        : "bg-transparent text-[#A1A1AA] hover:text-[#F5F5F4]"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Sort drops"
              className="inline-flex items-center p-1 rounded-xl bg-[#111114] border border-white/10"
            >
              <span className="px-2.5 text-[11px] font-mono uppercase tracking-wider text-[#71717A] inline-flex items-center gap-1">
                <ArrowUpDown size={11} />
                Sort
              </span>
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      playTap();
                      setSortBy(opt.key);
                    }}
                    className={cn(
                      "min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer border",
                      active
                        ? "bg-white/10 border-white/20 text-[#F5F5F4]"
                        : "bg-transparent border-transparent text-[#A1A1AA] hover:text-[#F5F5F4]"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Active filter summary on mobile */}
        <div className="flex md:hidden items-center justify-between text-xs text-[#71717A] font-mono-tabular mb-4">
          <span>
            {activeFilterLabel} · Sort: {activeSortLabel}
          </span>
          {hasCustomFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-[#D9FF00] bg-transparent border-none cursor-pointer min-h-[44px] px-2"
            >
              Reset
            </button>
          )}
        </div>

        {/* Poster Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div
                key={i}
                className="aspect-[4/5] rounded-xl bg-[#111114] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : events.length === 0 ? (
          <EmptyDropsState onLoaded={loadEvents} />
        ) : filteredAndSorted.length === 0 ? (
          <div className="p-12 rounded-xl bg-[#09090B] border border-white/10 text-center">
            <Zap size={24} className="mx-auto mb-3 text-[#71717A]" />
            <p className="text-sm text-[#A1A1AA] mb-4">
              No drops match your active filters.
            </p>
            <TactileButton variant="secondary" size="sm" onClick={resetFilters}>
              Reset filters
            </TactileButton>
          </div>
        ) : (
          <motion.div
            variants={STAGGER_CONTAINER}
            initial={reducedMotion ? false : "hidden"}
            animate="visible"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {filteredAndSorted.map((event) => (
              <motion.div key={event.id} variants={FADE_UP} className="h-full">
                <DropPosterCard
                  event={event}
                  headingAs="h2"
                  onNavigate={() => playTap()}
                />
              </motion.div>
            ))}
          </motion.div>
        )}
      </main>

      {/* Mobile Filter & Sort BottomSheet */}
      <BottomSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title="Filter & Sort Drops"
        description="Filter by availability, pricing, or urgency"
      >
        <div className="space-y-6">
          <div>
            <div className="label mb-3">Drop Status &amp; Pricing</div>
            <div className="grid grid-cols-2 gap-2.5">
              {FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      playTap();
                      setFilter(opt.key);
                    }}
                    className={cn(
                      "min-h-[44px] px-4 rounded-xl text-sm font-medium text-left transition-colors cursor-pointer border",
                      active
                        ? "bg-[#D9FF00] border-[#D9FF00] text-[#09090B] font-semibold"
                        : "bg-[#18181D] border-white/10 text-[#A1A1AA] hover:text-[#F5F5F4]"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="label mb-3">Sort Order</div>
            <div className="grid grid-cols-3 gap-2.5">
              {SORT_OPTIONS.map((opt) => {
                const active = sortBy === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      playTap();
                      setSortBy(opt.key);
                    }}
                    className={cn(
                      "min-h-[44px] px-3 rounded-xl text-sm font-medium text-center transition-colors cursor-pointer border",
                      active
                        ? "bg-white/12 border-white/25 text-[#F5F5F4]"
                        : "bg-[#18181D] border-white/10 text-[#A1A1AA] hover:text-[#F5F5F4]"
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <TactileButton
              variant="secondary"
              size="md"
              className="flex-1"
              onClick={resetFilters}
            >
              Reset
            </TactileButton>
            <TactileButton
              variant="acid"
              size="md"
              className="flex-1"
              onClick={() => setSheetOpen(false)}
            >
              Show {filteredAndSorted.length} drops
            </TactileButton>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
