"use client";

import { useState } from "react";
import { ProfilePage } from "@jiaoji/blocks";
import "@jiaoji/motion/styles.css";
import "@jiaoji/blocks/styles.css";
import "@jiaoji/blocks/amber.css";
import "./profile.css";
import { api, errorText } from "@/src/modules/event/api";
import type { DraftView } from "./use-draft";

/** 侧栏里的画像：积木渲染的整页草稿（含没确认的），上面是阶段和清单，下面是发布 */
export function ProfilePanel({ view, onPublished, onChange }: { view: DraftView; onPublished: (next: DraftView) => void; /** 在侧栏里确认、去掉待确认的内容后，把新草稿交回去 */ onChange?: (next: DraftView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const current = view.stages.findIndex((s) => s.id === view.stage);
  const missing = view.checklist.entries.filter((e) => e.required && !e.done);

  const publish = async () => {
    setBusy(true);
    setError("");
    try {
      onPublished(await api<DraftView>("/me/profile/publish", "POST", {}));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  /** AI 没发确认卡、或本人想自己处理时，直接在这里点“对”或“不要” */
  const review = async (fact: string, keep: boolean) => {
    setReviewing(true);
    setError("");
    try {
      const next = await api<DraftView>(keep ? "/me/profile/facts/confirm" : "/me/profile/facts/reject", "POST", { facts: [fact] });
      (onChange ?? (() => {}))(next);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setReviewing(false);
    }
  };

  return (
    <div className="pp-panel">
      <header className="pp-head">
        <ol className="pp-stages" aria-label="画像进度">
          {view.stages.map((stage, i) => (
            <li key={stage.id} data-state={i < current ? "done" : i === current ? "now" : "next"} aria-current={i === current ? "step" : undefined}>
              {stage.label}
            </li>
          ))}
        </ol>
        <p className="pp-meta">
          清单 {view.checklist.done}/{view.checklist.total}
          {view.pending.length > 0 && <strong> · {view.pending.length} 条等你确认</strong>}
        </p>
        {view.pending.length > 0 && (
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
                    <button type="button" disabled={reviewing} onClick={() => void review(item.id, false)}>
                      不要
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </header>
      <div className="pp-body">
        <ProfilePage profile={view.profile} mode="embedded" />
      </div>
      <footer className="pp-foot">
        {view.readiness && view.readiness.level !== "good" && (
          <p className={`pp-hint pp-readiness pp-readiness-${view.readiness.level}`} role="status">
            {view.readiness.message}
            {view.readiness.level === "thin" && view.readiness.missing.length > 0 && <span> 还缺：{view.readiness.missing.join("；")}。</span>}
          </p>
        )}
        {missing.length > 0 && <p className="pp-hint">还差：{missing.map((m) => m.label).join("、")}</p>}
        {error && (
          <p className="pp-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="tp-primary" disabled={busy} onClick={publish}>
          {view.published_no ? "更新已发布的画像" : "发布我的画像"}
        </button>
      </footer>
    </div>
  );
}
