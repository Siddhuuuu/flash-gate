"use client";

import { useReducedMotion, type Transition, type Variants } from "framer-motion";

export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
};

export const SPRING_SMOOTH: Transition = {
  type: "spring",
  stiffness: 280,
  damping: 30,
};

export const FADE_UP: Variants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: SPRING_SMOOTH,
  },
};

export const STAGGER_CONTAINER: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
      delayChildren: 0.02,
    },
  },
};

export function useReducedMotionSafe(): boolean {
  const reduced = useReducedMotion();
  return Boolean(reduced);
}
