"use client";

import { type ReactNode } from "react";
import { RollingNumber } from "@/components/motion/RollingNumber";

interface MetricCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  accent?: "default" | "green" | "red" | "amber" | "purple" | "electric" | "acid";
  icon?: ReactNode;
  loading?: boolean;
}

const accentColors: Record<NonNullable<MetricCardProps["accent"]>, string> = {
  default: "#F5F5F4",
  green: "#10B981",
  red: "#EF4444",
  amber: "#F59E0B",
  purple: "#A78BFA",
  electric: "#10B981",
  acid: "#D9FF00",
};

export default function MetricCard({
  label,
  value,
  subtext,
  accent = "default",
  icon,
  loading = false,
}: MetricCardProps) {
  const color = accentColors[accent];

  return (
    <div className="relative bg-[#09090B] border border-white/10 rounded-lg px-4 py-4 md:px-5">
      <div className="flex justify-between items-start gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-mono font-semibold uppercase tracking-[0.1em] text-[#71717A]">
            {label}
          </div>
          {loading ? (
            <div className="h-[28px] w-20 bg-white/[0.06] rounded mt-2 animate-pulse" />
          ) : (
            <div
              className="font-mono-tabular text-2xl md:text-[28px] font-semibold leading-none mt-2"
              style={{ color }}
            >
              <RollingNumber value={value} />
            </div>
          )}
          {subtext && (
            <div className="text-[11px] text-[#71717A] mt-2 font-mono-tabular truncate">
              {subtext}
            </div>
          )}
        </div>
        {icon && (
          <div className="text-[#71717A] opacity-80 shrink-0 mt-0.5">{icon}</div>
        )}
      </div>
    </div>
  );
}