"use client";

import { useState } from "react";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import "./profile.css";
import { api, errorText } from "@jiaoji/api-client";
import { MatchConsentBox, useMatchConsent } from "./match-consent";
import type { DraftView, PublishedDraft, useProfilePublisher } from "./use-draft";

type PanelProps = {
  view: DraftView;
  publisher: ReturnType<typeof useProfilePublisher>;
  onPublished: (next: PublishedDraft) => void;
  /** 在侧栏里确认、去掉待确认的内容后，把新草稿交回去 */ onChange?: (next: DraftView) => void;
};
type PanelState = ReturnType<typeof usePanel>;

function usePanel({ view, publisher, onPublished }: PanelProps) {
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const current = view.stages.findIndex((s) => s.id === view.stage);
  const missing = view.checklist.entries.filter((e) => e.required && !e.done);
  const consent = useMatchConsent(Boolean(view.published_no));

  const publish = async () => {
    setError("");
    try {
      onPublished(await publisher.publish(() => consent.save(consent.on)));
    } catch (failure) {
      setError(errorText(failure));
    }
  };
  return {
    view,
    publisher,
    error,
    setError,
    reviewing,
    setReviewing,
    current,
    missing,
    consent,
    publish,
  };
}

function reviewAction({ onChange }: PanelProps, { setReviewing, setError }: PanelState) {
  /** AI 没发确认卡、或本人想自己处理时，直接在这里点“对”或“不要” */
  return async (fact: string, keep: boolean) => {
    setReviewing(true);
    setError("");
    try {
      const next = await api<DraftView>(
        keep ? "/me/profile/facts/confirm" : "/me/profile/facts/reject",
        "POST",
        { facts: [fact] },
      );
      (onChange ?? (() => {}))(next);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setReviewing(false);
    }
  };
}

function Pending({
  panel,
  review,
}: {
  panel: PanelState;
  review: ReturnType<typeof reviewAction>;
}) {
  const { view, reviewing } = panel;
  return (
    <details className="pp-pending">
      <summary>看看是哪几条</summary>
      <ul className="pp-confirm">
        {view.pending.map((item) => (
          <li key={item.id}>
            <span>
              {item.text}
              {item.quote && <small>你说过：{item.quote}</small>}
            </span>
            <span className="pp-pending-act">
              <button type="button" disabled={reviewing} onClick={() => void review(item.id, true)}>
                对
              </button>
              <button
                type="button"
                disabled={reviewing}
                onClick={() => void review(item.id, false)}
              >
                不要
              </button>
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function Progress({
  panel,
  review,
}: {
  panel: PanelState;
  review: ReturnType<typeof reviewAction>;
}) {
  const { view, current } = panel;
  return (
    <header className="pp-head">
      <ol className="pp-stages" aria-label="画像进度">
        {view.stages.map((stage, i) => (
          <li
            key={stage.id}
            data-state={i < current ? "done" : i === current ? "now" : "next"}
            aria-current={i === current ? "step" : undefined}
          >
            {stage.label}
          </li>
        ))}
      </ol>
      <p className="pp-meta">
        {view.event ? "本场清单" : "通用清单"} {view.checklist.done}/{view.checklist.total}
        {view.pending.length > 0 && <strong> · {view.pending.length} 条等你确认</strong>}
      </p>
      {view.pending.length > 0 && <Pending panel={panel} review={review} />}
    </header>
  );
}

export function PublicPageConsent({ publisher }: Pick<PanelProps, "publisher">) {
  return (
    <label className="pp-consent">
      <input
        type="checkbox"
        checked={publisher.publicPage}
        disabled={publisher.busy}
        onChange={(event) => publisher.setPublicPage(event.target.checked)}
      />
      <span>
        本次发布允许未登录访客打开主页
        <small>只展示公开内容。不勾选会关闭原有公开链接。</small>
      </span>
    </label>
  );
}

function PrivacyNote() {
  return (
    <details className="pp-privacy-note">
      <summary>画像和联系方式的可见范围</summary>
      <ul>
        <li>同场成员按你设置的可见范围查看发布版，未发布的修改只在你的草稿中。</li>
        <li>联系方式按你单独设置的权限展示，不会用于 AI 找人。</li>
        <li>推荐授权单独设置。关闭后，同场成员无法通过 AI 找到你。</li>
      </ul>
    </details>
  );
}

function Publication({ panel }: { panel: PanelState }) {
  const { view, publisher, error, setError, missing, consent, publish } = panel;
  const { busy } = publisher;
  return (
    <footer className="pp-foot">
      <Readiness view={view} missing={missing.map((m) => m.label)} />
      {error && (
        <p className="pp-error" role="alert">
          {error}
        </p>
      )}
      <MatchConsentBox
        on={consent.on}
        ready={consent.ready}
        busy={busy}
        onChange={(value) => {
          consent.setOn(value);
          // 已经发布的，开关立刻生效；还没发布的，等发布时一起存
          if (view.published_no)
            void consent.save(value).catch((failure) => setError(errorText(failure)));
        }}
      />
      <PublicPageConsent publisher={publisher} />
      <PrivacyNote />
      <button type="button" className="tp-primary" disabled={busy} onClick={publish}>
        {view.published_no ? "更新已发布的画像" : "发布我的画像"}
      </button>
    </footer>
  );
}

/** 侧栏里的画像：积木渲染的整页草稿（含没确认的），上面是阶段和清单，下面是发布 */
export function ProfilePanel(props: PanelProps) {
  const { view } = props;
  const panel = usePanel(props);
  const review = reviewAction(props, panel);
  return (
    <div className="pp-panel">
      <Progress panel={panel} review={review} />
      <div className="pp-body">
        <ProfilePaper profile={view.profile} />
      </div>
      <Publication panel={panel} />
    </div>
  );
}

/**
 * 发布前的提示：只留一行结论，缺什么收在“展开”里，别把一大段话摊在发布按钮上面。
 * 一行：内容少 / 还能补 / 只差几项必填；展开后：必填还差的、以及为什么说内容少。
 */
function Readiness({ view, missing }: { view: DraftView; missing: string[] }) {
  const readiness = view.readiness;
  const level = readiness?.level ?? "good";
  const reasons = readiness && level !== "good" ? readiness.missing : [];
  if (level === "good" && missing.length === 0) return null;
  const headline =
    level === "thin"
      ? "内容还少，页面会比较空"
      : level === "fair"
        ? "已经能看了，再补几条会更好"
        : `还差 ${missing.length} 项必填`;
  const detail = missing.length > 0 || reasons.length > 0;
  const count = missing.length || reasons.length;
  return (
    <details className={`pp-hint pp-readiness pp-readiness-${level}`} role="status">
      <summary>
        {headline}
        {detail && count > 0 && <span className="pp-readiness-count"> · 还差 {count} 项</span>}
      </summary>
      {missing.length > 0 && <p className="pp-readiness-need">还差：{missing.join("、")}</p>}
      {reasons.length > 0 && (
        <ul>
          {reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}
    </details>
  );
}
