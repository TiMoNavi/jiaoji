"use client";
import { useLayoutEffect, useRef } from "react";
import { watchPaper } from "@jiaoji/web-kit/profile/profile-paper";
import { X, Download, Share2 } from "lucide-react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { canSend, type Surface } from "../save-card";
import { paperWidth } from "./paper";
import { ShareOptions, ChoiceNote } from "./options";
import { ShareSheet } from "./sheet";
import { useProof, type ProofProps } from "./use-proof";
import "./proof.css";

type Review = ReturnType<typeof useProof>;

function Printing({ surface }: { surface: Surface }) {
  const { profile, details, ready } = surface;
  return (
    <div className="share-paper" ref={ready} style={{ width: paperWidth }} aria-hidden inert>
      <ShareSheet profile={profile} contacts={details.contacts} address={details.address} />
    </div>
  );
}

function FinalActions({ review }: { review: Review }) {
  const {
    state: { preview, busy, read },
    perform,
  } = review;
  if (!preview)
    return (
      <button
        type="button"
        className="image-primary"
        disabled={!!busy}
        onClick={() => void perform()}
      >
        {busy ? "正在生成长图…" : "查看长图成品"}
      </button>
    );
  const disabled = !!busy || !read;
  return (
    <>
      <button type="button" disabled={disabled} onClick={() => void perform()}>
        <Download aria-hidden size={17} />
        确认保存长图
      </button>
      {canSend(preview.file) && (
        <button
          type="button"
          className="image-primary"
          disabled={disabled}
          onClick={() => void perform(true)}
        >
          <Share2 aria-hidden size={17} />
          分享这张图
        </button>
      )}
    </>
  );
}

function outputLabel(review: Review) {
  const {
    state: { preview, busy, read },
    message,
  } = review;
  if (message) return message;
  if (busy === "prepare") return "正在核对已发布的画像…";
  if (busy === "save") return "正在核对最新的发布设置…";
  if (!preview) return "先看成品，再决定是否保存或分享。";
  if (!read) return "正在载入成品…";
  const { contacts, address, choices } = preview.details;
  const count = contacts.length;
  const contact = count
    ? "带上 " + count + " 条联系方式"
    : choices.contacts
      ? "没有可分享的联系方式"
      : "不带联系方式";
  return (
    contact + (address ? "，带主页二维码。" : "，不带二维码。") + "点按放大或还原，可双指缩放。"
  );
}

function Artwork({ review }: { review: Review }) {
  const {
    state: { preview },
    read,
    broken,
  } = review;
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const frame = viewport.current;
    const image = frame?.querySelector("img");
    if (!frame || !image || !review.state.read) return;
    const stop = watchPaper(frame, image);
    // 默认先看到最底部实际附上的联系渠道和主页码，滚动可核对整张长图。
    if (preview?.details.contacts.length || preview?.details.address)
      frame.scrollTop = frame.scrollHeight;
    return stop;
  }, [preview, review.state.read]);
  if (!preview) return null;
  return (
    <div
      className="image-sheet-scroll"
      ref={viewport}
      tabIndex={0}
      role="region"
      aria-label="核对长图"
    >
      <div className="image-proof-sheet">
        <img src={preview.url} alt="分享版长图成品" onError={broken} onLoad={read} />
      </div>
    </div>
  );
}

export function ShareProofDialog(props: ProofProps) {
  const review = useProof(props);
  const { choices, change, state, surface } = review;
  return (
    <PaperDialog className="image-proof" label="分享版预览" onClose={props.close}>
      <header>
        <h2>分享版预览</h2>
        <button type="button" aria-label="关闭分享版" onClick={props.close}>
          <X size={20} />
        </button>
      </header>
      <div className="image-settings">
        <ShareOptions choices={choices} onChange={change} disabled={!!state.busy} />
        <ChoiceNote choices={choices} />
      </div>
      <Artwork review={review} />
      <div role="status" className="image-result">
        {outputLabel(review)}
      </div>
      <footer>
        <FinalActions review={review} />
      </footer>
      {surface && <Printing surface={surface} />}
    </PaperDialog>
  );
}
