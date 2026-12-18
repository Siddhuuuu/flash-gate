"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
} from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import axios from "axios";
import { loadStripe, type Stripe, type StripeElementsOptions } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";
import { motion } from "framer-motion";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CreditCard,
  Lock,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Ticket,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  BottomSheet,
  RollingNumber,
  SPRING_SMOOTH,
  TactileButton,
  useReducedMotionSafe,
} from "@/components/motion";
import { EventPoster } from "@/components/ui/EventPoster";
import {
  eventsAPI,
  inventoryAPI,
  ordersAPI,
  queueAPI,
  type FlashEvent,
  type Order,
  type PaymentIntentResponse,
} from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import {
  cn,
  formatDateShort,
  formatPrice,
  generateIdempotencyKey,
} from "@/lib/utils";

const HOLD_TOTAL_SECONDS = 600;
const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

function getStripePromise(publishableKey: string): Promise<Stripe | null> {
  const existing = stripePromiseCache.get(publishableKey);
  if (existing) return existing;
  const created = loadStripe(publishableKey);
  stripePromiseCache.set(publishableKey, created);
  return created;
}

function getApiError(err: unknown): { status?: number; detail?: string } {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as { detail?: string } | undefined;
    return { status: err.response?.status, detail: data?.detail };
  }
  if (err instanceof Error) return { detail: err.message };
  return {};
}

function computeCountdown(expiresAt: string | null, nowMs: number) {
  if (!expiresAt) {
    return {
      text: "10:00",
      totalSeconds: HOLD_TOTAL_SECONDS,
      tone: "calm" as const,
      progressPct: 100,
    };
  }
  const diffSec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const text = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  const tone: "calm" | "amber" | "crimson" =
    diffSec < 60 ? "crimson" : diffSec < 120 ? "amber" : "calm";
  const progressPct = Math.min(100, Math.max(0, Math.round((diffSec / HOLD_TOTAL_SECONDS) * 100)));
  return { text, totalSeconds: diffSec, tone, progressPct };
}

function SoundToggleButton() {
  const { soundEnabled, toggleSound } = useFeedback();

  return (
    <button
      type="button"
      onClick={toggleSound}
      aria-label={soundEnabled ? "Mute tactile audio" : "Enable tactile audio"}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] px-2.5 sm:px-3 border border-white/10 font-mono-tabular text-[11px] uppercase tracking-[0.12em] transition-colors cursor-pointer",
        soundEnabled
          ? "bg-[#111114] text-[#F5F5F4] hover:border-white/25"
          : "bg-[#09090B] text-[#71717A] hover:border-white/20 hover:text-[#A1A1AA]"
      )}
    >
      {soundEnabled ? (
        <Volume2 size={15} className="text-[#10B981] shrink-0" />
      ) : (
        <VolumeX size={15} className="text-[#71717A] shrink-0" />
      )}
      <span className="hidden sm:inline">{soundEnabled ? "SFX ON" : "MUTED"}</span>
    </button>
  );
}

interface StripeElementsPanelProps {
  orderId: string;
  confirmRef: MutableRefObject<(() => Promise<string>) | null>;
  onReadyChange: (ready: boolean) => void;
}

function StripeElementsPanel({
  orderId,
  confirmRef,
  onReadyChange,
}: StripeElementsPanelProps) {
  const stripe = useStripe();
  const elements = useElements();
  const [elementError, setElementError] = useState<string | null>(null);

  useEffect(() => {
    confirmRef.current = async () => {
      if (!stripe || !elements) {
        throw new Error("Secure card form is still initializing.");
      }
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url: `${window.location.origin}/orders/${orderId}/confirmed`,
        },
      });
      if (error) {
        throw new Error(error.message || "Payment authorization failed.");
      }
      if (!paymentIntent || paymentIntent.status !== "succeeded") {
        throw new Error(
          `Payment returned status "${paymentIntent?.status || "incomplete"}". Please try again.`
        );
      }
      return paymentIntent.id;
    };

    return () => {
      confirmRef.current = null;
    };
  }, [confirmRef, elements, orderId, stripe]);

  return (
    <div className="space-y-3">
      {elementError && (
        <div className="border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#EF4444]">
          {elementError}
        </div>
      )}
      <div className="border border-white/10 bg-[#09090B] p-3.5 sm:p-4">
        <PaymentElement
          options={{ layout: "tabs" }}
          onReady={() => {
            setElementError(null);
            onReadyChange(true);
          }}
          onLoadError={() => {
            onReadyChange(false);
            setElementError(
              "Could not load Stripe Payment Element. Refresh or check your connection."
            );
          }}
        />
      </div>
      <div className="flex items-center gap-2 font-mono-tabular text-[11px] text-[#71717A]">
        <Lock size={12} className="text-[#10B981] shrink-0" />
        <span>Encrypted directly via Stripe Elements. Card details never touch FlashGate servers.</span>
      </div>
    </div>
  );
}

function CheckoutLoadingScreen({ label = "LOCKING CHECKOUT SESSION" }: { label?: string }) {
  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex flex-col items-center justify-center p-6">
      <div className="w-10 h-10 border-2 border-white/10 border-t-[#10B981] rounded-full animate-spin" />
      <p className="mt-4 font-mono-tabular text-xs uppercase tracking-[0.16em] text-[#71717A]">
        {label}
      </p>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<CheckoutLoadingScreen />}>
      <CheckoutContent />
    </Suspense>
  );
}

function CheckoutContent() {
  const { slug } = useParams<{ slug: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryOrderId = searchParams.get("orderId");

  const { user, authLoading, demoLogin } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [event, setEvent] = useState<FlashEvent | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderRef, setOrderRef] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [noHoldMessage, setNoHoldMessage] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  const [piData, setPiData] = useState<PaymentIntentResponse | null>(null);
  const [piLoading, setPiLoading] = useState(false);
  const [piError, setPiError] = useState<string | null>(null);
  const [stripeReady, setStripeReady] = useState(false);

  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [rejoining, setRejoining] = useState(false);
  const [switchingBuyer, setSwitchingBuyer] = useState(false);

  const [expiredSheetOpen, setExpiredSheetOpen] = useState(false);
  const [cancelSheetOpen, setCancelSheetOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const idempotencyKeyRef = useRef(generateIdempotencyKey());
  const nameDirtyRef = useRef(false);
  const emailDirtyRef = useRef(false);
  const baselineDetailsRef = useRef<{ name: string; email: string }>({ name: "", email: "" });
  const expiredTriggeredRef = useRef(false);
  const confirmStripeRef = useRef<(() => Promise<string>) | null>(null);

  const triggerHoldExpired = useCallback(() => {
    if (expiredTriggeredRef.current) return;
    expiredTriggeredRef.current = true;
    playError();
    setExpiredSheetOpen(true);
  }, [playError]);

  const applyInitialAttendeeDetails = useCallback(
    (candidateName?: string | null, candidateEmail?: string | null) => {
      const cleanName = (candidateName || "").trim();
      const rawEmail = (candidateEmail || "").trim();
      const cleanEmail = rawEmail && !rawEmail.endsWith("@flashgate.internal") ? rawEmail : "";

      if (cleanName && !nameDirtyRef.current) {
        setName(cleanName);
        baselineDetailsRef.current.name = cleanName;
      }
      if (cleanEmail && !emailDirtyRef.current) {
        setEmail(cleanEmail);
        baselineDetailsRef.current.email = cleanEmail;
      }
    },
    []
  );

  useEffect(() => {
    if (authLoading || user) return;
    const target = queryOrderId
      ? `/e/${slug}/checkout?orderId=${encodeURIComponent(queryOrderId)}`
      : `/e/${slug}/checkout`;
    router.replace(`/auth/login?redirect=${encodeURIComponent(target)}`);
  }, [authLoading, queryOrderId, router, slug, user]);

  useEffect(() => {
    if (authLoading || !user) return;
    const t = setTimeout(() => applyInitialAttendeeDetails(user.name, user.email), 0);
    return () => clearTimeout(t);
  }, [applyInitialAttendeeDetails, authLoading, user]);

  useEffect(() => {
    if (authLoading || !user) return;
    let active = true;

    const bootstrap = async () => {
      try {
        const eventRes = await eventsAPI.getBySlug(slug);
        if (!active) return;
        const loadedEvent = eventRes.data;
        setEvent(loadedEvent);

        if (user.role !== "buyer") {
          setLoading(false);
          return;
        }

        const hydrateOrder = (ord: Order): "ready" | "expired" | "confirmed" | "inactive" => {
          if (ord.status === "CONFIRMED") {
            router.replace(`/orders/${ord.id}/confirmed`);
            return "confirmed";
          }
          if (ord.status === "EXPIRED") return "expired";
          if (ord.status !== "PENDING") return "inactive";
          if (ord.expires_at && new Date(ord.expires_at).getTime() <= Date.now()) return "expired";
          setOrderId(ord.id);
          setOrderRef(ord.order_ref);
          setExpiresAt(ord.expires_at ?? null);
          if (ord.idempotency_key) idempotencyKeyRef.current = ord.idempotency_key;
          applyInitialAttendeeDetails(ord.user_name || user.name, ord.user_email || user.email);
          return "ready";
        };

        // 1. Resume directly via ?orderId= when provided
        if (queryOrderId) {
          try {
            const ordRes = await ordersAPI.get(queryOrderId);
            if (!active) return;
            if (ordRes.data.event_id === loadedEvent.id) {
              const state = hydrateOrder(ordRes.data);
              if (state === "confirmed" || state === "ready") {
                setLoading(false);
                return;
              }
              if (state === "expired") {
                setOrderId(ordRes.data.id);
                setOrderRef(ordRes.data.order_ref);
                setExpiresAt(ordRes.data.expires_at ?? null);
                setLoading(false);
                triggerHoldExpired();
                return;
              }
            }
          } catch {
            // Fall through to ordersAPI.create / inventoryAPI.hold fallback
          }
        }

        // 2. Attach to an existing PENDING hold via POST /orders
        try {
          const createRes = await ordersAPI.create({
            event_id: loadedEvent.id,
            name: user.name?.trim() || "Guest",
            email: user.email,
          });
          if (!active) return;
          const created = createRes.data as {
            order_id: string;
            order_ref?: string;
            expires_at?: string;
            idempotency_key?: string;
          };
          if (created.expires_at && new Date(created.expires_at).getTime() <= Date.now()) {
            setOrderId(created.order_id);
            setOrderRef(created.order_ref || null);
            setExpiresAt(created.expires_at);
            setLoading(false);
            triggerHoldExpired();
            return;
          }
          setOrderId(created.order_id);
          setOrderRef(created.order_ref || `FG-${created.order_id.slice(0, 8).toUpperCase()}`);
          setExpiresAt(created.expires_at ?? null);
          if (created.idempotency_key) idempotencyKeyRef.current = created.idempotency_key;
          applyInitialAttendeeDetails(user.name, user.email);
          setLoading(false);
          return;
        } catch (createErr: unknown) {
          if (!active) return;
          if (getApiError(createErr).status === 410) {
            setLoading(false);
            triggerHoldExpired();
            return;
          }
        }

        // 3. Fallback: attempt atomic hold if an admission token exists in storage
        let admissionToken: string | null = null;
        try {
          admissionToken = localStorage.getItem("fg_admission_token");
        } catch {
          admissionToken = null;
        }

        if (admissionToken) {
          try {
            const holdRes = await inventoryAPI.hold(loadedEvent.id, admissionToken);
            if (!active) return;
            const held = holdRes.data as {
              order_id: string;
              expires_at?: string;
              idempotency_key?: string;
            };
            setOrderId(held.order_id);
            setOrderRef(`FG-${held.order_id.slice(0, 8).toUpperCase()}`);
            setExpiresAt(held.expires_at ?? null);
            if (held.idempotency_key) idempotencyKeyRef.current = held.idempotency_key;
            applyInitialAttendeeDetails(user.name, user.email);
            setLoading(false);
            return;
          } catch (holdErr: unknown) {
            if (!active) return;
            const { status, detail } = getApiError(holdErr);
            playError();
            if (status === 410) {
              setLoading(false);
              triggerHoldExpired();
              return;
            }
            setNoHoldMessage(
              detail || "Your admission hold could not be locked. Please rejoin the queue."
            );
            setLoading(false);
            return;
          }
        }

        playError();
        setNoHoldMessage(
          "No active hold found for this drop. Enter the waiting room to claim a 10:00 reservation."
        );
      } catch {
        if (!active) return;
        toast.error("Event not found");
        router.replace("/events");
      } finally {
        if (active) setLoading(false);
      }
    };

    void bootstrap();
    return () => { active = false; };
  }, [
    applyInitialAttendeeDetails,
    authLoading,
    playError,
    queryOrderId,
    router,
    slug,
    triggerHoldExpired,
    user,
  ]);

  const loadPaymentIntent = useCallback(async () => {
    if (!orderId || !event || event.price_paise <= 0 || !user || user.role !== "buyer") return;
    setPiLoading(true);
    setPiError(null);
    try {
      const res = await ordersAPI.createPaymentIntent(orderId);
      setPiData(res.data);
    } catch (err: unknown) {
      const { status, detail } = getApiError(err);
      if (status === 410) {
        triggerHoldExpired();
        return;
      }
      if (status === 409) {
        try {
          const checkOrd = await ordersAPI.get(orderId);
          if (checkOrd.data.status === "CONFIRMED") {
            router.replace(`/orders/${orderId}/confirmed`);
            return;
          }
        } catch {
          // Ignore follow-up check error
        }
      }
      playError();
      setPiError(detail || "Unable to initialize secure payment session.");
    } finally {
      setPiLoading(false);
    }
  }, [event, orderId, playError, router, triggerHoldExpired, user]);

  useEffect(() => {
    if (!orderId || !event || event.price_paise <= 0 || !user || user.role !== "buyer") return;
    let active = true;
    const initIntent = async () => {
      await Promise.resolve();
      if (active) await loadPaymentIntent();
    };
    void initIntent();
    return () => { active = false; };
  }, [event, loadPaymentIntent, orderId, user]);

  useEffect(() => {
    if (!expiresAt) return;
    const expiryMs = new Date(expiresAt).getTime();
    const interval = setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (current >= expiryMs) triggerHoldExpired();
    }, 1000);

    if (Date.now() >= expiryMs) {
      const t = setTimeout(() => {
        setNowMs(Date.now());
        triggerHoldExpired();
      }, 0);
      return () => {
        clearTimeout(t);
        clearInterval(interval);
      };
    }
    return () => clearInterval(interval);
  }, [expiresAt, triggerHoldExpired]);

  const countdown = useMemo(() => computeCountdown(expiresAt, nowMs), [expiresAt, nowMs]);

  const isFreeEvent = event ? event.price_paise === 0 : false;
  const publishableKey =
    process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || piData?.publishable_key_hint || null;
  const clientSecret = piData?.client_secret ?? null;

  const isStripeElementsActive = Boolean(
    !isFreeEvent && piData?.mode === "stripe" && publishableKey && clientSecret
  );

  const stripePromise = useMemo(
    () => (isStripeElementsActive && publishableKey ? getStripePromise(publishableKey) : null),
    [isStripeElementsActive, publishableKey]
  );

  const elementsOptions = useMemo<StripeElementsOptions | undefined>(() => {
    if (!isStripeElementsActive || !clientSecret) return undefined;
    return {
      clientSecret,
      appearance: {
        theme: "night",
        variables: {
          colorPrimary: "#D9FF00",
          colorBackground: "#111114",
          colorText: "#F5F5F4",
          colorTextSecondary: "#A1A1AA",
          colorDanger: "#EF4444",
          borderRadius: "4px",
          fontFamily: "Inter, system-ui, sans-serif",
          spacingUnit: "4px",
        },
        rules: {
          ".Input": {
            backgroundColor: "#09090B",
            border: "1px solid rgba(255, 255, 255, 0.14)",
            boxShadow: "none",
          },
          ".Input:focus": {
            border: "1px solid #D9FF00",
            boxShadow: "0 0 0 1px rgba(217, 255, 0, 0.35)",
          },
          ".Label": {
            color: "#A1A1AA",
            fontSize: "11px",
            textTransform: "uppercase",
            letterSpacing: "0.08em",
          },
        },
      },
    };
  }, [isStripeElementsActive, clientSecret]);

  const handlePaySubmit = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!orderId || !event || paying || expiredSheetOpen) return;

    playTap();
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName || !trimmedEmail || !trimmedEmail.includes("@")) {
      playError();
      toast.error("Please enter a valid attendee name and email address.");
      return;
    }

    if (isStripeElementsActive && (!stripeReady || !confirmStripeRef.current)) {
      playError();
      toast.error("Card form is still loading. Please wait a moment.");
      return;
    }

    setPaying(true);
    try {
      const detailsEdited =
        trimmedName !== baselineDetailsRef.current.name ||
        trimmedEmail !== baselineDetailsRef.current.email ||
        !baselineDetailsRef.current.name;

      if (detailsEdited) {
        try {
          await ordersAPI.create({
            event_id: event.id,
            name: trimmedName,
            email: trimmedEmail,
          });
          baselineDetailsRef.current = { name: trimmedName, email: trimmedEmail };
          nameDirtyRef.current = false;
          emailDirtyRef.current = false;
        } catch (syncErr: unknown) {
          const { status, detail } = getApiError(syncErr);
          if (status === 409) {
            playError();
            toast.error(detail || "Email is already in use by another account.");
            return;
          }
          if (status === 404 || status === 410) {
            triggerHoldExpired();
            return;
          }
          playError();
          toast.error(detail || "Could not update attendee details.");
          return;
        }
      }

      let paymentIntentId: string | undefined;
      if (isStripeElementsActive && confirmStripeRef.current) {
        paymentIntentId = await confirmStripeRef.current();
      }

      await ordersAPI.pay(orderId, {
        idempotency_key: idempotencyKeyRef.current,
        ...(paymentIntentId ? { payment_intent_id: paymentIntentId } : {}),
      });

      try {
        localStorage.removeItem("fg_admission_token");
      } catch {
        // Ignore storage error
      }
      playConfirm();
      router.push(`/orders/${orderId}/confirmed`);
    } catch (err: unknown) {
      const { status, detail } = getApiError(err);
      if (status === 410) {
        triggerHoldExpired();
      } else if (status === 503) {
        playError();
        toast.error("Payment service busy — your hold is safe, retry in a moment.");
      } else {
        playError();
        toast.error(detail || "Payment could not be completed.");
      }
    } finally {
      setPaying(false);
    }
  };

  const handleConfirmCancelHold = async () => {
    if (!orderId) return;
    playTap();
    setCancelling(true);
    try {
      await ordersAPI.cancel(orderId);
      try {
        localStorage.removeItem("fg_admission_token");
      } catch {
        // Ignore storage error
      }
      toast.success("Hold released — ticket returned to live pool");
      setCancelSheetOpen(false);
      router.push(`/e/${slug}`);
    } catch (err: unknown) {
      const { status, detail } = getApiError(err);
      if (status === 404 || status === 409) {
        setCancelSheetOpen(false);
        router.push(`/e/${slug}`);
        return;
      }
      playError();
      toast.error(detail || "Could not cancel hold");
    } finally {
      setCancelling(false);
    }
  };

  const handleRejoinWaitingRoom = async () => {
    if (!event) {
      router.push(`/e/${slug}`);
      return;
    }
    playTap();
    setRejoining(true);
    try {
      localStorage.removeItem("fg_admission_token");
    } catch {
      // Ignore storage error
    }
    try {
      await queueAPI.join(event.id);
      router.push(`/e/${slug}/queue`);
    } catch (err: unknown) {
      const { detail } = getApiError(err);
      if (detail && detail.toLowerCase().includes("admitted")) {
        router.push(`/e/${slug}/queue`);
        return;
      }
      toast.info("Returning to event drop page");
      router.push(`/e/${slug}`);
    } finally {
      setRejoining(false);
    }
  };

  const handleSwitchToDemoBuyer = async () => {
    playTap();
    setSwitchingBuyer(true);
    try {
      await demoLogin("buyer");
      toast.success("Switched to Demo Buyer");
    } catch (err: unknown) {
      playError();
      toast.error(getApiError(err).detail || "Demo buyer login is unavailable");
    } finally {
      setSwitchingBuyer(false);
    }
  };

  if (authLoading || loading) return <CheckoutLoadingScreen />;
  if (!user) return <CheckoutLoadingScreen label="REDIRECTING TO SIGN IN" />;
  if (!event) return null;

  if (user.role === "organizer") {
    return (
      <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#09090B] border-b border-white/10 pt-safe">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
            <Link href="/" onClick={() => playTap()} className="font-display font-bold text-base text-[#F5F5F4] no-underline min-h-[44px] inline-flex items-center">
              FlashGate
            </Link>
            <SoundToggleButton />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-5">
          <motion.div
            initial={reducedMotion ? undefined : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_SMOOTH}
            className="w-full max-w-md border border-white/10 bg-[#111114] p-6 sm:p-8"
          >
            <div className="inline-flex items-center gap-2 px-2.5 py-1 border border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F59E0B] font-mono-tabular text-[10px] uppercase tracking-[0.14em] mb-4">
              <ShieldAlert size={12} />
              ORGANIZER SESSION ACTIVE
            </div>
            <h1 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
              Buyer Checkout Only
            </h1>
            <p className="font-sans text-sm text-[#A1A1AA] mb-6 leading-relaxed">
              You&apos;re signed in as an organizer ({user.email}). Switch to the Demo Buyer account to claim holds and test checkout.
            </p>
            <div className="space-y-3">
              <TactileButton
                variant="acid"
                size="lg"
                loading={switchingBuyer}
                onClick={handleSwitchToDemoBuyer}
                className="w-full rounded-none"
              >
                <Sparkles size={16} />
                Switch to Demo Buyer
              </TactileButton>
              <Link
                href={`/e/${slug}`}
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center rounded-none"
              >
                <ArrowLeft size={15} />
                Return to {event.name}
              </Link>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  if (noHoldMessage && !orderId) {
    return (
      <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#09090B] border-b border-white/10 pt-safe">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
            <Link href="/" onClick={() => playTap()} className="font-display font-bold text-base text-[#F5F5F4] no-underline min-h-[44px] inline-flex items-center">
              FlashGate
            </Link>
            <SoundToggleButton />
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center p-5">
          <motion.div
            initial={reducedMotion ? undefined : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_SMOOTH}
            className="w-full max-w-md border border-white/10 bg-[#111114] p-6 sm:p-8"
          >
            <div className="w-11 h-11 border border-[#F59E0B]/35 bg-[#F59E0B]/10 flex items-center justify-center mb-5 text-[#F59E0B]">
              <AlertTriangle size={20} />
            </div>
            <div className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#F59E0B] mb-2">
              HOLD REQUIRED
            </div>
            <h1 className="font-display text-xl font-bold text-[#F5F5F4] mb-2">
              No Active Reservation
            </h1>
            <p className="font-sans text-sm text-[#A1A1AA] leading-relaxed mb-6">
              {noHoldMessage}
            </p>
            <div className="space-y-3">
              <TactileButton
                variant="acid"
                size="lg"
                loading={rejoining}
                onClick={handleRejoinWaitingRoom}
                className="w-full rounded-none"
              >
                Enter Waiting Room
              </TactileButton>
              <Link
                href={`/e/${slug}`}
                onClick={() => playTap()}
                className="btn-secondary w-full justify-center rounded-none"
              >
                <ArrowLeft size={15} />
                Back to Event
              </Link>
            </div>
          </motion.div>
        </main>
      </div>
    );
  }

  const timerTone =
    countdown.tone === "crimson"
      ? {
          cell: "border-[#EF4444]/50 bg-[#EF4444]/10 text-[#EF4444]",
          dot: "bg-[#EF4444]",
          label: "text-[#EF4444]",
          value: "text-[#EF4444]",
          bar: "bg-[#EF4444]",
        }
      : countdown.tone === "amber"
      ? {
          cell: "border-[#F59E0B]/45 bg-[#F59E0B]/10 text-[#F59E0B]",
          dot: "bg-[#F59E0B]",
          label: "text-[#F59E0B]",
          value: "text-[#F59E0B]",
          bar: "bg-[#F59E0B]",
        }
      : {
          cell: "border-white/10 bg-[#111114] text-[#F5F5F4]",
          dot: "bg-[#10B981]",
          label: "text-[#10B981]",
          value: "text-[#F5F5F4]",
          bar: "bg-[#10B981]",
        };

  const payDisabled =
    paying ||
    !orderId ||
    expiredSheetOpen ||
    (!isFreeEvent && (piLoading || Boolean(piError))) ||
    (isStripeElementsActive && !stripeReady);

  const displayOrderRef = orderRef || (orderId ? `FG-${orderId.slice(0, 8).toUpperCase()}` : "LOCKED");

  return (
    <div className="min-h-[100dvh] bg-[#09090B] text-[#F5F5F4] flex flex-col">
      {/* Pinned Swiss Top Countdown Bar */}
      <header className="sticky top-0 z-30 w-full bg-[#09090B] border-b border-white/10 pt-safe">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              onClick={() => playTap()}
              className="font-display font-bold text-base tracking-tight text-[#F5F5F4] no-underline min-h-[44px] inline-flex items-center shrink-0"
            >
              FlashGate
            </Link>
            <span className="hidden sm:inline-block h-4 w-px bg-white/10" />
            <span className="hidden sm:inline-block font-mono-tabular text-[11px] uppercase tracking-[0.1em] text-[#A1A1AA] truncate max-w-[220px]">
              {event.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SoundToggleButton />
            <div
              role="timer"
              aria-live="off"
              aria-label={`Hold expires in ${countdown.text}`}
              className={cn(
                "inline-flex items-center gap-2 min-h-[44px] px-3 border transition-colors",
                timerTone.cell
              )}
            >
              <span className={cn("h-2 w-2 rounded-full shrink-0", timerTone.dot)} />
              <span
                className={cn(
                  "font-mono-tabular text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.12em] whitespace-nowrap",
                  timerTone.label
                )}
              >
                HOLD ACTIVE
              </span>
              <span className="h-3.5 w-px bg-white/10" />
              <RollingNumber
                value={countdown.text}
                className={cn("font-mono-tabular text-sm sm:text-base font-semibold tracking-tight", timerTone.value)}
              />
            </div>
          </div>
        </div>

        {/* Hairline 2px hold decay rail */}
        <div className="h-[2px] w-full bg-white/10 overflow-hidden">
          <div
            className={cn("h-full transition-all duration-700 ease-linear", timerTone.bar)}
            style={{ width: `${countdown.progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Swiss Checkout Grid */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 pt-6 sm:pt-10 pb-44 md:pb-16">
        <div className="mb-6 border-b border-white/10 pb-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <div className="font-mono-tabular text-[10px] uppercase tracking-[0.16em] text-[#10B981] mb-1.5">
              RESERVATION LOCKED · {displayOrderRef}
            </div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#F5F5F4]">
              Complete Your Checkout
            </h1>
          </div>
          <p className="font-mono-tabular text-[11px] uppercase tracking-[0.1em] text-[#71717A]">
            EXCLUSIVE HOLD UNTIL 00:00
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1fr_340px] gap-6 items-start">
          {/* Left Column: Attendee + Payment Form */}
          <form
            id="checkout-form"
            onSubmit={handlePaySubmit}
            className="border border-white/10 bg-[#111114] divide-y divide-white/10"
          >
            {/* Attendee Details Panel */}
            <section className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#A1A1AA]">
                  01 // ATTENDEE DETAILS
                </h2>
                <span className="font-mono-tabular text-[11px] text-[#71717A]">
                  {displayOrderRef}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-4">
                <div>
                  <label
                    htmlFor="attendee-name"
                    className="block font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#A1A1AA] mb-1.5"
                  >
                    Full Name
                  </label>
                  <input
                    id="attendee-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      nameDirtyRef.current = true;
                      setName(e.target.value);
                    }}
                    placeholder="Alex Rivera"
                    autoComplete="name"
                    className="w-full min-h-[48px] px-3.5 bg-[#09090B] border border-white/10 focus:border-[#D9FF00] outline-none font-sans text-[15px] text-[#F5F5F4] placeholder:text-[#71717A] transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="attendee-email"
                    className="block font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#A1A1AA] mb-1.5"
                  >
                    Email Address
                  </label>
                  <input
                    id="attendee-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      emailDirtyRef.current = true;
                      setEmail(e.target.value);
                    }}
                    placeholder="you@example.com"
                    autoComplete="email"
                    className="w-full min-h-[48px] px-3.5 bg-[#09090B] border border-white/10 focus:border-[#D9FF00] outline-none font-sans text-[15px] text-[#F5F5F4] placeholder:text-[#71717A] transition-colors"
                  />
                  <p className="font-mono-tabular text-[10px] uppercase tracking-[0.08em] text-[#71717A] mt-2">
                    CRYPTOGRAPHIC QR PASS DISPATCHED HERE ON CONFIRMATION
                  </p>
                </div>
              </div>
            </section>

            {/* Payment Method Panel */}
            <section className="p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#A1A1AA] inline-flex items-center gap-2">
                  <CreditCard size={13} />
                  02 // PAYMENT METHOD
                </h2>
                <span className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] px-2 py-0.5 border border-white/10 bg-[#09090B] text-[#A1A1AA]">
                  {isFreeEvent
                    ? "FREE PASS"
                    : isStripeElementsActive
                    ? "STRIPE ELEMENTS"
                    : "SANDBOX MODE"}
                </span>
              </div>

              {isFreeEvent ? (
                <div className="border border-[#10B981]/35 bg-[#10B981]/10 p-4 sm:p-5 space-y-2">
                  <div className="flex items-center gap-2 font-mono-tabular text-xs font-semibold uppercase tracking-[0.12em] text-[#10B981]">
                    <Ticket size={15} />
                    Instant Free Pass
                  </div>
                  <p className="font-sans text-xs sm:text-sm text-[#A1A1AA] leading-relaxed">
                    This drop is complimentary — no card or payment method is required. Confirm below to mint your cryptographic QR ticket immediately.
                  </p>
                </div>
              ) : piLoading ? (
                <div className="border border-white/10 bg-[#09090B] p-5 space-y-3">
                  <div className="h-4 w-40 bg-white/10 animate-pulse" />
                  <div className="h-11 w-full bg-white/5 animate-pulse" />
                  <div className="h-11 w-full bg-white/5 animate-pulse" />
                </div>
              ) : piError ? (
                <div className="border border-[#EF4444]/40 bg-[#EF4444]/10 p-4 space-y-3">
                  <p className="font-sans text-sm text-[#EF4444]">{piError}</p>
                  <TactileButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void loadPaymentIntent()}
                    className="rounded-none"
                  >
                    <RefreshCw size={14} />
                    Retry Payment Initialization
                  </TactileButton>
                </div>
              ) : isStripeElementsActive && stripePromise && elementsOptions && orderId ? (
                <Elements stripe={stripePromise} options={elementsOptions}>
                  <StripeElementsPanel
                    orderId={orderId}
                    confirmRef={confirmStripeRef}
                    onReadyChange={setStripeReady}
                  />
                </Elements>
              ) : (
                <div className="border border-white/10 bg-[#09090B] p-4 sm:p-5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 font-mono-tabular text-xs font-semibold uppercase tracking-[0.1em] text-[#F5F5F4]">
                      <ShieldCheck size={15} className="text-[#10B981]" />
                      Sandbox Mode (No Card Charged)
                    </div>
                    <span className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#10B981] border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5">
                      LOCAL TEST
                    </span>
                  </div>
                  <p className="font-sans text-xs sm:text-sm text-[#A1A1AA] leading-relaxed">
                    Local sandbox billing is active because live Stripe credentials are not configured in this environment. Confirming completes the order with zero real charge.
                  </p>
                  {piData?.mode === "stripe" && !publishableKey && (
                    <p className="font-mono-tabular text-[11px] text-[#F59E0B]">
                      Publishable key hint missing locally — executing fallback confirmation.
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Desktop Action Controls */}
            <div className="hidden md:flex flex-col gap-3 p-5 sm:p-6 bg-[#09090B]">
              <TactileButton
                type="submit"
                variant="acid"
                size="lg"
                haptic="none"
                loading={paying}
                disabled={payDisabled}
                className="w-full min-h-[48px] rounded-none text-[15px] font-semibold"
              >
                {paying ? "Confirming & Minting Pass..." : "Confirm & Mint Pass"}
              </TactileButton>

              <TactileButton
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setCancelSheetOpen(true)}
                className="w-full min-h-[44px] rounded-none text-[#A1A1AA] hover:text-[#EF4444]"
              >
                Release Hold
              </TactileButton>
            </div>
          </form>

          {/* Right Column: Compact Swiss Event Summary */}
          <aside className="border border-white/10 bg-[#111114] divide-y divide-white/10 md:sticky md:top-20">
            <div className="px-5 py-3.5 flex items-center justify-between bg-[#09090B]">
              <span className="font-mono-tabular text-[10px] uppercase tracking-[0.14em] text-[#A1A1AA]">
                ORDER SUMMARY
              </span>
              <span className="font-mono-tabular text-[10px] uppercase tracking-[0.12em] text-[#10B981]">
                10:00 LOCK
              </span>
            </div>

            <div className="p-5 flex items-start gap-3.5">
              <div className="w-16 h-16 shrink-0 border border-white/10 overflow-hidden bg-[#09090B]">
                <EventPoster
                  bannerUrl={event.banner_url}
                  title={event.name}
                  slug={event.slug}
                  venue={event.venue}
                  aspect="square"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="font-display text-base font-bold text-[#F5F5F4] leading-snug">
                  {event.name}
                </h2>
                <div className="mt-2 space-y-1 font-sans text-xs text-[#A1A1AA]">
                  {event.starts_at && (
                    <div className="flex items-center gap-1.5">
                      <Calendar size={12} className="text-[#71717A] shrink-0" />
                      <span className="truncate">{formatDateShort(event.starts_at)}</span>
                    </div>
                  )}
                  {event.venue && (
                    <div className="flex items-center gap-1.5">
                      <MapPin size={12} className="text-[#71717A] shrink-0" />
                      <span className="truncate">{event.venue}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-5 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-sans text-[#A1A1AA]">1× General Admission</span>
                <span className="font-mono-tabular text-[#F5F5F4]">
                  {formatPrice(event.price_paise)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-[#71717A]">
                <span className="font-sans">Platform &amp; Gate Fee</span>
                <span className="font-mono-tabular">₹0</span>
              </div>
            </div>

            <div className="p-5 flex items-baseline justify-between bg-[#09090B]">
              <span className="font-mono-tabular text-xs uppercase tracking-[0.12em] text-[#A1A1AA]">
                TOTAL DUE
              </span>
              <span className="font-mono-tabular text-2xl font-semibold text-[#F5F5F4]">
                {formatPrice(event.price_paise)}
              </span>
            </div>

            <div className="px-5 py-3 flex items-center justify-between font-mono-tabular text-[11px] text-[#71717A]">
              <span>HOLD ID</span>
              <span>{displayOrderRef}</span>
            </div>
          </aside>
        </div>
      </main>

      {/* Mobile Thumb-Zone Action Dock */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#09090B]/95 backdrop-blur-xl border-t border-white/10 pb-safe">
        <div className="max-w-lg mx-auto px-4 py-3 space-y-2.5">
          <div className="flex items-center justify-between font-mono-tabular text-xs">
            <span className="text-[#A1A1AA] uppercase tracking-[0.08em]">
              1× GENERAL ADMISSION
            </span>
            <span className="text-[#F5F5F4] font-semibold text-sm">
              {formatPrice(event.price_paise)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <TactileButton
              type="button"
              variant="secondary"
              size="lg"
              onClick={() => setCancelSheetOpen(true)}
              className="min-h-[48px] px-3.5 rounded-none text-xs font-mono-tabular uppercase tracking-[0.08em] text-[#A1A1AA] shrink-0"
            >
              Release Hold
            </TactileButton>
            <TactileButton
              type="submit"
              form="checkout-form"
              variant="acid"
              size="lg"
              haptic="none"
              loading={paying}
              disabled={payDisabled}
              className="flex-1 min-h-[48px] rounded-none font-semibold"
            >
              {paying ? "Confirming..." : "Confirm & Mint Pass"}
            </TactileButton>
          </div>
        </div>
      </div>

      {/* Hold Expired BottomSheet */}
      <BottomSheet
        open={expiredSheetOpen}
        onClose={() => setExpiredSheetOpen(false)}
        title="Hold Window Expired"
        description="Reclaimed automatically by FlashGate Reaper"
      >
        <div className="space-y-5">
          <div className="border border-[#EF4444]/35 bg-[#EF4444]/10 p-4 flex items-start gap-3">
            <AlertTriangle size={18} className="text-[#EF4444] shrink-0 mt-0.5" />
            <p className="font-sans text-sm text-[#F5F5F4] leading-relaxed">
              Your 10:00 reservation window timed out and your ticket was returned atomically to the live pool so no inventory is stranded.
            </p>
          </div>

          <div className="space-y-2.5">
            <TactileButton
              variant="acid"
              size="lg"
              loading={rejoining}
              onClick={handleRejoinWaitingRoom}
              className="w-full min-h-[48px] rounded-none"
            >
              Rejoin Waiting Room
            </TactileButton>
            <Link
              href={`/e/${slug}`}
              onClick={() => playTap()}
              className="btn-secondary w-full justify-center rounded-none"
            >
              Return to Drop Details
            </Link>
          </div>
        </div>
      </BottomSheet>

      {/* Release Hold & Cancel Confirmation BottomSheet */}
      <BottomSheet
        open={cancelSheetOpen}
        onClose={() => setCancelSheetOpen(false)}
        title="Release Hold & Cancel?"
        description="Instant inventory return"
      >
        <div className="space-y-5">
          <p className="font-sans text-sm text-[#A1A1AA] leading-relaxed">
            Cancelling immediately unlocks your reservation in Redis and PostgreSQL so another fan in the waiting room can claim this pass right away.
          </p>
          <div className="space-y-2.5">
            <TactileButton
              variant="danger"
              size="lg"
              loading={cancelling}
              onClick={handleConfirmCancelHold}
              className="w-full min-h-[48px] rounded-none"
            >
              Yes, Release Hold &amp; Return Ticket
            </TactileButton>
            <TactileButton
              variant="secondary"
              size="lg"
              onClick={() => setCancelSheetOpen(false)}
              className="w-full min-h-[48px] rounded-none"
            >
              Keep My 10:00 Hold
            </TactileButton>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
