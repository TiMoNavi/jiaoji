"use client";

import { useEffect, useState } from "react";
import { AUTOMATION_ATTEMPT_FEN, blockDefinition } from "@jiaoji/schema";
import { CreationPanel } from "@jiaoji/web-kit/creation-draft";
import { CopyButton } from "@jiaoji/web-kit/event/copy-button";
import type { SettingsPage } from "../module-pages";
import type { AutomationActivity } from "./view";

type Props = SettingsPage<AutomationActivity>;

export function Member() {
  return null;
}

function Composer({ activity, eventId, busy }: Props) {
  const [summary, setSummary] = useState("");
  const { id: activityId, version, kind: draftId } = activity;
  return (
    <div className="ec-stack">
      <CreationPanel
        host="automation"
        scope={{ eventId, activityId, version, draftId }}
        busy={busy}
        placeholder="写下现场发生的事、大家的收获和接下来的安排。请勿填写个人隐私。"
        hint="只用这里的笔记。也可以直接在下方手写。"
        current={{ summary }}
        accept="确认采用"
        apply={(values) => setSummary(values.summary ?? "")}
      />
      <label>
        我的总结
        <textarea
          rows={5}
          maxLength={500}
          value={summary}
          onChange={(event) => setSummary(event.currentTarget.value)}
        />
      </label>
      <div className="act-add">
        {summary.trim() && <CopyButton label="复制总结" value={summary.trim()} />}
        <span className="act-hint">内容只在本页保留，离开之前请先复制。</span>
      </div>
    </div>
  );
}

function unavailable({ activity, clock }: Props) {
  if (clock.ended) return "活动已结束，不能再起草。";
  if (clock.draft) return "活动发布后，已开启的板块才能起草。";
  if (!activity.open) return "板块已关闭。点上方的“重新开放”后，就能填写笔记。";
}

function PrivateComposer(props: Props) {
  const [session, reset] = useState(0);
  useEffect(() => {
    const clear = () => reset((n) => n + 1);
    const changed = (event: StorageEvent) => {
      if (!event.key || event.key === "jiaoji-account-logout") clear();
    };
    window.addEventListener("jiaoji-account", clear);
    window.addEventListener("pagehide", clear);
    window.addEventListener("storage", changed);
    return () => {
      window.removeEventListener("jiaoji-account", clear);
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("storage", changed);
    };
  }, []);
  const { activity, eventId } = props;
  return <Composer key={[session, eventId, activity.id, activity.version].join("/")} {...props} />;
}

export function Settings(props: Props) {
  const block = blockDefinition(props.activity.kind);
  if (!block.automation) return null;
  const reason = unavailable(props);
  return (
    <section className="ec-stack" aria-label={block.title}>
      <p>{block.description}</p>
      <p className="act-hint">
        本场所有“{block.title}”合计最多用 {(block.automation.maximumFen / 100).toFixed(2)} 元。
        每次请求预留 {(AUTOMATION_ATTEMPT_FEN / 100).toFixed(2)} 元，自动重试也会预留。
        删除后重新添加不会恢复额度。
      </p>
      {reason ? <p role="status">{reason}</p> : <PrivateComposer {...props} />}
    </section>
  );
}
