import type { EventEdit, OwnedEvent } from "@jiaoji/schema";
import { toInputTime } from "@jiaoji/web-kit/event/format";
import { policyLabels } from "../enrollment-rules";
import { templates } from "./builder";

const labels: Partial<Record<keyof EventEdit, string>> = {
  title: "名称",
  subtitle: "副标题",
  keywords: "关键词",
  description: "简介",
  audience: "面向人群（不公开）",
  kind: "活动类型",
  starts_at: "开始时间",
  ends_at: "结束时间",
  location: "地点",
  organizer_name: "主办方",
  capacity: "名额",
  fee: "费用",
  highlights: "亮点",
  agenda: "活动安排",
  notes: "参与须知",
  join_policy: "报名方式",
};

function display(edit: EventEdit, key: keyof EventEdit) {
  if (key === "kind" && edit.kind) return templates[edit.kind].title;
  if (key === "join_policy" && edit.join_policy) return policyLabels[edit.join_policy];
  if (key === "starts_at" || key === "ends_at")
    return toInputTime(edit[key] ?? null).replace("T", " ");
  if (key === "agenda") return edit.agenda?.map((row) => row.time + " " + row.title).join("\n");
  if (key === "highlights")
    return edit.highlights?.map((row) => row.title + " " + row.text).join("\n");
  if (key === "keywords" || key === "notes") return edit[key]?.join(" · ");
  return edit[key]?.toString();
}

function Changes({ edit }: { edit: EventEdit }) {
  return (
    <dl>
      {(Object.keys(labels) as (keyof EventEdit)[]).map((key) =>
        edit[key] !== undefined ? (
          <div key={key}>
            <dt>{labels[key]}</dt>
            <dd>{display(edit, key) || "清空"}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

type ReviewProps = {
  event: OwnedEvent;
  busy: boolean;
  answer: (id: string, apply: boolean) => void;
};

export function PendingChanges({ event, busy, answer }: ReviewProps) {
  const pending = event.pending;
  if (!pending) return null;
  const published = event.status === "published";
  return (
    <section className="ec-review">
      <strong>{published ? "核对 AI 建议的修改" : "请确认 AI 建议的活动类型"}</strong>
      <Changes edit={pending.edit} />
      <p>
        {published
          ? "确认后，已发布的活动会立即更新。"
          : "确认后会写入草稿。现场板块和报名方式请到管理页核对。"}
      </p>
      <div>
        <button
          type="button"
          className="ev-ghost"
          disabled={busy}
          onClick={() => answer(pending.id, false)}
        >
          {published ? "放弃这批修改" : "保留当前类型"}
        </button>
        <button
          type="button"
          className="ev-primary"
          disabled={busy}
          onClick={() => answer(pending.id, true)}
        >
          {published ? "确认更新活动" : "确认活动类型"}
        </button>
      </div>
    </section>
  );
}
