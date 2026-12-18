"use client";

import { type CSSProperties } from "react";
import { motion } from "framer-motion";
import { cn } from "@/lib/utils";
import { SPRING_SNAPPY, useReducedMotionSafe } from "./presets";

export interface RollingNumberProps {
  value: number | string;
  prefix?: string;
  suffix?: string;
  format?: (n: number) => string;
  className?: string;
  style?: CSSProperties;
}

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
const defaultFormatter = new Intl.NumberFormat("en-US");

function DigitSlot({
  digit,
  reducedMotion,
}: {
  digit: number;
  reducedMotion: boolean;
}) {
  return (
    <span
      aria-hidden="true"
      className="relative inline-block overflow-hidden align-top"
      style={{ height: "1.15em", lineHeight: "1.15em", width: "0.62em" }}
    >
      <motion.span
        initial={false}
        animate={{ y: `-${digit * 10}%` }}
        transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
        className="flex flex-col items-center will-change-transform"
      >
        {DIGITS.map((d) => (
          <span
            key={d}
            className="block text-center"
            style={{ height: "1.15em", lineHeight: "1.15em" }}
          >
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

export function RollingNumber({
  value,
  prefix = "",
  suffix = "",
  format,
  className,
  style,
}: RollingNumberProps) {
  const reducedMotion = useReducedMotionSafe();

  const formatted =
    typeof value === "number"
      ? format
        ? format(value)
        : defaultFormatter.format(value)
      : String(value);

  const fullText = `${prefix}${formatted}${suffix}`;
  const chars = Array.from(fullText);

  return (
    <span
      className={cn("inline-flex items-center mono tabular-nums", className)}
      style={style}
      aria-label={fullText}
    >
      <span className="sr-only">{fullText}</span>
      {chars.map((ch, idx) => {
        const code = ch.charCodeAt(0);
        const isDigit = code >= 48 && code <= 57;
        // Key from right keeps place-value alignment stable when digit count changes
        const posKey = `pos-${chars.length - idx}`;
        if (isDigit) {
          return (
            <DigitSlot
              key={posKey}
              digit={code - 48}
              reducedMotion={reducedMotion}
            />
          );
        }
        return (
          <span
            key={`${posKey}-ch`}
            aria-hidden="true"
            className="inline-block"
            style={{ height: "1.15em", lineHeight: "1.15em" }}
          >
            {ch === " " ? "\u00A0" : ch}
          </span>
        );
      })}
    </span>
  );
}
