"use client";

import { useRef, type CSSProperties, type ReactNode } from "react";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from "framer-motion";
import { cn } from "@/lib/utils";
import { SPRING_SNAPPY, useReducedMotionSafe } from "./presets";

export interface TiltCardProps {
  children: ReactNode;
  className?: string;
  style?: CSSProperties;
  maxTilt?: number;
  spotlightColor?: string;
  onClick?: () => void;
  disabled?: boolean;
}

export function TiltCard({
  children,
  className,
  style,
  maxTilt = 2.5,
  spotlightColor = "rgba(217, 255, 0, 0.075)",
  onClick,
  disabled = false,
}: TiltCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotionSafe();

  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const pointerX = useMotionValue(50);
  const pointerY = useMotionValue(50);
  const glowOpacity = useMotionValue(0);

  const rotateX = useSpring(rawRotateX, SPRING_SNAPPY);
  const rotateY = useSpring(rawRotateY, SPRING_SNAPPY);
  const smoothGlow = useSpring(glowOpacity, SPRING_SNAPPY);

  const spotlight = useMotionTemplate`radial-gradient(360px circle at ${pointerX}% ${pointerY}%, ${spotlightColor}, transparent 68%)`;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || disabled || e.pointerType === "touch") return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;

    pointerX.set(px);
    pointerY.set(py);

    const nx = (px - 50) / 50; // -1..1
    const ny = (py - 50) / 50; // -1..1
    rawRotateX.set(-ny * maxTilt);
    rawRotateY.set(nx * maxTilt);
    glowOpacity.set(1);
  };

  const handlePointerLeave = () => {
    rawRotateX.set(0);
    rawRotateY.set(0);
    glowOpacity.set(0);
  };

  return (
    <div style={{ perspective: 1000 }} className="w-full">
      <motion.div
        ref={cardRef}
        onClick={disabled ? undefined : onClick}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        whileTap={reducedMotion || disabled ? undefined : { scale: 0.985 }}
        transition={SPRING_SNAPPY}
        style={{
          ...style,
          rotateX: reducedMotion ? 0 : rotateX,
          rotateY: reducedMotion ? 0 : rotateY,
          transformStyle: "preserve-3d",
          willChange: reducedMotion ? undefined : "transform",
        }}
        className={cn(
          "relative overflow-hidden rounded-[12px] bg-[#111114] border border-white/10 transition-colors duration-150 hover:border-white/20",
          onClick && !disabled && "cursor-pointer",
          className
        )}
      >
        {/* Radial pointer spotlight layer */}
        {!reducedMotion && (
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10 rounded-[inherit]"
            style={{
              background: spotlight,
              opacity: smoothGlow,
            }}
          />
        )}

        <div className="relative z-20">{children}</div>
      </motion.div>
    </div>
  );
}
