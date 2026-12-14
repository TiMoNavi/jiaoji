"use client";

import { useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft } from "lucide-react";
import { ProfilePage } from "@jiaoji/blocks";
import type { ProfileData as BlocksProfile } from "@jiaoji/schema";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import { ProfileView } from "./profile-view";
import type { ProfileData } from "./profile-data";

/** 全屏看一个人的完整画像。 */
export function ProfileOverlay({ data, why, actions, page, onClose }: { data: ProfileData | null; why?: string; actions?: ReactNode; /** 有真实的积木画像就放它，没有才用简版 */ page?: BlocksProfile | null; onClose: () => void }) {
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
            {page ? <ProfilePage profile={page} mode="embedded" /> : <ProfileView data={data} why={why} actions={actions} />}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
