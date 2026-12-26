"use client";

import { useState } from "react";
import { motion } from "motion/react";
import { ArrowRight, Check, Download, Link2, Share2, UserRound } from "lucide-react";
import { Cloud } from "@jiaoji/web-kit/components/flow/cloud";
import { MatchCard } from "./match-card";
import type { ProfileData } from "./profile-data";
import { saveCardImage } from "./save-card";

type PublishedProps = {
  data: ProfileData;
  /** 主页地址；没有就退回 /p/me（会跳到自己的主页） */ handle?: string;
  onClose: () => void;
  onView: () => void;
  onFind: () => void;
};

function useSharing({ data, handle }: PublishedProps) {
  const [done, setDone] = useState<"" | "copied" | "saved" | "failed">("");
  const url = () => `${window.location.origin}/p/${handle ?? "me"}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url());
      setDone("copied");
    } catch {
      setDone("failed");
    }
  };

  // 手机上调起系统的分享面板；没有的话就复制链接
  const share = async () => {
    if (!navigator.share) return copy();
    try {
      await navigator.share({
        title: `${data.name}的画像`,
        text: "这是我在交集上的画像",
        url: url(),
      });
    } catch (error) {
      if ((error as Error).name !== "AbortError") await copy();
    }
  };
  return { done, setDone, copy, share };
}

function SharePreview({ data }: Pick<PublishedProps, "data">) {
  return (
    <>
      <motion.div
        className="tp-share-head"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.35 }}
      >
        <Cloud className="tp-share-cloud" />
        <h2>发布好了</h2>
        <p>别人在推荐里看到的你，就是这样。</p>
      </motion.div>

      <motion.div
        className="tp-share-card"
        initial={{ opacity: 0, y: 50, rotate: -5 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ delay: 0.5, type: "spring", stiffness: 80, damping: 14 }}
      >
        <MatchCard data={data} />
      </motion.div>
    </>
  );
}

type Sharing = ReturnType<typeof useSharing>;

function ShareTools({ data, onView, sharing }: PublishedProps & { sharing: Sharing }) {
  const { done, setDone, copy } = sharing;
  return (
    <div className="tp-share-tools">
      <button type="button" onClick={copy}>
        <span>{done === "copied" ? <Check aria-hidden /> : <Link2 aria-hidden />}</span>
        {done === "copied" ? "已复制" : "复制链接"}
      </button>
      <button type="button" onClick={() => setDone(saveCardImage(data) ? "saved" : "failed")}>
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

function ShareActions(props: PublishedProps & { sharing: Sharing }) {
  const { onClose, onFind, sharing } = props;
  const { done, share } = sharing;
  return (
    <motion.div
      className="tp-share-actions"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.75 }}
    >
      <button type="button" className="tp-primary tp-share-main" onClick={share}>
        <Share2 aria-hidden />
        分享给朋友
      </button>
      <ShareTools {...props} />
      <p className="tp-share-note" role="status">
        {done === "failed"
          ? "没成功，换个浏览器再试试"
          : done === "copied"
            ? "链接复制好了，别人打开就是你发布的这一版"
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

/** 发布好了：展示的就是别人在推荐里看到的那张简卡，下面是分享。 */
export function Published(props: PublishedProps) {
  const sharing = useSharing(props);
  return (
    <motion.div
      className="tp-share"
      role="dialog"
      aria-modal="true"
      aria-label="发布好了"
      initial={{ clipPath: "circle(0% at 50% 92%)" }}
      animate={{ clipPath: "circle(145% at 50% 92%)" }}
      exit={{ clipPath: "circle(0% at 50% 92%)" }}
      transition={{ duration: 0.8, ease: [0.76, 0, 0.24, 1] }}
    >
      <div className="tp-share-body">
        <SharePreview data={props.data} />
        <ShareActions {...props} sharing={sharing} />
      </div>
    </motion.div>
  );
}
