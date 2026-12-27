"use client";

import { motion, useReducedMotion } from "motion/react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { ArrowRight, Check, Download, Link2, Share2, UserRound } from "lucide-react";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { MatchCard } from "./match-card";
import type { EventSummary, ProfileData as ProfileDocument } from "@jiaoji/schema";
import type { ProfileData } from "./profile-data";
import { publicationFor, sharingScope } from "./publication";
import { useSharing } from "./sharing";
import { useShareFeedback, type ShareFeedback } from "./sharing-feedback";
import { SharingPanel, FeedbackLink } from "./sharing-panel";
import type { ShareChoices } from "./export/options";
export { defaultShareChoices, type ShareChoices } from "./export/options";

type PublishedProps = {
  data: ProfileData;
  initialShareChoices?: ShareChoices;
  event?: EventSummary | null;
  publicProfile: ProfileDocument | null;
  onClose: () => void;
  onView: () => void;
  onFind: () => void;
};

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
            ? "分享前先看成品，联系方式和主页二维码都可以去掉。"
            : "当前没有可分享的公开版。返回修改，在发布前核对访客权限。"}
        </p>
      </motion.div>

      <motion.div
        className="tp-share-card"
        initial={reduce ? false : { opacity: 0, y: 50, rotate: -5 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ delay: 0.5, type: "spring", stiffness: 80, damping: 14 }}
      >
        <MatchCard
          data={
            canShare
              ? data
              : { id: "me", name: data.name, role: "", tags: [], opening: "仅向获准的读者展示" }
          }
        />
      </motion.div>
    </>
  );
}

type Sharing = ReturnType<typeof useSharing> & { canShare: boolean; feedback: ShareFeedback };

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
        保存长图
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
  const { canShare, send, busy } = sharing;
  if (!canShare)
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
        onClick={() => void send("save")}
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
        {sharing.notice}
      </p>
      {sharing.done !== "expired" && (
        <FeedbackLink feedback={sharing.feedback} saved={sharing.done === "saved"} />
      )}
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
  const card = publicationFor(props.publicProfile);
  const feedback = useShareFeedback(sharingScope(props.event ? [props.event] : [], []), card);
  const actions = useSharing(card, feedback, props.initialShareChoices);
  const sharing = { ...actions, feedback, canShare: !!card && actions.done !== "expired" };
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
          <SharePreview
            data={sharing.canShare && card ? card.data : props.data}
            canShare={sharing.canShare}
          />
          <ShareActions {...props} sharing={sharing} />
        </div>
      </motion.div>
      {sharing.paper}
      {actions.done !== "expired" && <SharingPanel feedback={feedback} />}
    </PaperDialog>
  );
}
