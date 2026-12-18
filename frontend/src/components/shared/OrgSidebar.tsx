"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings,
  Volume2,
  VolumeX,
  X,
  Zap,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { cn } from "@/lib/utils";
import { SPRING_SMOOTH, SPRING_SNAPPY, useReducedMotionSafe } from "@/components/motion/presets";

const navItems = [
  { href: "/org/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/org/events", label: "My Events", icon: Zap },
  { href: "/org/settings", label: "Settings", icon: Settings },
];

export default function OrgSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, logout } = useAuth();
  const { playTap, soundEnabled, toggleSound } = useFeedback();
  const reducedMotion = useReducedMotionSafe();
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    playTap();
    logout();
    setMobileOpen(false);
    router.push("/");
  };

  const sidebarBody = (isMobileDrawer: boolean) => (
    <div className="flex flex-col h-full bg-[#09090B] border-r border-white/10">
      {/* Brand header */}
      <div className="px-5 pt-5 pb-4 border-b border-white/10 flex items-center justify-between">
        <div>
          <Link
            href="/"
            onClick={() => {
              playTap();
              setMobileOpen(false);
            }}
            className="no-underline inline-flex items-center gap-2"
          >
            <span className="w-2 h-2 rounded-full bg-[#D9FF00]" />
            <span className="font-display font-bold text-lg tracking-tight text-[#F5F5F4]">
              Flash<span className="text-[#D9FF00]">Gate</span>
            </span>
          </Link>
          <div className="text-[10px] font-mono font-semibold tracking-[0.1em] uppercase text-[#A1A1AA] mt-1">
            Organizer Console
          </div>
        </div>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={() => {
              playTap();
              setMobileOpen(false);
            }}
            aria-label="Close navigation menu"
            className="min-w-[44px] min-h-[44px] -mr-2 inline-flex items-center justify-center rounded-lg text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.06] cursor-pointer"
          >
            <X size={18} />
          </button>
        )}
      </div>

      {/* Organizer Profile */}
      {user && (
        <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center gap-3">
          <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#7C3AED] to-[#4C1D95] border border-white/[0.15] flex items-center justify-center text-xs font-bold text-white shrink-0">
            {(user.name || user.email)[0].toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-[#F4F4F5] truncate">
              {user.name || "Organizer"}
            </div>
            <div className="text-[11px] mono text-[#71717A] truncate">
              {user.email}
            </div>
          </div>
        </div>
      )}

      {/* Navigation Links */}
      <nav className="p-2.5 flex-1 space-y-0.5">
        {navItems.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              onClick={() => {
                playTap();
                setMobileOpen(false);
              }}
              className={cn(
                "relative flex items-center gap-2.5 min-h-[44px] px-3 rounded-lg text-sm no-underline transition-colors",
                active
                  ? "text-[#F4F4F5] font-semibold bg-[#18181D]"
                  : "text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.04]"
              )}
            >
              {active && (
                <motion.span
                  layoutId={isMobileDrawer ? "org-nav-mobile" : "org-nav-desktop"}
                  transition={reducedMotion ? { duration: 0 } : SPRING_SNAPPY}
                  className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-[#7C3AED] shadow-[0_0_8px_rgba(124,58,237,0.7)]"
                />
              )}
              <Icon size={15} className={active ? "text-[#A78BFA]" : "text-[#71717A]"} />
              <span>{label}</span>
            </Link>
          );
        })}

        <div className="h-px bg-white/[0.08] my-3 mx-1" />

        <Link
          href="/org/events/new"
          onClick={() => {
            playTap();
            setMobileOpen(false);
          }}
          className="flex items-center gap-2 min-h-[44px] px-3 rounded-lg text-sm font-semibold text-[#C4B5FD] bg-[#7C3AED]/12 hover:bg-[#7C3AED]/20 border border-[#7C3AED]/25 no-underline transition-colors"
        >
          <Plus size={15} className="text-[#A78BFA]" />
          New Event
        </Link>
      </nav>

      {/* Sound toggle + Sign out */}
      <div className="p-2.5 border-t border-white/[0.08] space-y-1 pb-safe">
        <button
          type="button"
          onClick={toggleSound}
          className="flex items-center justify-between min-h-[44px] px-3 rounded-lg w-full text-xs text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-white/[0.04] bg-transparent border-none cursor-pointer transition-colors"
        >
          <span className="inline-flex items-center gap-2.5">
            {soundEnabled ? (
              <Volume2 size={15} className="text-[#4ADE80]" />
            ) : (
              <VolumeX size={15} className="text-[#71717A]" />
            )}
            Tactile Sound
          </span>
          <span className="mono text-[10px] uppercase tracking-wider text-[#71717A]">
            {soundEnabled ? "ON" : "OFF"}
          </span>
        </button>

        <button
          type="button"
          onClick={handleLogout}
          className="flex items-center gap-2.5 min-h-[44px] px-3 rounded-lg w-full text-sm text-[#71717A] hover:text-red-400 hover:bg-red-500/10 bg-transparent border-none cursor-pointer transition-colors"
        >
          <LogOut size={15} />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed hardware sidebar */}
      <aside className="hidden md:flex flex-col w-[260px] min-h-screen fixed left-0 top-0 bottom-0 z-40">
        {sidebarBody(false)}
      </aside>

      {/* Mobile compact console header */}
      <div className="md:hidden fixed top-0 inset-x-0 z-40 h-14 bg-[#09090B]/90 backdrop-blur-xl border-b border-white/10 px-4 flex items-center justify-between pt-safe">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              playTap();
              setMobileOpen(true);
            }}
            aria-label="Open organizer menu"
            className="min-w-[44px] min-h-[44px] -ml-2 inline-flex items-center justify-center rounded-lg text-[#F5F5F4] hover:bg-white/[0.06] cursor-pointer"
          >
            <Menu size={20} />
          </button>
          <Link href="/org/dashboard" className="no-underline flex items-center gap-2">
            <span className="font-display font-bold text-base text-[#F5F5F4]">
              Flash<span className="text-[#D9FF00]">Gate</span>
            </span>
            <span className="text-[10px] font-mono uppercase tracking-wider text-[#A1A1AA] px-1.5 py-0.5 rounded bg-white/[0.04] border border-white/10">
              OPS
            </span>
          </Link>
        </div>

        <Link
          href="/org/events/new"
          onClick={() => playTap()}
          className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg text-xs font-semibold text-[#09090B] bg-[#D9FF00] hover:bg-[#C5EA00] border border-[#D9FF00]/45 no-underline"
        >
          <Plus size={14} />
          New
        </Link>
      </div>

      {/* Mobile slide-over drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            />
            <motion.div
              initial={reducedMotion ? { opacity: 0 } : { x: "-100%" }}
              animate={reducedMotion ? { opacity: 1 } : { x: 0 }}
              exit={reducedMotion ? { opacity: 0 } : { x: "-100%" }}
              transition={SPRING_SMOOTH}
              className="relative z-10 w-[272px] max-w-[82vw] h-full"
            >
              {sidebarBody(true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
