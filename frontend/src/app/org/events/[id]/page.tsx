"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import OrgSidebar from "@/components/shared/OrgSidebar";
import { orgAPI, type EventTelemetry, type FlashEvent } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { formatRelative } from "@/lib/utils";
import { buildDropUrl, getApiErrorMessage, getApiErrorStatus } from "../../_lib/org-utils";
import { type TelemetryPoint } from "../../_components/WarRoomChart";
import { TelemetryBoard } from "./_components/TelemetryBoard";
import { StampedeSheet } from "./_components/StampedeSheet";
import { WarRoomHeader, type ActiveSimulationState } from "./_components/WarRoomHeader";
import { WarRoomPanels } from "./_components/WarRoomPanels";

const POLL_INTERVAL_MS = 2000;

function formatClockTime(iso?: string | null): string {
  if (!iso) return "--:--:--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  return d.toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export default function OrgEventWarRoomPage() {
  const { id } = useParams<{ id: string }>();
  const { user, authLoading } = useAuth();
  const { playTap, playTick, playAdmit, playConfirm, playError } = useFeedback();
  const router = useRouter();

  const [event, setEvent] = useState<FlashEvent | null>(null);
  const [telemetry, setTelemetry] = useState<EventTelemetry | null>(null);
  const [history, setHistory] = useState<TelemetryPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [exportLoading, setExportLoading] = useState(false);
  const [isPolling, setIsPolling] = useState(true);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);

  const [simSheetOpen, setSimSheetOpen] = useState(false);
  const [virtualUsers, setVirtualUsers] = useState(60);
  const [abandonPercent, setAbandonPercent] = useState(30);
  const [simSubmitting, setSimSubmitting] = useState(false);
  const [activeSimulation, setActiveSimulation] = useState<ActiveSimulationState | null>(null);

  const prevTelemetryRef = useRef<EventTelemetry | null>(null);
  const pollTickCountRef = useRef(0);
  const isPollingRef = useRef(isPolling);

  useEffect(() => {
    isPollingRef.current = isPolling;
  }, [isPolling]);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "organizer")) {
      router.push("/org/auth/login");
    }
  }, [user, authLoading, router]);

  const fetchEventDetails = useCallback(async () => {
    const res = await orgAPI.getEvent(id);
    setEvent(res.data);
    return res.data;
  }, [id]);

  const fetchTelemetrySnapshot = useCallback(async () => {
    try {
      const res = await orgAPI.getTelemetry(id);
      const next = res.data;
      const prev = prevTelemetryRef.current;

      if (
        prev &&
        isPollingRef.current &&
        (next.confirmed_count > prev.confirmed_count ||
          next.expired_reclaimed_count > prev.expired_reclaimed_count)
      ) {
        playTick();
      }

      prevTelemetryRef.current = next;
      setTelemetry(next);
      setTelemetryError(null);

      setHistory((prevHistory) => [
        ...prevHistory.slice(-29),
        {
          timeLabel: formatClockTime(next.timestamp),
          redis_available: next.redis_available,
          postgres_available: next.postgres_available,
          queue_depth: next.queue_depth,
          pending_holds_count: next.pending_holds_count,
          confirmed_count: next.confirmed_count,
        },
      ]);

      pollTickCountRef.current += 1;
      if (next.redis_available === 0 || pollTickCountRef.current % 4 === 0) {
        try {
          await fetchEventDetails();
        } catch {
          // Keep last known event metadata if periodic metadata refresh fails transiently
        }
      }
    } catch (err) {
      setTelemetryError(getApiErrorMessage(err, "Telemetry poll failed"));
    }
  }, [id, fetchEventDetails, playTick]);

  useEffect(() => {
    if (authLoading || user?.role !== "organizer") return;
    let cancelled = false;

    const bootstrap = async () => {
      try {
        await fetchEventDetails();
        if (cancelled) return;
        await fetchTelemetrySnapshot();
      } catch (err) {
        if (!cancelled) {
          toast.error(getApiErrorMessage(err, "Event not found"));
          router.push("/org/events");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [authLoading, user, fetchEventDetails, fetchTelemetrySnapshot, router]);

  useEffect(() => {
    if (authLoading || user?.role !== "organizer" || !isPolling) return;
    const interval = setInterval(() => {
      void fetchTelemetrySnapshot();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [authLoading, user, isPolling, fetchTelemetrySnapshot]);

  const handlePublish = async () => {
    setActionLoading(true);
    try {
      await orgAPI.publishEvent(id);
      playConfirm();
      toast.success("Drop is now LIVE!");
      await Promise.all([fetchEventDetails(), fetchTelemetrySnapshot()]);
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Failed to publish event"));
    } finally {
      setActionLoading(false);
    }
  };

  const handlePauseResume = async () => {
    if (!event) return;
    setActionLoading(true);
    try {
      if (event.status === "paused") {
        await orgAPI.resumeEvent(id);
        playConfirm();
        toast.success("Drop resumed");
      } else {
        await orgAPI.pauseEvent(id);
        playTap();
        toast.success("Drop paused");
      }
      await Promise.all([fetchEventDetails(), fetchTelemetrySnapshot()]);
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Failed to update event status"));
    } finally {
      setActionLoading(false);
    }
  };

  const handleExportCSV = async () => {
    if (!event) return;
    setExportLoading(true);
    try {
      const res = await orgAPI.exportBuyers(id);
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `buyers-${event.slug}.csv`;
      anchor.click();
      window.URL.revokeObjectURL(url);
      playConfirm();
      toast.success("Confirmed buyers CSV exported");
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Export failed"));
    } finally {
      setExportLoading(false);
    }
  };

  const handleCopyDropUrl = async () => {
    if (!event) return;
    try {
      await navigator.clipboard.writeText(buildDropUrl(event.slug));
      toast.success("Drop URL copied to clipboard");
    } catch {
      playError();
      toast.error("Failed to copy drop URL");
    }
  };

  const handleLaunchStampede = async () => {
    setSimSubmitting(true);
    try {
      const res = await orgAPI.simulateStampede(id, {
        virtual_users: virtualUsers,
        abandon_rate: Number((abandonPercent / 100).toFixed(2)),
      });

      playAdmit();
      setSimSheetOpen(false);
      setIsPolling(true);
      setActiveSimulation({
        simulationId: res.data.simulation_id,
        virtualUsers: res.data.virtual_users,
        abandonRate: abandonPercent,
      });
      toast.success(`Launched stampede of ${res.data.virtual_users} synthetic buyers`);
      void fetchTelemetrySnapshot();
    } catch (err) {
      playError();
      const status = getApiErrorStatus(err);
      if (status === 403) {
        toast.error("Demo stampede simulator is disabled on this server (ENABLE_DEMO_MODE=false).");
      } else if (status === 409) {
        toast.error("Event must be LIVE before launching a stampede. Publish it first.");
      } else {
        toast.error(getApiErrorMessage(err, "Failed to launch stampede simulation"));
      }
    } finally {
      setSimSubmitting(false);
    }
  };

  if (authLoading || loading || !event || !user || user.role !== "organizer") {
    return (
      <div className="min-h-[100dvh] bg-[#09090B] flex">
        <OrgSidebar />
        <main className="flex-1 min-w-0 pt-16 md:pt-8 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-12">
          <div className="max-w-[1260px] mx-auto pt-4 md:pt-0 space-y-4">
            <div className="h-14 w-80 rounded-lg bg-[#111114] border border-white/10 animate-pulse" />
            <div className="h-44 rounded-lg bg-[#111114] border border-white/10 animate-pulse" />
            <div className="h-[340px] rounded-lg bg-[#111114] border border-white/10 animate-pulse" />
          </div>
        </main>
      </div>
    );
  }

  const confirmedCount = telemetry?.confirmed_count ?? event.sold_count ?? 0;
  const redisAvailable = telemetry?.redis_available ?? event.available_count ?? event.total_inventory;
  const postgresAvailable = telemetry?.postgres_available ?? redisAvailable;
  const totalInventory = telemetry?.total_inventory ?? event.total_inventory;
  const pendingHolds = telemetry?.pending_holds_count ?? 0;
  const reclaimedCount = telemetry?.expired_reclaimed_count ?? 0;
  const cancelledCount = telemetry?.cancelled_count ?? 0;
  const queueDepth = telemetry?.queue_depth ?? event.queue_depth ?? 0;
  const activeSlots = telemetry?.active_checkout_slots ?? 0;
  const oversellCount = telemetry?.oversell_count ?? 0;
  const revenuePaise = telemetry?.revenue_paise ?? confirmedCount * event.price_paise;
  const inSync = telemetry?.in_sync ?? true;
  const reaperLastIso = telemetry?.reaper_last_run_iso ?? null;
  const reaperStatusText = reaperLastIso
    ? formatRelative(reaperLastIso) || formatClockTime(reaperLastIso)
    : "Awaiting first run";
  const lastUpdatedText = formatClockTime(telemetry?.timestamp);

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex">
      <OrgSidebar />

      <main className="flex-1 min-w-0 pt-16 md:pt-8 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-16 pb-safe">
        <div className="max-w-[1260px] mx-auto pt-4 md:pt-0 space-y-5">
          <WarRoomHeader
            event={event}
            isPolling={isPolling}
            onTogglePolling={() => setIsPolling((v) => !v)}
            onManualRefresh={() => void fetchTelemetrySnapshot()}
            actionLoading={actionLoading}
            exportLoading={exportLoading}
            confirmedCount={confirmedCount}
            pendingHolds={pendingHolds}
            queueDepth={queueDepth}
            totalInventory={totalInventory}
            activeSimulation={activeSimulation}
            onDismissSimulation={() => setActiveSimulation(null)}
            telemetryError={telemetryError}
            onPublish={() => void handlePublish()}
            onPauseResume={() => void handlePauseResume()}
            onCopyLink={() => void handleCopyDropUrl()}
            onExportCsv={() => void handleExportCSV()}
            onOpenStampede={() => setSimSheetOpen(true)}
          />

          <TelemetryBoard
            totalInventory={totalInventory}
            redisAvailable={redisAvailable}
            postgresAvailable={postgresAvailable}
            inSync={inSync}
            oversellCount={oversellCount}
            reaperLastIso={reaperLastIso}
            reaperStatusText={reaperStatusText}
            reclaimedCount={reclaimedCount}
            cancelledCount={cancelledCount}
            queueDepth={queueDepth}
            activeSlots={activeSlots}
            pendingHolds={pendingHolds}
            confirmedCount={confirmedCount}
            revenuePaise={revenuePaise}
            pricePaise={event.price_paise}
            lastUpdatedText={lastUpdatedText}
          />

          <WarRoomPanels
            event={event}
            history={history}
            redisAvailable={redisAvailable}
            totalInventory={totalInventory}
            confirmedCount={confirmedCount}
            pendingHolds={pendingHolds}
            reclaimedCount={reclaimedCount}
            onOpenStampede={() => setSimSheetOpen(true)}
          />
        </div>
      </main>

      <StampedeSheet
        open={simSheetOpen}
        onClose={() => setSimSheetOpen(false)}
        eventStatus={event.status}
        virtualUsers={virtualUsers}
        onVirtualUsersChange={setVirtualUsers}
        abandonPercent={abandonPercent}
        onAbandonPercentChange={setAbandonPercent}
        submitting={simSubmitting}
        onLaunch={() => void handleLaunchStampede()}
      />
    </div>
  );
}
