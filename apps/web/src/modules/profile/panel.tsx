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
export function ProfilePanel({ view, onPublished }: { view: DraftView; onPublished: (next: DraftView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
      </header>
      <div className="pp-body">
        <ProfilePage profile={view.profile} mode="embedded" />
      </div>
      <footer className="pp-foot">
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
