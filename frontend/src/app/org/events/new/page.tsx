"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Eye,
  ImageIcon,
  Loader2,
  MapPin,
  Sparkles,
} from "lucide-react";
import OrgSidebar from "@/components/shared/OrgSidebar";
import EventPoster, { POSTER_PRESETS } from "@/components/ui/EventPoster";
import InventoryBar from "@/components/ui/InventoryBar";
import {
  SPRING_SNAPPY,
  TactileButton,
  TiltCard,
  useReducedMotionSafe,
} from "@/components/motion";
import { eventsAPI, orgAPI, type EventCreate } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn, formatDateShort, formatPrice } from "@/lib/utils";
import { getApiErrorMessage } from "../../_lib/org-utils";

const STEPS = [
  { id: 1, label: "Basics" },
  { id: 2, label: "Pricing & Capacity" },
  { id: 3, label: "Review & Launch" },
] as const;

const CAPACITY_PRESETS = [50, 100, 250, 500, 1000] as const;

const COVER_POSTER_OPTIONS: { url: string; label: string }[] = [
  { url: POSTER_PRESETS[0], label: "Warehouse Night" },
  { url: POSTER_PRESETS[1], label: "Synth Stage" },
  { url: POSTER_PRESETS[2], label: "Underground" },
  { url: POSTER_PRESETS[3], label: "Midnight Drop" },
];

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export default function NewEventPage() {
  const { user, authLoading } = useAuth();
  const { playTap, playConfirm, playError } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [submitting, setSubmitting] = useState(false);

  // Form fields
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugChecking, setSlugChecking] = useState(false);
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null);
  const [selectedPresetBanner, setSelectedPresetBanner] = useState<string>(POSTER_PRESETS[0]);
  const [customBannerUrl, setCustomBannerUrl] = useState("");
  const [venue, setVenue] = useState("");
  const [description, setDescription] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [totalInventory, setTotalInventory] = useState("250");
  const [isFree, setIsFree] = useState(false);
  const [price, setPrice] = useState("499");
  const [publishImmediately, setPublishImmediately] = useState(false);

  useEffect(() => {
    if (!authLoading && (!user || user.role !== "organizer")) {
      router.push("/org/auth/login");
    }
  }, [user, authLoading, router]);

  useEffect(() => {
    const trimmed = slug.trim();
    if (trimmed.length < 3) {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setSlugChecking(true);
      try {
        const res = await eventsAPI.checkSlug(trimmed);
        if (!cancelled) {
          setSlugAvailable(Boolean(res.data?.available));
        }
      } catch {
        if (!cancelled) {
          setSlugAvailable(null);
        }
      } finally {
        if (!cancelled) {
          setSlugChecking(false);
        }
      }
    }, 360);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [slug]);

  const handleNameChange = (value: string) => {
    setName(value);
    if (!slugEdited) {
      const generated = slugify(value);
      setSlug(generated);
      setSlugAvailable(null);
    }
  };

  const handleSlugChange = (value: string) => {
    setSlugEdited(true);
    setSlug(slugify(value));
    setSlugAvailable(null);
  };

  const activeBannerUrl = customBannerUrl.trim() || selectedPresetBanner;
  const parsedInventory = Math.max(0, Number.parseInt(totalInventory, 10) || 0);
  const parsedPriceRupees = Number.parseFloat(price) || 0;
  const pricePaise = isFree ? 0 : Math.round(parsedPriceRupees * 100);

  const canProceedStep1 =
    name.trim().length >= 3 && slug.trim().length >= 3 && slugAvailable !== false;
  const canProceedStep2 =
    parsedInventory > 0 && (isFree || parsedPriceRupees > 0);

  const goToStep = (next: 1 | 2 | 3) => {
    playTap();
    setDirection(next > step ? 1 : -1);
    setStep(next);
  };

  const handleCreate = async () => {
    if (!canProceedStep1 || !canProceedStep2) {
      playError();
      toast.error("Please verify your event details before launching.");
      return;
    }

    setSubmitting(true);
    try {
      const startsAtIso = date
        ? new Date(`${date}T${time || "19:00"}`).toISOString()
        : undefined;

      const payload: EventCreate = {
        name: name.trim(),
        slug: slug.trim(),
        venue: venue.trim() || undefined,
        description: description.trim() || undefined,
        banner_url: activeBannerUrl || undefined,
        starts_at: startsAtIso,
        total_inventory: parsedInventory,
        price_paise: pricePaise,
      };

      const res = await orgAPI.createEvent(payload);
      const createdId = res.data.id as string;

      if (publishImmediately) {
        await orgAPI.publishEvent(createdId);
      }

      playConfirm();
      toast.success(publishImmediately ? "Drop created and live!" : "Drop draft created!");
      router.push(`/org/events/${createdId}`);
    } catch (err) {
      playError();
      toast.error(getApiErrorMessage(err, "Failed to create event"));
    } finally {
      setSubmitting(false);
    }
  };

  if (authLoading || !user || user.role !== "organizer") {
    return <div className="min-h-[100dvh] bg-[#09090B]" />;
  }

  const previewStartsAt = date ? `${date}T${time || "19:00"}` : undefined;
  const previewInventory = Math.max(1, parsedInventory || 100);

  const primaryMobileAction =
    step === 1
      ? {
          label: "Continue",
          disabled: !canProceedStep1,
          onClick: () => goToStep(2),
          loading: false,
        }
      : step === 2
      ? {
          label: "Review",
          disabled: !canProceedStep2,
          onClick: () => goToStep(3),
          loading: false,
        }
      : {
          label: publishImmediately ? "Launch Live" : "Create Draft",
          disabled: submitting,
          onClick: () => void handleCreate(),
          loading: submitting,
        };

  return (
    <div className="min-h-[100dvh] bg-[#09090B] flex">
      <OrgSidebar />

      <main className="flex-1 min-w-0 pt-16 md:pt-10 md:ml-[260px] px-4 sm:px-6 md:px-10 pb-32 md:pb-14">
        <div className="max-w-[1080px] mx-auto pt-4 md:pt-0">
          {/* Top breadcrumb + Stepper */}
          <div className="mb-7 space-y-5">
            <Link
              href="/org/events"
              onClick={() => playTap()}
              className="inline-flex items-center gap-1.5 min-h-[44px] text-xs font-mono-tabular text-[#71717A] hover:text-[#F5F5F4] no-underline transition-colors"
            >
              <ArrowLeft size={14} />
              Back to My Events
            </Link>

            <div className="flex items-center gap-2 sm:gap-3">
              {STEPS.map((s, idx) => {
                const isCompleted = step > s.id;
                const isCurrent = step === s.id;
                return (
                  <div
                    key={s.id}
                    className={cn(
                      "flex items-center gap-2 sm:gap-2.5",
                      idx < STEPS.length - 1 ? "flex-1" : ""
                    )}
                  >
                    <button
                      type="button"
                      disabled={s.id > step && !(s.id === 2 && canProceedStep1)}
                      onClick={() => {
                        if (
                          s.id < step ||
                          (s.id === 2 && canProceedStep1) ||
                          (s.id === 3 && canProceedStep1 && canProceedStep2)
                        ) {
                          goToStep(s.id);
                        }
                      }}
                      className={cn(
                        "inline-flex items-center gap-2 min-h-[44px] px-1 bg-transparent border-none text-left transition-opacity",
                        s.id <= step ? "cursor-pointer" : "cursor-default opacity-60"
                      )}
                    >
                      <span
                        className={cn(
                          "w-7 h-7 rounded-md flex items-center justify-center text-xs font-bold font-mono-tabular transition-colors shrink-0 border",
                          isCurrent
                            ? "bg-[#D9FF00] text-[#09090B] border-[#D9FF00]"
                            : isCompleted
                            ? "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40"
                            : "bg-[#111114] text-[#71717A] border-white/10"
                        )}
                      >
                        {isCompleted ? <Check size={13} /> : s.id}
                      </span>
                      <span
                        className={cn(
                          "hidden sm:inline text-xs font-medium whitespace-nowrap",
                          isCurrent ? "text-[#F5F5F4]" : "text-[#71717A]"
                        )}
                      >
                        {s.label}
                      </span>
                    </button>

                    {idx < STEPS.length - 1 && (
                      <div className="flex-1 h-px bg-white/10 overflow-hidden">
                        <motion.div
                          initial={false}
                          animate={{ width: step > s.id ? "100%" : "0%" }}
                          transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                          className="h-full bg-[#D9FF00]"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
            {/* Wizard form column */}
            <div>
              <AnimatePresence mode="wait" custom={direction}>
                {step === 1 && (
                  <motion.div
                    key="step1"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * -20 }}
                    transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                    className="space-y-5"
                  >
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#F5F5F4]">
                        Drop Identity &amp; Cover Poster
                      </h1>
                      <p className="text-sm text-[#A1A1AA] mt-1">
                        Step 1 of 3 — configure title, poster artwork, public slug, and schedule.
                      </p>
                    </div>

                    <div className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-5">
                      <div>
                        <label htmlFor="event-name" className="label block mb-2">
                          Event Name
                        </label>
                        <input
                          id="event-name"
                          className="input-base min-h-[48px] text-base sm:text-lg font-display font-semibold"
                          value={name}
                          onChange={(e) => handleNameChange(e.target.value)}
                          placeholder="Neon Horizon — Warehouse Drop"
                          autoFocus
                        />
                      </div>

                      {/* Visual Cover Poster Selector */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="label inline-flex items-center gap-1.5">
                            <ImageIcon size={12} />
                            Cover Poster
                          </span>
                          <span className="text-[11px] font-mono-tabular text-[#71717A]">
                            4:5 DICE Card Art
                          </span>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                          {COVER_POSTER_OPTIONS.map((preset) => {
                            const selected =
                              !customBannerUrl.trim() && selectedPresetBanner === preset.url;
                            return (
                              <button
                                key={preset.url}
                                type="button"
                                onClick={() => {
                                  playTap();
                                  setSelectedPresetBanner(preset.url);
                                  setCustomBannerUrl("");
                                }}
                                className={cn(
                                  "group relative rounded-lg overflow-hidden border text-left bg-[#09090B] transition-colors cursor-pointer",
                                  selected
                                    ? "border-[#D9FF00]"
                                    : "border-white/10 hover:border-white/25"
                                )}
                              >
                                <div className="relative aspect-[4/5] w-full overflow-hidden bg-[#050506]">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={preset.url}
                                    alt={preset.label}
                                    className="absolute inset-0 h-full w-full object-cover"
                                  />
                                  {selected && (
                                    <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#D9FF00] text-[#09090B] flex items-center justify-center">
                                      <Check size={12} strokeWidth={3} />
                                    </span>
                                  )}
                                </div>
                                <div
                                  className={cn(
                                    "px-2.5 py-1.5 text-[10px] font-mono-tabular truncate border-t border-white/10",
                                    selected ? "text-[#D9FF00] font-semibold" : "text-[#A1A1AA]"
                                  )}
                                >
                                  {preset.label}
                                </div>
                              </button>
                            );
                          })}
                        </div>

                        <div>
                          <label
                            htmlFor="event-banner-url"
                            className="text-[11px] font-mono-tabular text-[#71717A] block mb-1.5"
                          >
                            Custom Image URL (optional override)
                          </label>
                          <input
                            id="event-banner-url"
                            type="url"
                            value={customBannerUrl}
                            onChange={(e) => setCustomBannerUrl(e.target.value)}
                            placeholder="https://example.com/poster.jpg"
                            className="input-base min-h-[44px] text-xs sm:text-sm font-mono-tabular"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="event-slug" className="label block mb-2">
                          Shareable Drop Link
                        </label>
                        <div
                          className={cn(
                            "flex items-center min-h-[46px] rounded-lg bg-[#18181D] border overflow-hidden transition-colors",
                            slugAvailable === false
                              ? "border-[#EF4444]/70"
                              : slugAvailable === true
                              ? "border-[#10B981]/50"
                              : "border-white/10 focus-within:border-[#D9FF00]"
                          )}
                        >
                          <span className="pl-3.5 pr-0.5 text-xs sm:text-sm font-mono-tabular text-[#71717A] select-none shrink-0">
                            flashgate.live/e/
                          </span>
                          <input
                            id="event-slug"
                            value={slug}
                            onChange={(e) => handleSlugChange(e.target.value)}
                            placeholder="neon-horizon-live"
                            className="flex-1 min-w-0 bg-transparent border-none outline-none py-2.5 pr-3.5 text-xs sm:text-sm font-mono-tabular text-[#F5F5F4]"
                          />
                        </div>
                        {slug.trim().length >= 3 && (
                          <div
                            className={cn(
                              "mt-2 text-xs font-mono-tabular flex items-center gap-1.5",
                              slugChecking
                                ? "text-[#A1A1AA]"
                                : slugAvailable === false
                                ? "text-[#EF4444]"
                                : slugAvailable === true
                                ? "text-[#10B981]"
                                : "text-[#71717A]"
                            )}
                          >
                            {slugChecking ? (
                              <>
                                <Loader2 size={12} className="animate-spin" />
                                Checking slug availability...
                              </>
                            ) : slugAvailable === false ? (
                              "Already taken — choose another slug"
                            ) : slugAvailable === true ? (
                              <>
                                <Check size={12} />
                                Slug is available
                              </>
                            ) : (
                              "Enter at least 3 characters"
                            )}
                          </div>
                        )}
                      </div>

                      <div>
                        <label htmlFor="event-venue" className="label block mb-2">
                          Venue (optional)
                        </label>
                        <input
                          id="event-venue"
                          className="input-base min-h-[44px]"
                          value={venue}
                          onChange={(e) => setVenue(e.target.value)}
                          placeholder="NSCI Dome, Mumbai"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                        <div>
                          <label htmlFor="event-date" className="label block mb-2">
                            Date
                          </label>
                          <input
                            id="event-date"
                            type="date"
                            value={date}
                            onChange={(e) => setDate(e.target.value)}
                            style={{ colorScheme: "dark" }}
                            className="input-base min-h-[44px] font-mono-tabular"
                          />
                        </div>
                        <div>
                          <label htmlFor="event-time" className="label block mb-2">
                            Doors / Start Time
                          </label>
                          <input
                            id="event-time"
                            type="time"
                            value={time}
                            onChange={(e) => setTime(e.target.value)}
                            style={{ colorScheme: "dark" }}
                            className="input-base min-h-[44px] font-mono-tabular"
                          />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="event-description" className="label block mb-2">
                          Description (optional)
                        </label>
                        <textarea
                          id="event-description"
                          rows={3}
                          value={description}
                          onChange={(e) => setDescription(e.target.value)}
                          placeholder="Give fans drop rules, gate times, or lineup highlights..."
                          className="input-base min-h-[96px] resize-y"
                        />
                      </div>
                    </div>

                    <div className="hidden md:flex justify-end">
                      <TactileButton
                        variant="acid"
                        size="lg"
                        disabled={!canProceedStep1}
                        onClick={() => goToStep(2)}
                      >
                        Continue
                        <ArrowRight size={16} />
                      </TactileButton>
                    </div>
                  </motion.div>
                )}

                {step === 2 && (
                  <motion.div
                    key="step2"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * -20 }}
                    transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                    className="space-y-5"
                  >
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#F5F5F4]">
                        Pricing &amp; Capacity
                      </h1>
                      <p className="text-sm text-[#A1A1AA] mt-1">
                        Step 2 of 3 — backed by Redis Lua atomic holds + Postgres optimistic locks.
                      </p>
                    </div>

                    <div className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-6">
                      <div>
                        <label htmlFor="event-capacity" className="label block mb-2">
                          Total Ticket Allocation
                        </label>
                        <input
                          id="event-capacity"
                          type="number"
                          min={1}
                          value={totalInventory}
                          onChange={(e) => setTotalInventory(e.target.value)}
                          className="input-base font-mono-tabular min-h-[52px] text-2xl font-bold"
                          autoFocus
                        />
                        <div className="flex flex-wrap gap-2 mt-3">
                          {CAPACITY_PRESETS.map((preset) => {
                            const selected = parsedInventory === preset;
                            return (
                              <button
                                key={preset}
                                type="button"
                                onClick={() => {
                                  playTap();
                                  setTotalInventory(String(preset));
                                }}
                                className={cn(
                                  "min-h-[44px] px-3.5 rounded-lg font-mono-tabular text-xs font-semibold border cursor-pointer transition-colors",
                                  selected
                                    ? "bg-[#D9FF00] border-[#D9FF00] text-[#09090B]"
                                    : "bg-[#09090B] border-white/10 hover:border-white/20 text-[#A1A1AA]"
                                )}
                              >
                                {preset.toLocaleString("en-US")}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-xs text-[#71717A] mt-3">
                          Zero-oversell guarantee: Redis Lua check-and-decrement + Postgres row version lock.
                        </p>
                      </div>

                      <div className="border-t border-white/10" />

                      <div className="space-y-3.5">
                        <span className="label block">Ticket Pricing</span>
                        <div className="grid grid-cols-2 gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              playTap();
                              setIsFree(true);
                            }}
                            className={cn(
                              "min-h-[48px] px-4 rounded-lg text-sm font-semibold border cursor-pointer transition-colors",
                              isFree
                                ? "bg-[#10B981]/12 border-[#10B981]/50 text-[#10B981]"
                                : "bg-[#09090B] border-white/10 text-[#A1A1AA] hover:border-white/20"
                            )}
                          >
                            Free Drop
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              playTap();
                              setIsFree(false);
                            }}
                            className={cn(
                              "min-h-[48px] px-4 rounded-lg text-sm font-semibold border cursor-pointer transition-colors",
                              !isFree
                                ? "bg-[#D9FF00]/12 border-[#D9FF00]/45 text-[#D9FF00]"
                                : "bg-[#09090B] border-white/10 text-[#A1A1AA] hover:border-white/20"
                            )}
                          >
                            Paid Drop (₹)
                          </button>
                        </div>

                        {!isFree && (
                          <div>
                            <label htmlFor="event-price" className="label block mb-2">
                              Ticket Price (INR)
                            </label>
                            <div className="flex items-center min-h-[48px] rounded-lg bg-[#18181D] border border-white/10 focus-within:border-[#D9FF00] overflow-hidden">
                              <span className="pl-4 pr-1 text-base font-mono-tabular text-[#71717A]">
                                ₹
                              </span>
                              <input
                                id="event-price"
                                type="number"
                                min={1}
                                step="0.01"
                                value={price}
                                onChange={(e) => setPrice(e.target.value)}
                                placeholder="499"
                                className="flex-1 bg-transparent border-none outline-none py-2.5 pr-4 text-lg font-mono-tabular font-semibold text-[#F5F5F4]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="hidden md:flex justify-between items-center">
                      <TactileButton variant="secondary" size="lg" onClick={() => goToStep(1)}>
                        <ArrowLeft size={16} />
                        Back
                      </TactileButton>
                      <TactileButton
                        variant="acid"
                        size="lg"
                        disabled={!canProceedStep2}
                        onClick={() => goToStep(3)}
                      >
                        Review &amp; Launch
                        <ArrowRight size={16} />
                      </TactileButton>
                    </div>
                  </motion.div>
                )}

                {step === 3 && (
                  <motion.div
                    key="step3"
                    initial={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reducedMotion ? { opacity: 0 } : { opacity: 0, x: direction * -20 }}
                    transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                    className="space-y-5"
                  >
                    <div>
                      <h1 className="font-display text-2xl font-bold text-[#F5F5F4]">
                        Review &amp; Launch
                      </h1>
                      <p className="text-sm text-[#A1A1AA] mt-1">
                        Step 3 of 3 — inspect configuration before provisioning inventory in Postgres &amp; Redis.
                      </p>
                    </div>

                    <div className="border border-white/10 rounded-lg bg-[#111114] p-5 sm:p-6 space-y-5">
                      <div className="flex items-center gap-3.5">
                        <EventPoster
                          aspect="square"
                          bannerUrl={activeBannerUrl}
                          title={name || "Drop"}
                          slug={slug || "drop"}
                          venue={venue || undefined}
                          className="w-12 h-12 rounded-md border border-white/10 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-display text-lg font-bold text-[#F5F5F4] truncate">
                            {name}
                          </div>
                          <div className="text-xs font-mono-tabular text-[#71717A] truncate">
                            flashgate.live/e/{slug}
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-white/10" />

                      <div className="space-y-3">
                        <ReviewRow label="Venue" value={venue || "Not specified"} />
                        <ReviewRow
                          label="Schedule"
                          value={previewStartsAt ? formatDateShort(previewStartsAt) : "Not scheduled"}
                        />
                        <ReviewRow
                          label="Total Capacity"
                          value={`${parsedInventory.toLocaleString("en-US")} tickets`}
                          mono
                        />
                        <ReviewRow
                          label="Ticket Price"
                          value={formatPrice(pricePaise)}
                          mono
                          highlight
                        />
                        <ReviewRow
                          label="Max Gross Potential"
                          value={
                            pricePaise === 0
                              ? "Free"
                              : formatPrice(parsedInventory * pricePaise)
                          }
                          mono
                        />
                      </div>

                      <div className="border-t border-white/10" />

                      <button
                        type="button"
                        onClick={() => {
                          playTap();
                          setPublishImmediately((v) => !v);
                        }}
                        className={cn(
                          "w-full min-h-[52px] p-3.5 rounded-lg border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors",
                          publishImmediately
                            ? "bg-[#10B981]/10 border-[#10B981]/35"
                            : "bg-[#09090B] border-white/10 hover:border-white/20"
                        )}
                      >
                        <div>
                          <div className="text-sm font-semibold text-[#F5F5F4]">
                            Publish &amp; open queue immediately
                          </div>
                          <div className="text-xs text-[#A1A1AA] mt-0.5">
                            {publishImmediately
                              ? "Goes LIVE right away so buyers can join or run a stampede."
                              : "Creates as a DRAFT so you can publish later from the War Room."}
                          </div>
                        </div>
                        <span
                          className={cn(
                            "px-2.5 py-1 rounded text-[10px] font-mono-tabular font-semibold uppercase tracking-wider border shrink-0",
                            publishImmediately
                              ? "bg-[#10B981]/15 border-[#10B981]/40 text-[#10B981]"
                              : "bg-white/[0.04] border-white/10 text-[#71717A]"
                          )}
                        >
                          {publishImmediately ? "LIVE" : "DRAFT"}
                        </span>
                      </button>
                    </div>

                    <div className="hidden md:flex justify-between items-center">
                      <TactileButton variant="secondary" size="lg" onClick={() => goToStep(2)}>
                        <ArrowLeft size={16} />
                        Back
                      </TactileButton>
                      <TactileButton
                        variant={publishImmediately ? "electric" : "acid"}
                        size="lg"
                        loading={submitting}
                        onClick={() => void handleCreate()}
                      >
                        <Sparkles size={16} />
                        {publishImmediately ? "Launch Live Drop" : "Create Event Draft"}
                      </TactileButton>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Live DICE 4:5 Buyer Drop Card Preview */}
            <aside className="lg:sticky lg:top-8 space-y-3">
              <div className="flex items-center justify-between px-1">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular uppercase tracking-wider text-[#A1A1AA]">
                  <Eye size={13} className="text-[#D9FF00]" />
                  Live Buyer Preview
                </span>
                <span className="text-[10px] font-mono-tabular text-[#71717A]">
                  DICE 4:5 Poster Card
                </span>
              </div>

              <TiltCard maxTilt={2.5} className="bg-[#111114] border border-white/10">
                <EventPoster
                  aspect="portrait"
                  bannerUrl={activeBannerUrl}
                  title={name.trim() || "Untitled Flash Drop"}
                  slug={slug.trim() || "your-drop"}
                  venue={venue.trim() || undefined}
                >
                  <div className="h-full w-full p-4 flex flex-col justify-between">
                    {/* Top Badges */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D9FF00] text-[#09090B] font-mono-tabular text-[10px] font-bold uppercase tracking-[0.08em]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#09090B]" />
                        LIVE
                      </span>
                      <span className="px-2.5 py-1 rounded bg-[#09090B]/85 border border-white/15 text-xs font-mono-tabular font-semibold text-[#F5F5F4]">
                        {formatPrice(pricePaise)}
                      </span>
                    </div>

                    {/* Bottom Poster Typography */}
                    <div className="space-y-2">
                      <h2 className="font-display text-xl font-bold text-[#F5F5F4] leading-tight line-clamp-2 break-words">
                        {name.trim() || "Untitled Flash Drop"}
                      </h2>
                      <div className="space-y-1 text-xs text-[#A1A1AA]">
                        <div className="flex items-center gap-1.5 truncate">
                          <MapPin size={12} className="text-[#D9FF00] shrink-0" />
                          <span className="truncate">{venue.trim() || "Venue TBD"}</span>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono-tabular">
                          <Calendar size={12} className="text-[#71717A] shrink-0" />
                          <span>
                            {previewStartsAt ? formatDateShort(previewStartsAt) : "Schedule TBD"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </EventPoster>

                {/* Card Inventory & CTA Footer */}
                <div className="p-4 bg-[#09090B] border-t border-white/10 space-y-3">
                  <InventoryBar
                    available={previewInventory}
                    total={previewInventory}
                    showLabel={false}
                    height={3}
                  />
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular">
                    <span className="text-[#F5F5F4] font-semibold">
                      {previewInventory.toLocaleString("en-US")} left
                    </span>
                    <span className="px-2.5 py-1 rounded bg-[#D9FF00] text-[#09090B] font-semibold shrink-0">
                      Join Queue →
                    </span>
                  </div>
                </div>
              </TiltCard>
            </aside>
          </div>
        </div>
      </main>

      {/* Mobile sticky bottom step dock */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#09090B]/95 backdrop-blur-xl border-t border-white/10 px-4 py-3 pb-safe">
        <div className="flex items-center gap-2.5">
          {step > 1 && (
            <TactileButton
              variant="secondary"
              size="md"
              onClick={() => goToStep((step - 1) as 1 | 2)}
            >
              <ArrowLeft size={16} />
              Back
            </TactileButton>
          )}
          <TactileButton
            variant={step === 3 && publishImmediately ? "electric" : "acid"}
            size="md"
            loading={primaryMobileAction.loading}
            disabled={primaryMobileAction.disabled}
            onClick={primaryMobileAction.onClick}
            className="flex-1"
          >
            {primaryMobileAction.label}
            {step < 3 ? <ArrowRight size={16} /> : <Check size={16} />}
          </TactileButton>
        </div>
      </div>
    </div>
  );
}

function ReviewRow({
  label,
  value,
  mono,
  highlight,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 text-sm">
      <span className="text-[#71717A]">{label}</span>
      <span
        className={cn(
          "text-right truncate",
          highlight ? "text-[#10B981] font-bold" : "text-[#F5F5F4] font-medium",
          mono && "font-mono-tabular"
        )}
      >
        {value}
      </span>
    </div>
  );
}
