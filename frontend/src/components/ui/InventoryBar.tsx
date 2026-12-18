"use client";

import { motion } from "framer-motion";
import { inventoryBarColor, soldPercent } from "@/lib/utils";
import { RollingNumber } from "@/components/motion/RollingNumber";
import { SPRING_SMOOTH, useReducedMotionSafe } from "@/components/motion/presets";

interface InventoryBarProps {
  available: number;
  total: number;
  showLabel?: boolean;
  height?: number;
}

export default function InventoryBar({
  available,
  total,
  showLabel = true,
  height = 2,
}: InventoryBarProps) {
  const reducedMotion = useReducedMotionSafe();
  const remaining = Math.max(0, available);
  const sold = Math.max(0, total - remaining);
  const pct = soldPercent(remaining, total);
  const color = inventoryBarColor(remaining, total);
  const barHeight = Math.max(2, Math.min(height, 4));

  return (
    <div>
      {showLabel && (
        <div className="flex justify-between items-baseline mb-1.5">
          <span className="text-xs font-semibold text-[#F5F5F4] font-mono-tabular inline-flex items-center gap-1.5">
            <RollingNumber value={remaining} />
            <span className="text-[#71717A] font-normal">left</span>
          </span>
          <span className="text-[11px] text-[#71717A] font-mono-tabular">
            <RollingNumber value={pct} suffix="% claimed" />
          </span>
        </div>
      )}

      <div
        className="w-full relative overflow-hidden bg-white/[0.08]"
        style={{
          height: barHeight,
          borderRadius: 1,
        }}
      >
        <motion.div
          animate={{ width: `${pct}%`, backgroundColor: color }}
          initial={false}
          transition={
            reducedMotion
              ? { duration: 0 }
              : {
                  width: SPRING_SMOOTH,
                  backgroundColor: { duration: 0.35 },
                }
          }
          className="h-full absolute left-0 top-0"
          style={{
            borderRadius: 1,
          }}
        />
      </div>

      {showLabel && (
        <div className="mt-1.5 text-[11px] text-[#71717A] font-mono-tabular">
          {sold.toLocaleString("en-US")} / {total.toLocaleString("en-US")} claimed
        </div>
      )}
    </div>
  );
}