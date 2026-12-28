"use client";

import { useState } from "react";
import { ProfilePaper } from "@jiaoji/web-kit/profile/profile-paper";
import "./profile.css";
import { errorText } from "@jiaoji/api-client";
import { decideFact } from "./cards/fact-edit";
import { FactSource } from "./cards/evidence";
import { ReaderPreview } from "./cards/reader";
export { InterviewEvidence } from "./cards/evidence";
export { RegistrationReview } from "./registration-review";
export { ReviewFacts } from "./cards/review";
export { ProfileViews } from "./views";
export {
  audiences,
  photoTargets,
  removePhoto,
  selectPhoto,
  type PhotoTarget,
} from "./cards/photos";
import { MatchConsentBox } from "./match-consent";
import { SummaryReview } from "./summary-review";
import type { DraftView, PublishedDraft, useProfilePublisher } from "./use-draft";

type PanelProps = {
  eventId?: string;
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

  const publish = async () => {
    setError("");
    try {
      onPublished(await publisher.publish());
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
    publish,
  };
}

function reviewAction({ onChange, eventId }: PanelProps, { setReviewing, setError }: PanelState) {
  /** AI 没发确认卡、或本人想自己处理时，直接在这里点“对”或“不要” */
  return async (fact: string, keep: boolean) => {
    setReviewing(true);
    setError("");
    try {
      const next = await decideFact(fact, keep, eventId);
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
              <FactSource id={item.id} quote={item.quote} />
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
        {view.event ? view.event.title + " · 清单" : "通用清单"} {view.checklist.done}/
        {view.checklist.total}
        {view.pending.length > 0 && <strong> · {view.pending.length} 条等你确认</strong>}
      </p>
      {view.pending.length > 0 && <Pending panel={panel} review={review} />}
    </header>
  );
}

export function PublicPageConsent({ publisher }: Pick<PanelProps, "publisher">) {
  return (
    <>
      <SummaryReview review={publisher.summaries} busy={publisher.busy} />
      <MatchConsentBox consent={publisher.consent} busy={publisher.busy} />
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
    </>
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
  const { view, publisher, error, missing, publish } = panel;
  const { busy } = publisher;
  return (
    <footer className="pp-foot">
      <Readiness view={view} missing={missing.map((m) => m.label)} />
      {error && (
        <p className="pp-error" role="alert">
          {error}
        </p>
      )}
      <PublicPageConsent publisher={publisher} />
      <PrivacyNote />
      {publisher.missingIntro && (
        <p className="pp-intro">
          先在「核对」确认一句话介绍或兴趣。还没写的话，可以去「快填」补上。
        </p>
      )}
      {view.pending.length > 0 && (
        <p className="pp-meta">发布时将跳过 {view.pending.length} 条待确认内容。</p>
      )}
      <button
        type="button"
        className="tp-primary"
        disabled={busy || panel.reviewing || publisher.missingIntro}
        onClick={publish}
      >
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
  const owner = (
    <>
      <Progress panel={panel} review={review} />
      <div className="pp-body">
        {view.profile.facts.length ? (
          <ProfilePaper profile={view.profile} />
        ) : (
          <div className="pp-blank">
            <img src="/avatars/default-rect.png" alt="" width={70} height={92} />
            <strong>{view.profile.owner.displayName}的个人说明书</strong>
            <p>保存快填后，第一段内容就会出现在这里。你可以一边聊，一边核对。</p>
          </div>
        )}
      </div>
      <Publication panel={panel} />
    </>
  );
  return (
    <div className="pp-panel">
      <ReaderPreview
        eventId={props.eventId}
        draftVersion={view.draft_version}
        published={view.published_no}
        owner={owner}
      />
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
