"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { motion } from "framer-motion";
import {
  Compass,
  LayoutDashboard,
  LogOut,
  Ticket,
  User,
  Volume2,
  VolumeX,
  Zap,
  ChevronRight,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { ordersAPI, type Order } from "@/lib/api";
import { cn, formatDateShort, formatPrice, statusBadgeClass } from "@/lib/utils";
import { BottomSheet } from "@/components/motion/BottomSheet";
import { SPRING_SNAPPY, useReducedMotionSafe } from "@/components/motion/presets";

function shouldHideBottomBar(pathname: string): boolean {
  if (!pathname) return false;
  if (pathname.startsWith("/auth")) return true;
  if (pathname.startsWith("/org")) return true;
  if (/^\/e\/[^/]+\/(queue|checkout)(?:\/|$)/.test(pathname)) return true;
  return false;
}

export default function BottomTabBar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { playTap, soundEnabled, toggleSound } = useFeedback();
  const reducedMotion = useReducedMotionSafe();

  const [ticketsSheetOpen, setTicketsSheetOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  const loadOrders = useCallback(async () => {
    if (!user) return;
    setOrdersLoading(true);
    try {
      const res = await ordersAPI.list();
      setOrders(Array.isArray(res.data) ? res.data : []);
    } catch {
      setOrders([]);
    } finally {
      setOrdersLoading(false);
    }
  }, [user]);

  const hidden = shouldHideBottomBar(pathname);
  if (hidden) return null;

  const isDiscoverActive =
    pathname === "/" ||
    pathname.startsWith("/events") ||
    (pathname.startsWith("/e/") && !pathname.includes("/queue") && !pathname.includes("/checkout"));
  const isTicketsActive = ticketsSheetOpen || pathname.startsWith("/orders");
  const isHostActive = pathname.startsWith("/org");
  const isAccountActive = accountSheetOpen;

  const handleTabClick = (tab: "discover" | "tickets" | "host" | "account") => {
    playTap();
    if (tab === "discover") {
      router.push("/events");
    } else if (tab === "tickets") {
      setTicketsSheetOpen(true);
      if (user) {
        void loadOrders();
      }
    } else if (tab === "host") {
      router.push(user?.role === "organizer" ? "/org/dashboard" : "/org/auth/login");
    } else if (tab === "account") {
      if (user) {
        setAccountSheetOpen(true);
      } else {
        router.push("/auth/login");
      }
    }
  };

  const tabs = [
    {
      id: "discover" as const,
      label: "Discover",
      icon: Compass,
      active: isDiscoverActive && !ticketsSheetOpen && !accountSheetOpen,
    },
    {
      id: "tickets" as const,
      label: "Tickets",
      icon: Ticket,
      active: isTicketsActive,
    },
    {
      id: "host" as const,
      label: "Host",
      icon: Zap,
      active: isHostActive,
    },
    {
      id: "account" as const,
      label: "Account",
      icon: User,
      active: isAccountActive,
    },
  ];

  return (
    <>
      <div className="h-[72px] md:hidden" aria-hidden="true" />

      <nav
        aria-label="Primary mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#09090B]/90 backdrop-blur-xl border-t border-white/10 pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 items-center px-2 pt-1.5 pb-1.5">
          {tabs.map(({ id, label, icon: Icon, active }) => (
            <button
              key={id}
              type="button"
              onClick={() => handleTabClick(id)}
              className={cn(
                "relative flex flex-col items-center justify-center gap-1 min-h-[48px] min-w-[44px] rounded-xl transition-colors cursor-pointer bg-transparent border-none",
                active ? "text-[#D9FF00]" : "text-[#71717A] hover:text-[#A1A1AA]"
              )}
            >
              {active && (
                <motion.span
                  layoutId="bottom-tab-indicator"
                  transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                  className="absolute -top-1.5 w-8 h-[2px] rounded-full bg-[#D9FF00]"
                />
              )}
              <Icon size={19} strokeWidth={active ? 2.25 : 1.8} />
              <span className="text-[10px] font-medium tracking-wide">
                {label}
              </span>
            </button>
          ))}
        </div>
      </nav>

      <BottomSheet
        open={ticketsSheetOpen}
        onClose={() => setTicketsSheetOpen(false)}
        title="Your Ticket Wallet"
        description={
          user
            ? `Passes linked to ${user.email}`
            : "Sign in to view your confirmed event passes"
        }
      >
        {!user ? (
          <div className="py-4 space-y-4">
            <p className="text-sm text-[#A1A1AA]">
              Sign in with your buyer account to access cryptographic QR passes and active holds.
            </p>
            <div className="flex flex-col gap-2.5">
              <Link
                href="/auth/login"
                onClick={() => {
                  playTap();
                  setTicketsSheetOpen(false);
                }}
                className="btn-primary w-full justify-center"
              >
                Sign in to view tickets
              </Link>
              <Link
                href="/events"
                onClick={() => {
                  playTap();
                  setTicketsSheetOpen(false);
                }}
                className="btn-secondary w-full justify-center"
              >
                Explore live drops
              </Link>
            </div>
          </div>
        ) : ordersLoading ? (
          <div className="space-y-3 py-2">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="h-20 rounded-xl bg-white/[0.04] border border-white/[0.06] animate-pulse"
              />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="py-6 text-center space-y-3">
            <p className="text-sm text-[#A1A1AA]">No tickets reserved yet.</p>
            <Link
              href="/events"
              onClick={() => {
                playTap();
                setTicketsSheetOpen(false);
              }}
              className="btn-primary inline-flex"
            >
              Browse live events
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            {orders.map((order) => {
              const isConfirmed = order.status === "CONFIRMED";
              const href = isConfirmed ? `/orders/${order.id}/confirmed` : "/orders";
              return (
                <Link
                  key={order.id}
                  href={href}
                  onClick={() => {
                    playTap();
                    setTicketsSheetOpen(false);
                  }}
                  className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-[#18181D] border border-white/10 hover:border-white/20 no-underline transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className={cn("badge", statusBadgeClass(order.status))}>
                        {order.status}
                      </span>
                      <span className="text-[11px] font-mono text-[#71717A]">
                        {order.order_ref}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-[#F5F5F4] truncate">
                      {order.event_name || "FlashGate Event"}
                    </div>
                    <div className="text-xs text-[#A1A1AA] mt-0.5">
                      {order.event_starts_at
                        ? formatDateShort(order.event_starts_at)
                        : formatPrice(order.price_paise || 0)}
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-[#71717A] shrink-0" />
                </Link>
              );
            })}
            <Link
              href="/orders"
              onClick={() => {
                playTap();
                setTicketsSheetOpen(false);
              }}
              className="btn-secondary w-full justify-center text-xs mt-1"
            >
              Open Full Ticket Wallet →
            </Link>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={accountSheetOpen}
        onClose={() => setAccountSheetOpen(false)}
        title="Account"
        description={user?.email}
      >
        {user && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3.5 rounded-xl bg-[#18181D] border border-white/[0.08]">
              <div
                className={cn(
                  "w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold text-white shrink-0",
                  user.role === "organizer" ? "bg-[#7C3AED]" : "bg-[#2563EB]"
                )}
              >
                {(user.name || user.email)[0].toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-[#F4F4F5] truncate">
                  {user.name || "FlashGate Member"}
                </div>
                <div className="text-xs mono text-[#71717A] truncate">
                  {user.email}
                </div>
              </div>
              <span
                className={cn(
                  "text-[10px] mono uppercase tracking-wider px-2 py-0.5 rounded border",
                  user.role === "organizer"
                    ? "text-[#C4B5FD] bg-[#7C3AED]/15 border-[#7C3AED]/30"
                    : "text-[#4ADE80] bg-[#4ADE80]/10 border-[#4ADE80]/25"
                )}
              >
                {user.role}
              </span>
            </div>

            <button
              type="button"
              onClick={toggleSound}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[#18181D] border border-white/[0.08] flex items-center justify-between text-sm text-[#F4F4F5] cursor-pointer"
            >
              <span className="inline-flex items-center gap-2.5">
                {soundEnabled ? (
                  <Volume2 size={16} className="text-[#4ADE80]" />
                ) : (
                  <VolumeX size={16} className="text-[#71717A]" />
                )}
                Tactile Sound & Haptics
              </span>
              <span className="mono text-xs text-[#A1A1AA]">
                {soundEnabled ? "ON" : "MUTED"}
              </span>
            </button>

            {user.role === "organizer" && (
              <Link
                href="/org/dashboard"
                onClick={() => {
                  playTap();
                  setAccountSheetOpen(false);
                }}
                className="w-full min-h-[48px] px-4 rounded-xl bg-[#7C3AED]/15 border border-[#7C3AED]/30 flex items-center justify-between text-sm font-medium text-[#E9D5FF] no-underline"
              >
                <span className="inline-flex items-center gap-2.5">
                  <LayoutDashboard size={16} className="text-[#A78BFA]" />
                  Open Organizer Console
                </span>
                <ChevronRight size={16} />
              </Link>
            )}

            <button
              type="button"
              onClick={() => {
                playTap();
                logout();
                setAccountSheetOpen(false);
                router.push("/");
              }}
              className="btn-danger w-full justify-center"
            >
              <LogOut size={16} />
              Sign out
            </button>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
