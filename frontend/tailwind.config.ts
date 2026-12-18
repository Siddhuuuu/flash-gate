import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      // ── PRD §15 Color Palette ──────────────────────────────────────────────
      colors: {
        bg: "#08080D",
        surface: "#0F0F17",
        "surface-raised": "#181824",
        "border-subtle": "#22222E",
        "border-default": "#2E2E3F",
        "text-primary": "#EDEDF5",
        "text-secondary": "#9090AA",
        "text-muted": "#55556A",
        // Functional
        green: {
          DEFAULT: "#16A34A",
          50: "#f0fdf4",
          500: "#22c55e",
          600: "#16A34A",
        },
        red: {
          DEFAULT: "#DC2626",
          600: "#DC2626",
        },
        amber: {
          DEFAULT: "#D97706",
          600: "#D97706",
        },
        blue: {
          DEFAULT: "#2563EB",
          600: "#2563EB",
        },
        purple: {
          DEFAULT: "#7C3AED",
          600: "#7C3AED",
        },
        // THE one accent — queue position ONLY
        electric: "#4ADE80",
      },
      // ── Typography ────────────────────────────────────────────────────────
      fontFamily: {
        display: ["Sora", "Cal Sans", "system-ui", "sans-serif"],
        body: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      fontSize: {
        xs: ["11px", { lineHeight: "1.4" }],
        sm: ["13px", { lineHeight: "1.5" }],
        base: ["15px", { lineHeight: "1.6" }],
        lg: ["18px", { lineHeight: "1.4" }],
        xl: ["24px", { lineHeight: "1.2" }],
        "2xl": ["36px", { lineHeight: "1.1" }],
        "3xl": ["56px", { lineHeight: "1.0" }],
        "4xl": ["80px", { lineHeight: "1.0" }],
      },
      // ── Spacing: 4px base ─────────────────────────────────────────────────
      spacing: {
        "1": "4px",
        "2": "8px",
        "3": "12px",
        "4": "16px",
        "6": "24px",
        "8": "32px",
        "12": "48px",
        "16": "64px",
      },
      borderRadius: {
        DEFAULT: "6px",
        sm: "4px",
        md: "6px",
        lg: "8px",
        xl: "12px",
        full: "9999px",
      },
      maxWidth: {
        content: "1200px",
      },
      width: {
        sidebar: "260px",
      },
      // ── Animations ────────────────────────────────────────────────────────
      keyframes: {
        "live-pulse": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.3" },
        },
        "admission-flash": {
          "0%": { opacity: "0" },
          "10%": { opacity: "1" },
          "80%": { opacity: "1" },
          "100%": { opacity: "0" },
        },
        "count-flip": {
          "0%": { transform: "translateY(0)", opacity: "1" },
          "40%": { transform: "translateY(-100%)", opacity: "0" },
          "60%": { transform: "translateY(100%)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        "slide-in-up": {
          "0%": { transform: "translateY(8px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        "scale-in": {
          "0%": { transform: "scale(0.85)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
        "timer-shake": {
          "0%, 100%": { transform: "translateX(0)" },
          "20%": { transform: "translateX(-3px)" },
          "40%": { transform: "translateX(3px)" },
          "60%": { transform: "translateX(-2px)" },
          "80%": { transform: "translateX(2px)" },
        },
        "order-flash": {
          "0%": { backgroundColor: "rgba(74, 222, 128, 0.2)" },
          "100%": { backgroundColor: "transparent" },
        },
      },
      animation: {
        "live-pulse": "live-pulse 1.5s ease-in-out infinite",
        "admission-flash": "admission-flash 500ms ease-in-out",
        "count-flip": "count-flip 300ms cubic-bezier(0.22, 1, 0.36, 1)",
        "slide-in-up": "slide-in-up 300ms ease-out",
        "scale-in": "scale-in 400ms cubic-bezier(0.34, 1.56, 0.64, 1)",
        "timer-shake": "timer-shake 400ms ease-in-out",
        "order-flash": "order-flash 1500ms ease-out forwards",
      },
    },
  },
  plugins: [],
};

export default config;
