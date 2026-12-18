"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export const POSTER_PRESETS = [
  "/posters/warehouse-night.svg",
  "/posters/synth-stage.svg",
  "/posters/underground-sound.svg",
  "/posters/midnight-drop.svg",
] as const;

export interface EventPosterProps {
  bannerUrl?: string | null;
  title: string;
  slug: string;
  venue?: string;
  aspect?: "portrait" | "wide" | "square";
  className?: string;
  children?: ReactNode;
}

const ASPECT_CLASSES: Record<NonNullable<EventPosterProps["aspect"]>, string> = {
  portrait: "aspect-[4/5]",
  wide: "aspect-[16/10]",
  square: "aspect-square",
};

export function getPresetPosterForSlug(slug: string): string {
  let hash = 0;
  for (let i = 0; i < slug.length; i += 1) {
    hash = (hash * 31 + slug.charCodeAt(i)) >>> 0;
  }
  return POSTER_PRESETS[hash % POSTER_PRESETS.length];
}

export function EventPoster({
  bannerUrl,
  title,
  slug,
  venue,
  aspect = "portrait",
  className,
  children,
}: EventPosterProps) {
  const fallbackSrc = getPresetPosterForSlug(slug || title || "flashgate");
  const trimmedBanner = bannerUrl?.trim();
  const [failedBanner, setFailedBanner] = useState<string | null>(null);

  const useBanner = Boolean(trimmedBanner && failedBanner !== trimmedBanner);
  const src = useBanner ? (trimmedBanner as string) : fallbackSrc;
  const usingFallbackPreset = !useBanner;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden bg-[#050506] select-none",
        ASPECT_CLASSES[aspect],
        className
      )}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={title ? `${title} poster` : "Event poster"}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (useBanner && trimmedBanner) {
            setFailedBanner(trimmedBanner);
          }
        }}
        className="absolute inset-0 h-full w-full object-cover object-center"
      />

      {/* Subtle Swiss poster caption watermark when rendering a bundled fallback */}
      {usingFallbackPreset && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-4 top-4 flex items-center justify-between gap-2 text-[10px] font-mono uppercase tracking-[0.14em] text-[#F5F5F4]/45"
        >
          <span className="truncate">{venue || "FLASHGATE DROP"}</span>
          <span className="shrink-0">/{slug.slice(0, 14) || "live"}</span>
        </div>
      )}

      {/* Nocturnal bottom contrast scrim so overlaid copy stays sharp */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "linear-gradient(to top, rgba(5,5,6,0.96) 0%, rgba(5,5,6,0.68) 38%, rgba(5,5,6,0.18) 68%, rgba(5,5,6,0.08) 100%)",
        }}
      />

      {children && <div className="relative z-10 h-full w-full">{children}</div>}
    </div>
  );
}

export default EventPoster;
