"use client";

import { useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { ArrowRight, Check, Download, Link2, Share2, UserRound } from "lucide-react";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { MatchCard } from "./match-card";
import type { ProfileData as ProfileDocument } from "@jiaoji/schema";
import type { ProfileData } from "./profile-data";
import { publicationFor, confirmPublication, type Publication } from "./publication";
import { saveCardImage } from "./save-card";

type PublishedProps = {
  data: ProfileData;
  publicProfile: ProfileDocument | null;
  onClose: () => void;
  onView: () => void;
  onFind: () => void;
};

type Done = "" | "copied" | "saved" | "expired" | "failed";

async function shareLink(card: Publication, native: boolean): Promise<Done> {
  const url = window.location.origin + card.path;
  if (native && navigator.share) {
    try {
      await navigator.share({ title: card.data.name + "的画像", text: card.data.opening, url });
      return "";
    } catch (error) {
      if ((error as Error).name === "AbortError") return "";
    }
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}

function useSharing({ publicProfile }: PublishedProps) {
  const [done, setDone] = useState<Done>("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const card = done === "expired" ? null : publicationFor(publicProfile);
  const send = async (action: "save" | "copy" | "share") => {
    if (!card || pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      const current = await confirmPublication(card);
      if (!current) setDone("expired");
      else if (action === "save") setDone(await saveCardImage(current));
      else setDone(await shareLink(current, action === "share"));
    } catch {
      setDone("failed");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return { card, done, send, busy };
}

function SharePreview({ data, canShare }: { data: ProfileData; canShare: boolean }) {
  const reduce = useReducedMotion();
  return (
    <>
      <motion.div
        className="tp-share-head"
        initial={reduce ? false : { opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35 }}
      >
        <Cloud className="tp-share-cloud" />
        <h2>发布好了</h2>
        <p>
          {canShare
            ? "分享卡只包含允许访客查看的内容。"
            : "这次没有生成公开分享卡。你仍可查看完整画像。"}
        </p>
      </motion.div>

      <motion.div
        className="tp-share-card"
        initial={reduce ? false : { opacity: 0, y: 50, rotate: -5 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ delay: 0.5, type: "spring", stiffness: 80, damping: 14 }}
      >
        <MatchCard data={data} />
      </motion.div>
    </>
  );
}

type Sharing = ReturnType<typeof useSharing>;

function ShareTools({ onView, sharing }: Pick<PublishedProps, "onView"> & { sharing: Sharing }) {
  const { done, send, busy } = sharing;
  return (
    <div className="tp-share-tools">
      <button type="button" disabled={busy} onClick={() => void send("copy")}>
        <span>{done === "copied" ? <Check aria-hidden /> : <Link2 aria-hidden />}</span>
        {done === "copied" ? "已复制" : "复制链接"}
      </button>
      <button type="button" disabled={busy} onClick={() => void send("save")}>
        <span>{done === "saved" ? <Check aria-hidden /> : <Download aria-hidden />}</span>
        {done === "saved" ? "已保存" : "保存图片"}
      </button>
      <button type="button" onClick={onView}>
        <span>
          <UserRound aria-hidden />
        </span>
        完整画像
      </button>
    </div>
  );
}

function PublicActions({ sharing, onView }: Pick<PublishedProps, "onView"> & { sharing: Sharing }) {
  const { card, send, busy } = sharing;
  if (!card)
    return (
      <button type="button" className="tp-primary tp-share-main" onClick={onView}>
        <UserRound aria-hidden />
        完整画像
      </button>
    );
  return (
    <>
      <button
        type="button"
        className="tp-primary tp-share-main"
        disabled={busy}
        onClick={() => void send("share")}
      >
        <Share2 aria-hidden />
        分享给朋友
      </button>
      <ShareTools onView={onView} sharing={sharing} />
    </>
  );
}

function ShareActions(props: PublishedProps & { sharing: Sharing }) {
  const { onClose, onFind, sharing } = props;
  const { done } = sharing;
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="tp-share-actions"
      initial={reduce ? false : { opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.75 }}
    >
      <PublicActions sharing={sharing} onView={props.onView} />
      <p className="tp-share-note" role="status">
        {done === "expired"
          ? "公开内容已变化，请重新核对发布设置。"
          : done === "failed"
            ? "暂时无法分享，请稍后重试"
            : done === "copied"
              ? "链接已复制，访客只能看到公开内容"
              : " "}
      </p>
      <button type="button" className="tp-share-next" onClick={onFind}>
        去看看现场有谁和你有交集
        <ArrowRight aria-hidden />
      </button>
      <button type="button" className="tp-ghost" onClick={onClose}>
        返回修改
      </button>
    </motion.div>
  );
}

/** 私人预览始终只给本人看，外部分享使用单独裁剪的访客版。 */
export function Published(props: PublishedProps) {
  const sharing = useSharing(props);
  const reduce = useReducedMotion();
  const closed = { clipPath: "circle(0% at 50% 92%)" };
  return (
    <PaperDialog className="pp-share-modal" label="发布好了" onClose={props.onClose}>
      <motion.div
        className="tp-share"
        initial={reduce ? false : closed}
        animate={reduce ? undefined : { clipPath: "circle(145% at 50% 92%)" }}
        exit={reduce ? undefined : closed}
        transition={{ duration: 0.8, ease: [0.76, 0, 0.24, 1] }}
      >
        <div className="tp-share-body">
          <SharePreview data={sharing.card?.data ?? props.data} canShare={Boolean(sharing.card)} />
          <ShareActions {...props} sharing={sharing} />
        </div>
      </motion.div>
    </PaperDialog>
  );
}
