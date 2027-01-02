"use client";

import type { ApplicationTopic } from "@jiaoji/schema";
import { Cloud } from "./components/flow/cloud";
import type { DraftStatus, useDraft } from "./opening-message.topics";

const hints = {
  checking: "正在核对可以聊的话题，也可以直接写。",
  choose: "选一个，我来帮你写",
  loading: "正在写…",
  edited: "按你写的发",
  changed: "资料有变化，请重新选话题，或按你写的发。",
  failed: "AI 暂时没写好，可以自己写，或换一种说法。",
  unavailable: "暂时无法核对话题，你可以自己写，或重新打开申请。",
};

type Picker = Pick<ReturnType<typeof useDraft>, "topics" | "selected" | "status" | "pick">;

export function TopicPicker({ form, busy }: { form: Picker; busy: boolean }) {
  const { topics, selected, status, pick } = form;
  return (
    <>
      {topics && (
        <fieldset className="jj-opening-topics" disabled={busy}>
          <legend>你想和 TA 聊什么？</legend>
          <div>
            {topics.items.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected?.id === item.id}
                onClick={() => pick(item)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="jj-opening-ai" role="status">
        <Cloud className="jj-opening-cloud" />
        <span>{typeof status === "string" ? hints[status] : "写好了，你可以直接改"}</span>
      </div>
    </>
  );
}

type Sources = { status: DraftStatus; selected?: ApplicationTopic };

export function DraftSources({ status, selected }: Sources) {
  if (typeof status === "string" || !selected) return null;
  const owner = selected.need_by === "mine" ? "你" : "TA ";
  return (
    <details className="jj-opening-basis" key={selected.id}>
      <summary>
        {status.need ? "参考了" + owner + "的“这场想找”和双方原话" : "参考了你和 TA 的两段原话"}
      </summary>
      {status.need && (
        <p>
          {owner}这场想找「{status.need}」
        </p>
      )}
      <p>你写的「{status.mine}」</p>
      <p>TA 写的「{status.theirs}」</p>
    </details>
  );
}
