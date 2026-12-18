"use client";

import { forwardRef, type ReactNode } from "react";
import { motion, type HTMLMotionProps } from "framer-motion";
import { Loader2 } from "lucide-react";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { SPRING_SNAPPY, useReducedMotionSafe } from "./presets";

export interface TactileButtonProps
  extends Omit<HTMLMotionProps<"button">, "children"> {
  children: ReactNode;
  variant?: "primary" | "acid" | "secondary" | "violet" | "electric" | "danger" | "ghost";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  haptic?: "tap" | "confirm" | "none";
}

const variantStyles: Record<NonNullable<TactileButtonProps["variant"]>, string> = {
  acid:
    "bg-[#D9FF00] hover:bg-[#C5EA00] text-[#09090B] font-semibold border border-[#D9FF00]/45",
  primary:
    "bg-[#D9FF00] hover:bg-[#C5EA00] text-[#09090B] font-semibold border border-[#D9FF00]/45",
  secondary:
    "bg-white/[0.04] hover:bg-white/[0.08] text-[#F5F5F4] border border-white/10 hover:border-white/20",
  violet:
    "bg-[#7C3AED] hover:bg-[#6D28D9] text-white border border-white/15",
  electric:
    "bg-[#10B981] hover:bg-[#059669] text-[#09090B] font-semibold border border-[#10B981]/40",
  danger:
    "bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30",
  ghost:
    "bg-transparent hover:bg-white/[0.06] text-[#A1A1AA] hover:text-[#F5F5F4] border border-transparent",
};

const sizeStyles: Record<NonNullable<TactileButtonProps["size"]>, string> = {
  sm: "min-h-[44px] min-w-[44px] px-3.5 text-xs rounded-lg",
  md: "min-h-[44px] min-w-[44px] px-5 text-sm rounded-xl",
  lg: "min-h-[48px] min-w-[44px] px-6 text-[15px] rounded-xl",
};

export const TactileButton = forwardRef<HTMLButtonElement, TactileButtonProps>(
  function TactileButton(
    {
      children,
      variant = "primary",
      size = "md",
      loading = false,
      haptic = "tap",
      disabled,
      onClick,
      className,
      type = "button",
      ...props
    },
    ref
  ) {
    const reducedMotion = useReducedMotionSafe();
    const { playTap, playConfirm } = useFeedback();

    const isDisabled = Boolean(disabled || loading);

    const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
      if (isDisabled) return;
      if (haptic === "tap") playTap();
      else if (haptic === "confirm") playConfirm();
      onClick?.(e);
    };

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={isDisabled}
        onClick={handleClick}
        whileTap={isDisabled || reducedMotion ? undefined : { scale: 0.97 }}
        transition={SPRING_SNAPPY}
        className={cn(
          "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap transition-colors duration-150 select-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed",
          variantStyles[variant],
          sizeStyles[size],
          className
        )}
        {...props}
      >
        {loading && <Loader2 size={16} className="animate-spin shrink-0" />}
        {children}
      </motion.button>
    );
  }
);
