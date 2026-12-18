"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { toast } from "sonner";
import { useReducedMotionSafe } from "@/components/motion";
import {
  createQueueWebSocket,
  eventsAPI,
  inventoryAPI,
  queueAPI,
  type FlashEvent,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import {
  DepartureBoard,
  type ConnectionState,
  type QueuePhase,
  type QueueStatusResponse,
  type WSMessage,
} from "./_components/DepartureBoard";
import {
  GateUnlockOverlay,
  QueueDropErrorView,
  QueueOrganizerGuard,
  QueueStatusSpinner,
  buildClosedQueueError,
  buildHoldErrorState,
  getQueueApiError,
  type HoldErrorState,
} from "./_components/GateUnlockOverlay";

export default function QueuePage() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const { user, token, authLoading, demoLogin } = useAuth();
  const { playTap, playTick, playAdmit, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [event, setEvent] = useState<FlashEvent | null>(null);
  const [eventLoading, setEventLoading] = useState(true);
  const [eventError, setEventError] = useState<string | null>(null);
  const [position, setPosition] = useState<number | null>(null);
  const [queueDepth, setQueueDepth] = useState<number | null>(null);
  const [waitMinutes, setWaitMinutes] = useState<number | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>("connecting");
  const [phase, setPhase] = useState<QueuePhase>("waiting");
  const [holdError, setHoldError] = useState<HoldErrorState | null>(null);
  const [switchingBuyer, setSwitchingBuyer] = useState(false);
  const [retryingHold, setRetryingHold] = useState(false);

  const admittedRef = useRef(false);
  const unmountedRef = useRef(false);
  const terminalRef = useRef(false);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const redirectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevPositionRef = useRef<number | null>(null);
  const lastAdmissionTokenRef = useRef<string | null>(null);
  const autoJoinTriedRef = useRef(false);

  const cleanupConnection = useCallback(() => {
    if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
    if (pollIntervalRef.current) clearInterval(pollIntervalRef.current);
    reconnectTimeoutRef.current = null;
    pollIntervalRef.current = null;
    const sock = wsRef.current;
    wsRef.current = null;
    if (sock) {
      sock.onopen = sock.onmessage = sock.onerror = sock.onclose = null;
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) sock.close();
    }
  }, []);

  useEffect(() => {
    let active = true;
    eventsAPI
      .getBySlug(slug)
      .then((res) => {
        if (!active) return;
        setEvent(res.data);
        setEventError(null);
      })
      .catch(() => {
        if (active) setEventError("This event could not be found or is no longer available.");
      })
      .finally(() => {
        if (active) setEventLoading(false);
      });
    return () => { active = false; };
  }, [slug]);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/auth/register?redirect=${encodeURIComponent(`/e/${slug}/queue`)}`);
    }
  }, [authLoading, router, slug, user]);

  const applyPositionUpdate = useCallback(
    (newPos: number, depth: number | null, estWait?: number) => {
      if (admittedRef.current || unmountedRef.current || terminalRef.current) return;
      if (prevPositionRef.current !== null && newPos < prevPositionRef.current) playTick();
      prevPositionRef.current = newPos;
      setPosition(newPos);
      if (typeof depth === "number") setQueueDepth(depth);
      setWaitMinutes(
        typeof estWait === "number" ? estWait : Math.max(1, Math.round(((newPos / 200) * 5) / 60))
      );
    },
    [playTick]
  );

  const executeInventoryHold = useCallback(
    async (eventObj: FlashEvent, admissionToken: string) => {
      const startedAt = Date.now();
      try {
        const holdRes = await inventoryAPI.hold(eventObj.id, admissionToken);
        if (unmountedRef.current) return;
        const orderId = holdRes.data?.order_id as string | undefined;
        if (!orderId) throw new Error("Inventory gate did not return an order ID.");

        const revealDelay = Math.max(0, (reducedMotion ? 250 : 950) - (Date.now() - startedAt));
        redirectTimeoutRef.current = setTimeout(() => {
          if (!unmountedRef.current) {
            router.push(`/e/${slug}/checkout?orderId=${encodeURIComponent(orderId)}`);
          }
        }, revealDelay);
      } catch (err: unknown) {
        if (unmountedRef.current) return;
        playError();
        const { status, detail } = getQueueApiError(err);
        setHoldError(buildHoldErrorState(status, detail));
        setPhase("hold_error");
      }
    },
    [playError, reducedMotion, router, slug]
  );

  const handleAdmitted = useCallback(
    async (admissionToken: string, activeEvent: FlashEvent) => {
      if (!admissionToken || admittedRef.current || unmountedRef.current) return;
      admittedRef.current = true;
      terminalRef.current = true;
      lastAdmissionTokenRef.current = admissionToken;
      cleanupConnection();

      try {
        localStorage.setItem("fg_admission_token", admissionToken);
      } catch {
        // Ignore storage write errors
      }

      playAdmit();
      setPhase("admitted");
      await executeInventoryHold(activeEvent, admissionToken);
    },
    [cleanupConnection, executeInventoryHold, playAdmit]
  );

  useEffect(() => {
    if (authLoading || !user || user.role !== "buyer" || !token || !event) return;

    unmountedRef.current = false;
    if (!admittedRef.current) terminalRef.current = false;
    const activeEvent = event;
    const activeToken = token;

    const handleNotInQueueExit = (message: string) => {
      if (admittedRef.current || unmountedRef.current || terminalRef.current) return;
      terminalRef.current = true;
      cleanupConnection();
      playError();
      toast.error(message);
      router.replace(`/e/${slug}`);
    };

    const applySnapshot = (data: QueueStatusResponse): boolean | null => {
      if (data.status === "admitted" && data.admission_token) {
        void handleAdmitted(data.admission_token, activeEvent);
        return false;
      }
      if (data.status === "queued" && typeof data.position === "number") {
        applyPositionUpdate(
          data.position,
          typeof data.queue_depth === "number" ? data.queue_depth : null,
          data.estimated_wait_minutes
        );
        return true;
      }
      return null;
    };

    const connectWS = () => {
      if (admittedRef.current || unmountedRef.current || terminalRef.current) return;
      setConnectionState("connecting");
      const ws = createQueueWebSocket(activeEvent.id, activeToken);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!unmountedRef.current && !admittedRef.current && !terminalRef.current) {
          setConnectionState("connected");
        }
      };

      ws.onmessage = (msgEvent) => {
        if (admittedRef.current || unmountedRef.current || terminalRef.current) return;
        let data: WSMessage;
        try {
          data = JSON.parse(msgEvent.data) as WSMessage;
        } catch {
          return;
        }
        if (data.type === "position") {
          applyPositionUpdate(data.position, data.queue_depth, data.estimated_wait_minutes);
        } else if (data.type === "admitted") {
          const admToken = data.admission_token || data.token;
          if (admToken) void handleAdmitted(admToken, activeEvent);
        } else if (data.type === "not_in_queue") {
          handleNotInQueueExit("You're not in this queue");
        }
      };

      ws.onerror = () => {
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) ws.close();
      };

      ws.onclose = () => {
        if (wsRef.current === ws) wsRef.current = null;
        if (admittedRef.current || unmountedRef.current || terminalRef.current) return;
        setConnectionState("reconnecting");
        if (reconnectTimeoutRef.current) clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = setTimeout(connectWS, 2000);
      };
    };

    const checkHttpStatus = async (allowAutoJoin: boolean): Promise<boolean> => {
      if (admittedRef.current || unmountedRef.current || terminalRef.current) return false;
      try {
        const res = await queueAPI.status(activeEvent.id);
        const data = res.data as QueueStatusResponse;
        if (admittedRef.current || unmountedRef.current || terminalRef.current) return false;

        const handled = applySnapshot(data);
        if (handled !== null) return handled;

        if (data.status === "not_queued" && allowAutoJoin && !autoJoinTriedRef.current) {
          autoJoinTriedRef.current = true;
          if (activeEvent.status !== "live") {
            terminalRef.current = true;
            playError();
            setHoldError(buildClosedQueueError(activeEvent.status));
            setPhase("hold_error");
            return false;
          }
          try {
            const joinRes = await queueAPI.join(activeEvent.id);
            const joinHandled = applySnapshot(joinRes.data as QueueStatusResponse);
            if (joinHandled !== null) return joinHandled;
          } catch (joinErr: unknown) {
            handleNotInQueueExit(getQueueApiError(joinErr).detail || "Could not enter waiting room");
            return false;
          }
        } else if (data.status === "not_queued" && prevPositionRef.current !== null) {
          handleNotInQueueExit("Your queue slot expired or was removed");
          return false;
        }
      } catch {
        // Transient HTTP poll errors should not break active WebSocket monitoring
      }
      return true;
    };

    const bootstrap = async () => {
      const shouldConnect = await checkHttpStatus(true);
      if (!shouldConnect || admittedRef.current || unmountedRef.current || terminalRef.current) return;
      connectWS();
      pollIntervalRef.current = setInterval(() => void checkHttpStatus(false), 4500);
    };

    void bootstrap();

    return () => {
      unmountedRef.current = true;
      cleanupConnection();
      if (redirectTimeoutRef.current) clearTimeout(redirectTimeoutRef.current);
      redirectTimeoutRef.current = null;
    };
  }, [applyPositionUpdate, authLoading, cleanupConnection, event, handleAdmitted, playError, router, slug, token, user]);

  useEffect(() => {
    if (phase === "admitted") document.title = "GATE 01 UNLOCKED — FlashGate";
    else if (position !== null) document.title = `#${position} in queue — FlashGate`;
    else document.title = "Waiting Room — FlashGate";
    return () => { document.title = "FlashGate"; };
  }, [phase, position]);

  const handleSwitchToDemoBuyer = async () => {
    playTap();
    setSwitchingBuyer(true);
    try {
      await demoLogin("buyer");
      toast.success("Switched to Demo Buyer — entering waiting room");
    } catch (err: unknown) {
      playError();
      toast.error(getQueueApiError(err).detail || "Demo buyer mode is unavailable in this environment");
    } finally {
      setSwitchingBuyer(false);
    }
  };

  const handleRetryHold = async () => {
    if (!event || !lastAdmissionTokenRef.current) return;
    playTap();
    setRetryingHold(true);
    setHoldError(null);
    setPhase("admitted");
    await executeInventoryHold(event, lastAdmissionTokenRef.current);
    setRetryingHold(false);
  };

  if (authLoading || eventLoading) return <QueueStatusSpinner label="VERIFYING GATE SESSION" />;
  if (!user) return <QueueStatusSpinner label="REDIRECTING TO ACCOUNT GATE" />;
  if (eventError || !event) return <QueueDropErrorView message={eventError} />;

  if (user.role === "organizer") {
    return (
      <QueueOrganizerGuard
        email={user.email}
        eventName={event.name}
        slug={slug}
        switchingBuyer={switchingBuyer}
        onSwitchBuyer={handleSwitchToDemoBuyer}
      />
    );
  }

  if (phase === "admitted") return <GateUnlockOverlay mode="admitted" event={event} slug={slug} />;
  if (phase === "hold_error" && holdError) {
    return (
      <GateUnlockOverlay
        mode="error"
        event={event}
        slug={slug}
        holdError={holdError}
        retryingHold={retryingHold}
        onRetryHold={handleRetryHold}
      />
    );
  }

  return (
    <DepartureBoard
      event={event}
      slug={slug}
      position={position}
      queueDepth={queueDepth}
      waitMinutes={waitMinutes}
      connectionState={connectionState}
    />
  );
}
