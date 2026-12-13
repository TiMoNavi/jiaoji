"use client";

import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { ProfileView } from "./profile-view";
import type { ProfileData } from "./profile-data";

/** 全屏看一个人的完整画像。 */
export function ProfileOverlay({ data, why, actions, onClose }: { data: ProfileData | null; why?: string; actions?: ReactNode; onClose: () => void }) {
  useEffect(() => {
    if (!data) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [data, onClose]);

  return (
    <AnimatePresence>
      {data && (
        <motion.div className="tp-full" role="dialog" aria-modal="true" aria-label={`${data.name}的画像`} initial={{ opacity: 0, y: 60, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 60, scale: 0.97 }} transition={{ type: "spring", stiffness: 190, damping: 25 }}>
          <button type="button" className="tp-back" onClick={onClose}>
            <ArrowLeft aria-hidden />
            返回
          </button>
          <div className="tp-full-page">
            <ProfileView data={data} why={why} actions={actions} />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
