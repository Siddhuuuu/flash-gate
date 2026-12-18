"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Disc3 } from "lucide-react";
import { toast } from "sonner";
import { TactileButton } from "@/components/motion";
import { authAPI } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useFeedback } from "@/lib/feedback";
import { getErrorInfo } from "./drop-utils";

export interface EmptyDropsStateProps {
  onLoaded: () => Promise<void> | void;
}

export function EmptyDropsState({ onLoaded }: EmptyDropsStateProps) {
  const router = useRouter();
  const { demoLogin } = useAuth();
  const { playConfirm, playError } = useFeedback();
  const [loading, setLoading] = useState(false);

  const handleLoadShowcase = async () => {
    if (loading) return;
    setLoading(true);
    try {
      await authAPI.demoLogin("organizer");
      await demoLogin("buyer");
      await onLoaded();
      router.refresh();
      playConfirm();
      toast.success("Showcase drop loaded · signed in as Demo Buyer");
    } catch (err: unknown) {
      playError();
      const { status, detail } = getErrorInfo(err, "Demo mode unavailable");
      if (status === 403) {
        toast.error("Demo mode is disabled in this environment.");
      } else {
        toast.error(detail);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl bg-[#09090B] border border-white/10 p-8 sm:p-14 text-center">
      <div className="w-11 h-11 rounded-full bg-white/[0.04] border border-white/10 flex items-center justify-center mx-auto mb-4">
        <Disc3 size={18} className="text-[#D9FF00]" />
      </div>
      <div className="font-mono-tabular text-[11px] uppercase tracking-[0.14em] text-[#71717A] mb-2">
        NO DROPS LIVE RIGHT NOW
      </div>
      <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F5F5F4] mb-2">
        Nothing on the board yet
      </h2>
      <p className="text-sm text-[#A1A1AA] max-w-md mx-auto mb-6">
        Seed a live showcase drop and enter immediately with a Demo Buyer pass.
      </p>
      <TactileButton
        variant="acid"
        size="lg"
        loading={loading}
        onClick={handleLoadShowcase}
      >
        Load Showcase Drop (Demo Mode)
      </TactileButton>
    </div>
  );
}
