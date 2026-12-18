"use client";

import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";

export interface TelemetryPoint {
  timeLabel: string;
  redis_available: number;
  postgres_available: number;
  queue_depth: number;
  pending_holds_count: number;
  confirmed_count: number;
}

interface SeriesConfig {
  key: "redis_available" | "queue_depth" | "pending_holds_count" | "confirmed_count";
  label: string;
  color: string;
  gradientId: string;
}

const SERIES: SeriesConfig[] = [
  {
    key: "redis_available",
    label: "Redis Available",
    color: "#F5F5F4",
    gradientId: "fg-grad-redis",
  },
  {
    key: "queue_depth",
    label: "Queue Depth",
    color: "#D9FF00",
    gradientId: "fg-grad-queue",
  },
  {
    key: "pending_holds_count",
    label: "Pending Holds",
    color: "#F59E0B",
    gradientId: "fg-grad-holds",
  },
  {
    key: "confirmed_count",
    label: "Confirmed Sales",
    color: "#10B981",
    gradientId: "fg-grad-confirmed",
  },
];

interface TooltipPayloadEntry {
  dataKey?: string | number;
  name?: string;
  value?: number | string;
  color?: string;
}

interface CustomTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: TooltipPayloadEntry[];
}

function WarRoomTooltip({ active, label, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg bg-[#09090B] border border-white/15 px-3.5 py-2.5 min-w-[196px]">
      <div className="text-[10px] font-mono-tabular uppercase tracking-[0.1em] text-[#71717A] pb-1.5 mb-1.5 border-b border-white/10">
        {String(label ?? "")}
      </div>
      <div className="space-y-1.5">
        {payload.map((entry) => (
          <div
            key={String(entry.dataKey ?? entry.name)}
            className="flex items-center justify-between gap-4 text-xs"
          >
            <span className="inline-flex items-center gap-1.5 text-[#A1A1AA]">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || "#F5F5F4" }}
              />
              {entry.name}
            </span>
            <span className="font-mono-tabular font-semibold text-[#F5F5F4]">
              {typeof entry.value === "number"
                ? entry.value.toLocaleString("en-US")
                : String(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function WarRoomChart({ data }: { data: TelemetryPoint[] }) {
  const { playTap } = useFeedback();
  const [visibleSeries, setVisibleSeries] = useState<Record<SeriesConfig["key"], boolean>>({
    redis_available: true,
    queue_depth: true,
    pending_holds_count: true,
    confirmed_count: true,
  });

  const toggleSeries = (key: SeriesConfig["key"]) => {
    playTap();
    setVisibleSeries((prev) => {
      const enabledCount = Object.values(prev).filter(Boolean).length;
      if (prev[key] && enabledCount === 1) return prev;
      return { ...prev, [key]: !prev[key] };
    });
  };

  return (
    <div className="space-y-3.5">
      {/* Interactive series toggles */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SERIES.map((s) => {
          const active = visibleSeries[s.key];
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => toggleSeries(s.key)}
              className={cn(
                "inline-flex items-center gap-1.5 min-h-[34px] px-2.5 rounded border text-[11px] font-mono-tabular cursor-pointer transition-colors",
                active
                  ? "bg-[#111114] border-white/15 text-[#F5F5F4]"
                  : "bg-transparent border-white/10 text-[#71717A] hover:text-[#A1A1AA]"
              )}
            >
              <span
                className="w-2 h-2 rounded-full transition-opacity"
                style={{
                  backgroundColor: s.color,
                  opacity: active ? 1 : 0.25,
                }}
              />
              {s.label}
            </button>
          );
        })}
      </div>

      {/* Chart viewport with explicit non-zero height */}
      <div className="w-full h-[260px]">
        {data.length === 0 ? (
          <div className="w-full h-full rounded-lg border border-dashed border-white/10 flex items-center justify-center text-xs font-mono-tabular text-[#71717A]">
            Collecting 2s telemetry snapshots...
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart
              data={data}
              margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
            >
              <defs>
                {SERIES.map((s) => (
                  <linearGradient
                    key={s.gradientId}
                    id={s.gradientId}
                    x1="0"
                    y1="0"
                    x2="0"
                    y2="1"
                  >
                    <stop offset="0%" stopColor={s.color} stopOpacity={0.14} />
                    <stop offset="100%" stopColor={s.color} stopOpacity={0.0} />
                  </linearGradient>
                ))}
              </defs>

              <CartesianGrid
                stroke="rgba(255, 255, 255, 0.08)"
                strokeWidth={1}
                vertical={false}
              />

              <XAxis
                dataKey="timeLabel"
                stroke="#52525B"
                tick={{
                  fill: "#71717A",
                  fontSize: 10,
                  fontFamily: "var(--font-mono), monospace",
                }}
                tickLine={false}
                axisLine={{ stroke: "rgba(255,255,255,0.10)" }}
                minTickGap={22}
              />

              <YAxis
                stroke="#52525B"
                allowDecimals={false}
                tick={{
                  fill: "#71717A",
                  fontSize: 10,
                  fontFamily: "var(--font-mono), monospace",
                }}
                tickLine={false}
                axisLine={false}
              />

              <Tooltip
                content={<WarRoomTooltip />}
                cursor={{ stroke: "rgba(255,255,255,0.20)", strokeWidth: 1 }}
              />

              {SERIES.map((s) =>
                visibleSeries[s.key] ? (
                  <Area
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.label}
                    stroke={s.color}
                    strokeWidth={1.75}
                    fill={`url(#${s.gradientId})`}
                    isAnimationActive={false}
                    dot={false}
                    activeDot={{ r: 3.5, strokeWidth: 0, fill: s.color }}
                  />
                ) : null
              )}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
