"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import QRCode from "qrcode";
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
} from "framer-motion";
import {
  Calendar,
  Compass,
  Download,
  MapPin,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useFeedback } from "@/lib/feedback";
import { cn, formatDate, formatPrice } from "@/lib/utils";
import { SPRING_SNAPPY, useReducedMotionSafe } from "./presets";

export interface HolographicTicketPassProps {
  orderId: string;
  orderRef: string;
  eventName: string;
  venue?: string;
  startsAt?: string;
  holderName?: string;
  holderEmail?: string;
  pricePaise?: number;
  status?: string;
  qrValue?: string;
  className?: string;
  onDownload?: () => void;
}

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<"granted" | "denied">;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

const subscribeNoop = () => () => {};

function getGyroPermissionRequiredSnapshot(): boolean {
  if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
    return false;
  }
  const DevOrient =
    window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
  return typeof DevOrient?.requestPermission === "function";
}

function getTouchDeviceSnapshot(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

export function HolographicTicketPass({
  orderId,
  orderRef,
  eventName,
  venue,
  startsAt,
  holderName,
  holderEmail,
  pricePaise = 0,
  status = "CONFIRMED",
  qrValue,
  className,
  onDownload,
}: HolographicTicketPassProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const qrCanvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotionSafe();
  const { playTap, playConfirm } = useFeedback();

  const needsGyroPermission = useSyncExternalStore(
    subscribeNoop,
    getGyroPermissionRequiredSnapshot,
    () => false
  );
  const isTouchDevice = useSyncExternalStore(
    subscribeNoop,
    getTouchDeviceSnapshot,
    () => false
  );

  const [gyroPermissionStatus, setGyroPermissionStatus] = useState<
    "idle" | "granted" | "denied"
  >("idle");
  const [downloading, setDownloading] = useState(false);

  const gyroActive =
    !reducedMotion &&
    (gyroPermissionStatus === "granted" ||
      (!needsGyroPermission && isTouchDevice));

  const payload = qrValue || `FLASHGATE:${orderId}:${orderRef}`;

  const rawRotateX = useMotionValue(0);
  const rawRotateY = useMotionValue(0);
  const rawSheenX = useMotionValue(50);
  const rawSheenY = useMotionValue(35);
  const rawFoilOpacity = useMotionValue(0.28);

  const rotateX = useSpring(rawRotateX, SPRING_SNAPPY);
  const rotateY = useSpring(rawRotateY, SPRING_SNAPPY);
  const sheenX = useSpring(rawSheenX, SPRING_SNAPPY);
  const sheenY = useSpring(rawSheenY, SPRING_SNAPPY);
  const foilOpacity = useSpring(rawFoilOpacity, SPRING_SNAPPY);

  const holographicSheen = useMotionTemplate`
    radial-gradient(
      340px circle at ${sheenX}% ${sheenY}%,
      rgba(255, 255, 255, 0.24) 0%,
      rgba(74, 222, 128, 0.16) 28%,
      rgba(124, 58, 237, 0.14) 52%,
      rgba(56, 189, 248, 0.1) 70%,
      transparent 85%
    )
  `;

  const foilAngle = useMotionTemplate`linear-gradient(
    calc(115deg + (${sheenX} * 0.45deg)),
    rgba(74, 222, 128, 0.08) 0%,
    rgba(56, 189, 248, 0.12) 25%,
    rgba(168, 85, 247, 0.14) 50%,
    rgba(250, 204, 21, 0.08) 75%,
    rgba(74, 222, 128, 0.1) 100%
  )`;

  useEffect(() => {
    const canvas = qrCanvasRef.current;
    if (!canvas) return;
    QRCode.toCanvas(
      canvas,
      payload,
      {
        width: 192,
        margin: 1,
        errorCorrectionLevel: "M",
        color: {
          dark: "#09090B",
          light: "#FFFFFF",
        },
      },
      () => {
        // Rendered
      }
    );
  }, [payload]);

  const attachGyroListener = useCallback(() => {
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      return () => {};
    }
    const handleOrientation = (e: DeviceOrientationEvent) => {
      if (e.gamma === null || e.beta === null) return;
      const rx = clamp(((e.beta - 45) / 45) * 11, -11, 11);
      const ry = clamp((e.gamma / 45) * 11, -11, 11);
      rawRotateX.set(-rx);
      rawRotateY.set(ry);
      rawSheenX.set(clamp(50 + ry * 3.5, 10, 90));
      rawSheenY.set(clamp(50 + rx * 3.5, 10, 90));
      rawFoilOpacity.set(0.45);
    };
    window.addEventListener("deviceorientation", handleOrientation, {
      passive: true,
    });
    return () => {
      window.removeEventListener("deviceorientation", handleOrientation);
    };
  }, [rawFoilOpacity, rawRotateX, rawRotateY, rawSheenX, rawSheenY]);

  useEffect(() => {
    if (!gyroActive) return;
    return attachGyroListener();
  }, [gyroActive, attachGyroListener]);

  const handleRequestGyro = async () => {
    playTap();
    if (typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      return;
    }
    const DevOrient =
      window.DeviceOrientationEvent as unknown as DeviceOrientationEventWithPermission;
    if (typeof DevOrient?.requestPermission === "function") {
      try {
        const permission = await DevOrient.requestPermission();
        setGyroPermissionStatus(permission === "granted" ? "granted" : "denied");
      } catch {
        setGyroPermissionStatus("denied");
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion || e.pointerType === "touch") return;
    const rect = cardRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;

    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const nx = (px - 50) / 50;
    const ny = (py - 50) / 50;

    rawRotateX.set(-ny * 10);
    rawRotateY.set(nx * 10);
    rawSheenX.set(px);
    rawSheenY.set(py);
    rawFoilOpacity.set(0.55);
  };

  const handlePointerLeave = () => {
    if (gyroActive) return;
    rawRotateX.set(0);
    rawRotateY.set(0);
    rawSheenX.set(50);
    rawSheenY.set(35);
    rawFoilOpacity.set(0.28);
  };

  const handleDownloadPass = async () => {
    if (downloading) return;
    setDownloading(true);
    playConfirm();

    try {
      const width = 760;
      const height = 1080;
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#09090B";
      ctx.fillRect(0, 0, width, height);

      ctx.fillStyle = "#111114";
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(36, 36, width - 72, height - 72, 28);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#4ADE80";
      ctx.fillRect(72, 72, width - 144, 6);

      ctx.fillStyle = "#F4F4F5";
      ctx.font = "700 32px system-ui, -apple-system, sans-serif";
      ctx.fillText("FlashGate", 72, 134);

      ctx.fillStyle = "#4ADE80";
      ctx.font = "600 18px monospace";
      ctx.fillText(status.toUpperCase(), width - 210, 132);

      ctx.fillStyle = "#F4F4F5";
      ctx.font = "700 36px system-ui, -apple-system, sans-serif";
      ctx.fillText(eventName.slice(0, 28), 72, 210);

      ctx.fillStyle = "#A1A1AA";
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      if (startsAt) ctx.fillText(formatDate(startsAt), 72, 260);
      if (venue) ctx.fillText(venue.slice(0, 40), 72, 298);

      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.setLineDash([8, 8]);
      ctx.beginPath();
      ctx.moveTo(72, 344);
      ctx.lineTo(width - 72, 344);
      ctx.stroke();
      ctx.setLineDash([]);

      const qrSize = 360;
      const qrX = (width - qrSize) / 2;
      const qrY = 394;
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.roundRect(qrX - 24, qrY - 24, qrSize + 48, qrSize + 48, 22);
      ctx.fill();

      const qrOffscreen = document.createElement("canvas");
      await QRCode.toCanvas(qrOffscreen, payload, {
        width: qrSize,
        margin: 1,
        color: { dark: "#09090B", light: "#FFFFFF" },
      });
      ctx.drawImage(qrOffscreen, qrX, qrY, qrSize, qrSize);

      const metaY = 850;
      ctx.fillStyle = "#71717A";
      ctx.font = "600 16px monospace";
      ctx.fillText("ORDER REF", 72, metaY);
      ctx.fillText("HOLDER", 72, metaY + 76);
      ctx.fillText("ADMISSION", width - 270, metaY);

      ctx.fillStyle = "#F4F4F5";
      ctx.font = "600 24px monospace";
      ctx.fillText(orderRef, 72, metaY + 32);
      ctx.fillText(formatPrice(pricePaise), width - 270, metaY + 32);
      ctx.font = "500 22px system-ui, -apple-system, sans-serif";
      ctx.fillText(
        (holderName || holderEmail || "Verified Buyer").slice(0, 34),
        72,
        metaY + 108
      );

      const link = document.createElement("a");
      link.download = `flashgate-ticket-${orderRef}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
      onDownload?.();
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className={cn("w-full max-w-[420px] mx-auto", className)}>
      <div style={{ perspective: 1200 }}>
        <motion.div
          ref={cardRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={handlePointerLeave}
          style={{
            rotateX: reducedMotion ? 0 : rotateX,
            rotateY: reducedMotion ? 0 : rotateY,
            transformStyle: "preserve-3d",
            willChange: reducedMotion ? undefined : "transform",
          }}
          className="relative overflow-hidden rounded-2xl bg-[#111114] border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.65)]"
        >
          {!reducedMotion && (
            <>
              <motion.div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-20 mix-blend-screen"
                style={{
                  background: foilAngle,
                  opacity: foilOpacity,
                }}
              />
              <motion.div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 z-20"
                style={{
                  background: holographicSheen,
                  opacity: foilOpacity,
                }}
              />
            </>
          )}

          <div className="h-1 w-full bg-gradient-to-r from-[#4ADE80]/80 via-[#4ADE80] to-[#7C3AED]/80" />

          <div className="relative z-10 px-6 pt-5 pb-4 flex items-center justify-between border-b border-white/[0.06]">
            <div className="flex items-center gap-2">
              <span className="font-display font-bold text-base tracking-tight text-[#F5F5F4]">
                Flash<span className="text-[#D9FF00]">Gate</span>
              </span>
              <span className="text-[10px] mono uppercase tracking-widest text-[#71717A] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/[0.06]">
                PASS
              </span>
            </div>

            <div className="flex items-center gap-2">
              {needsGyroPermission && gyroPermissionStatus === "idle" && (
                <button
                  type="button"
                  onClick={handleRequestGyro}
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.1] text-[#A1A1AA] transition-colors cursor-pointer"
                >
                  <Compass size={12} className="text-[#4ADE80]" />
                  3D Gyro
                </button>
              )}
              <span className="badge badge-confirmed">
                <span className="live-dot" style={{ width: 5, height: 5 }} />
                {status}
              </span>
            </div>
          </div>

          <div className="relative z-10 px-6 py-7 flex flex-col items-center">
            <div className="relative p-3.5 rounded-xl bg-white shadow-[0_10px_32px_rgba(0,0,0,0.45)]">
              <span className="absolute -top-1.5 -left-1.5 w-3 h-3 border-t-2 border-l-2 border-[#4ADE80]/80 rounded-tl-sm" />
              <span className="absolute -top-1.5 -right-1.5 w-3 h-3 border-t-2 border-r-2 border-[#4ADE80]/80 rounded-tr-sm" />
              <span className="absolute -bottom-1.5 -left-1.5 w-3 h-3 border-b-2 border-l-2 border-[#4ADE80]/80 rounded-bl-sm" />
              <span className="absolute -bottom-1.5 -right-1.5 w-3 h-3 border-b-2 border-r-2 border-[#4ADE80]/80 rounded-br-sm" />

              <canvas
                ref={qrCanvasRef}
                aria-label={`QR Code for ticket ${orderRef}`}
                className="block w-[184px] h-[184px]"
              />
            </div>

            <div className="mt-3.5 flex items-center gap-1.5 text-[11px] mono uppercase tracking-wider text-[#A1A1AA]">
              <ShieldCheck size={13} className="text-[#4ADE80]" />
              <span>Cryptographic Gate Token</span>
            </div>
          </div>

          <div className="relative z-10 flex items-center">
            <div className="w-3.5 h-7 rounded-r-full bg-[#09090B] border-y border-r border-white/[0.12] -ml-px" />
            <div className="flex-1 border-t border-dashed border-white/[0.16] mx-2" />
            <div className="w-3.5 h-7 rounded-l-full bg-[#09090B] border-y border-l border-white/[0.12] -mr-px" />
          </div>

          <div className="relative z-10 px-6 pt-5 pb-6 space-y-4">
            <div>
              <div className="flex items-center gap-1.5 text-[10px] mono uppercase tracking-widest text-[#71717A] mb-1">
                <Sparkles size={11} className="text-[#4ADE80]" />
                <span>Verified Admission</span>
              </div>
              <h2 className="font-display text-xl font-bold text-[#F5F5F4] leading-snug">
                {eventName}
              </h2>
            </div>

            <div className="space-y-2 text-[13px] text-[#A1A1AA]">
              {startsAt && (
                <div className="flex items-center gap-2.5">
                  <Calendar size={14} className="text-[#71717A] shrink-0" />
                  <span>{formatDate(startsAt)}</span>
                </div>
              )}
              {venue && (
                <div className="flex items-center gap-2.5">
                  <MapPin size={14} className="text-[#71717A] shrink-0" />
                  <span>{venue}</span>
                </div>
              )}
            </div>

            <div className="h-px bg-white/[0.08]" />

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[10px] uppercase tracking-wider text-[#71717A] mb-0.5">
                  Order Ref
                </div>
                <div className="mono font-semibold text-[#F4F4F5] text-[13px]">
                  {orderRef}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-[#71717A] mb-0.5">
                  Tier / Price
                </div>
                <div className="mono font-semibold text-[#4ADE80] text-[13px]">
                  GA · {formatPrice(pricePaise)}
                </div>
              </div>
              {(holderName || holderEmail) && (
                <div className="col-span-2 pt-1">
                  <div className="text-[10px] uppercase tracking-wider text-[#71717A] mb-0.5">
                    Pass Holder
                  </div>
                  <div className="text-[13px] font-medium text-[#F4F4F5] truncate">
                    {holderName || holderEmail}
                  </div>
                </div>
              )}
            </div>
          </div>
        </motion.div>
      </div>

      <motion.button
        type="button"
        onClick={handleDownloadPass}
        disabled={downloading}
        whileTap={reducedMotion ? undefined : { scale: 0.98 }}
        transition={SPRING_SNAPPY}
        className="mt-4 w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#18181D] hover:bg-[#1F1F26] border border-white/[0.12] hover:border-white/[0.2] text-[#F4F4F5] text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
      >
        <Download size={15} className="text-[#4ADE80]" />
        {downloading ? "Exporting Pass PNG..." : "Save Ticket Pass (PNG)"}
      </motion.button>
    </div>
  );
}
