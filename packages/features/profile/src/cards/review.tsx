import { useContext, useRef, useState } from "react";
import { errorText } from "@jiaoji/api-client";
import { Audience, type AiUse, type ProfileFact } from "@jiaoji/schema";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import type { DraftView } from "../use-draft";
import { audiences } from "./photos";
import { FactSource, InterviewEvent } from "./evidence";
import {
  decideFact,
  factPatch,
  initialFields,
  labels,
  options,
  saveFact,
  type EntryEdits,
} from "./fact-edit";

type Props = { view: DraftView; apply: (next: DraftView) => void };
const purposes: Record<AiUse, string> = {
  build: "用于制作画像",
  match_rank: "用于判断是否合适",
  match_cite: "写入推荐理由（仍按可见范围）",
};

function useReview({ apply }: Props) {
  const eventId = useContext(InterviewEvent);
  const [editing, edit] = useState<ProfileFact>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [failed, setFailed] = useState("");
  const lock = useRef(false);
  async function submit(fact: ProfileFact, action: boolean | EntryEdits) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    setFailed(fact.id);
    try {
      const next =
        typeof action === "boolean"
          ? await decideFact(fact.id, action, eventId)
          : await saveFact(fact, action, eventId);
      apply(next);
      edit(undefined);
    } catch (reason) {
      setError(errorText(reason));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return { editing, edit, busy, error, failed, submit, clear: () => setError("") };
}

type Review = ReturnType<typeof useReview>;

function Field({
  name,
  value,
  change,
}: {
  name: string;
  value: string;
  change: (value: string) => void;
}) {
  const choices = options[name];
  if (choices)
    return (
      <label>
        {name === "stage" ? "项目阶段" : "我的分工"}
        <select value={value} onChange={(e) => change(e.target.value)}>
          <option value="" disabled>
            未填写
          </option>
          {Object.entries(choices).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
    );
  return (
    <label>
      {name === "summary" ? "内容摘要" : labels[name]}
      {["tags", "paragraphs", "stack", "topics"].includes(name) && "（一行一项）"}
      <textarea
        rows={value.length > 60 ? 4 : 2}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    </label>
  );
}

type Editor = { fact: ProfileFact; review: Review };
function useFields(fact: ProfileFact) {
  const [fields, setFields] = useState(() => initialFields(fact));
  const [audience, setAudience] = useState(fact.audience);
  const [aiUse, setAiUse] = useState(fact.aiUse);
  const toggle = (key: AiUse) =>
    setAiUse((old) => (old.includes(key) ? old.filter((item) => item !== key) : [...old, key]));
  const change = (key: string, value: string) =>
    setFields((previous) => ({ ...previous, [key]: value }));
  const next = { fields, audience, aiUse };
  let label = "保存范围";
  try {
    if ("text" in factPatch(fact, next)) label = "确认并保存修改";
  } catch {
    label = "确认并保存修改";
  }
  return { fields, change, audience, setAudience, aiUse, toggle, label, next };
}

function Privacy({
  model,
  registration,
}: {
  model: ReturnType<typeof useFields>;
  registration?: boolean;
}) {
  return (
    <>
      <label>
        可见范围
        <select
          value={model.audience}
          onChange={(e) => model.setAudience(Audience.parse(e.target.value))}
        >
          {Object.entries(audiences).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p>允许 AI 怎样使用这条内容</p>
      {(Object.keys(purposes) as AiUse[])
        .filter((key) => !registration || key !== "build")
        .map((key) => (
          <label key={key} className="iv-choice">
            <input
              type="checkbox"
              checked={model.aiUse.includes(key)}
              onChange={() => model.toggle(key)}
            />
            {purposes[key]}
          </label>
        ))}
    </>
  );
}

function FactFields({
  model,
  registration,
}: {
  model: ReturnType<typeof useFields>;
  registration?: boolean;
}) {
  return (
    <>
      {" "}
      {Object.entries(model.fields)
        .filter(([name]) => !registration || name === "value")
        .map(([name, value]) => (
          <Field key={name} name={name} value={value} change={(text) => model.change(name, text)} />
        ))}
    </>
  );
}
function Editor({ fact, review, registration }: Editor & { registration?: boolean }) {
  const model = useFields(fact);
  const close = () => {
    if (!review.busy) review.edit(undefined);
  };
  return (
    <PaperDialog label="修改画像内容" className="iv-editor" onClose={close}>
      <form
        className="iv-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          void review.submit(fact, model.next);
        }}
      >
        <header>
          <h2>修改画像内容</h2>
          <FactSource id={fact.id} />
        </header>
        <fieldset className="iv-fields" disabled={review.busy}>
          <FactFields model={model} registration={registration} />
          <Privacy model={model} registration={registration} />
          {review.error && <p role="alert">{review.error}</p>}
          <div className="iv-inline">
            <button type="button" onClick={close}>
              取消
            </button>
            <button type="submit" className="tp-primary">
              {review.busy ? "正在保存…" : model.label}
            </button>
          </div>
        </fieldset>
      </form>
    </PaperDialog>
  );
}

function ReviewItem({ fact, review }: Editor) {
  const draft = fact.status === "draft";
  return (
    <li data-draft={draft || undefined}>
      <div>
        <small>
          {draft ? "等你确认" : "已确认"} · {audiences[fact.audience]}
        </small>
        <p>{fact.text}</p>
        <FactSource id={fact.id} />
      </div>
      <fieldset disabled={review.busy}>
        {draft && (
          <button type="button" onClick={() => void review.submit(fact, true)}>
            确认
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            review.clear();
            review.edit(fact);
          }}
        >
          修改与权限
        </button>
        <button type="button" onClick={() => void review.submit(fact, false)}>
          {draft ? "不要" : "移除"}
        </button>
      </fieldset>
      {!review.editing && review.failed === fact.id && review.error && (
        <p role="alert">{review.error}</p>
      )}
    </li>
  );
}

export function ReviewFacts(props: Props) {
  const review = useReview(props);
  const facts = props.view.profile.facts
    .filter((row) => !["contact", "gallery", "seeking"].includes(row.block))
    .sort((a, b) => Number(b.status === "draft") - Number(a.status === "draft"));
  if (!facts.length) return <p>还没有可核对的内容。先快填，或者在访谈里聊一件你做过的事。</p>;
  return (
    <>
      <ul className="iv-facts">
        {facts.map((fact) => (
          <ReviewItem key={fact.id} fact={fact} review={review} />
        ))}
      </ul>
      {review.editing && (
        <Editor
          fact={review.editing}
          review={review}
          registration={!!props.view.registration?.[review.editing.id]}
        />
      )}
    </>
  );
}
