import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { NeedView } from "@jiaoji/schema";
import { IMPORTANCE_TEXT } from "./comparison";

type Importance = keyof typeof IMPORTANCE_TEXT;
type Draft = { id: string; text: string; importance: Importance }[];
type NeedProps = { need: NeedView; say: (text: string) => void };
type NeedEditor = ReturnType<typeof useNeedEditor>;

function useNeedEditor(need: NeedView) {
  const [angles, setAngles] = useState(
    need.angles.map((angle) => ({
      ...angle,
      criteria: angle.criteria.map((criterion) => ({ ...criterion })) as Draft,
    })),
  );
  const [extra, setExtra] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [sent, setSent] = useState(false);

  const update = (
    angleId: string,
    criterionId: string,
    change: (item: Draft[number]) => Draft[number] | null,
  ) =>
    setAngles((now) =>
      now.map((angle) =>
        angle.id === angleId
          ? {
              ...angle,
              criteria: angle.criteria.flatMap((item) =>
                item.id === criterionId ? (change(item) ? [change(item)!] : []) : [item],
              ),
            }
          : angle,
      ),
    );
  return { angles, extra, setExtra, own, setOwn, sent, setSent, update };
}

function submitNeed({ need, say }: NeedProps, { angles, extra, setSent }: NeedEditor) {
  return () => {
    const lines = angles.flatMap((angle) => {
      const part = (level: Importance) =>
        angle.criteria.filter((c) => c.importance === level).map((c) => c.text);
      const text = (["must", "important", "nice"] as const)
        .map((level) =>
          part(level).length ? `${IMPORTANCE_TEXT[level]}：${part(level).join("；")}` : "",
        )
        .filter(Boolean)
        .join("，");
      return text ? [`${angle.label}（${text}）`] : [];
    });
    const more = extra.length ? `另外：${extra.join("；")}` : "";
    setSent(true);
    say(`按这些条件再找：${need.goal}。${[...lines, more].filter(Boolean).join("；")}`);
  };
}

type CriterionProps = {
  angleId: string;
  criterion: Draft[number];
  editor: NeedEditor;
};

function Criterion({ angleId, criterion, editor }: CriterionProps) {
  const { sent, update } = editor;
  return (
    <li>
      <span>{criterion.text}</span>
      <select
        aria-label={`${criterion.text}的重要程度`}
        value={criterion.importance}
        disabled={sent}
        onChange={(e) =>
          update(angleId, criterion.id, (item) => ({
            ...item,
            importance: e.target.value as Importance,
          }))
        }
      >
        {(Object.keys(IMPORTANCE_TEXT) as Importance[]).map((level) => (
          <option key={level} value={level}>
            {IMPORTANCE_TEXT[level]}
          </option>
        ))}
      </select>
      <button
        type="button"
        aria-label={`去掉“${criterion.text}”`}
        disabled={sent}
        onClick={() => update(angleId, criterion.id, () => null)}
      >
        <X aria-hidden size={14} />
      </button>
    </li>
  );
}

function ExistingCriteria({ editor }: { editor: NeedEditor }) {
  const { angles } = editor;
  return (
    <>
      {angles.map((angle) => (
        <div key={angle.id} className="pp-angle">
          <p className="pp-angle-name">{angle.label}</p>
          <ul className="pp-crit">
            {angle.criteria.map((criterion) => (
              <Criterion
                key={criterion.id}
                angleId={angle.id}
                criterion={criterion}
                editor={editor}
              />
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

function AddedCriteria({ editor }: { editor: NeedEditor }) {
  const { extra, setExtra } = editor;
  if (!extra.length) return null;
  return (
    <ul className="pp-crit" aria-label="你加的条件">
      {extra.map((text) => (
        <li key={text}>
          <span>{text}</span>
          <button
            type="button"
            aria-label={`去掉“${text}”`}
            onClick={() => setExtra((e) => e.filter((x) => x !== text))}
          >
            <X aria-hidden size={14} />
          </button>
        </li>
      ))}
    </ul>
  );
}

function NewCriterion({ editor }: { editor: NeedEditor }) {
  const { extra, setExtra, own, setOwn } = editor;
  return (
    <form
      className="pp-add"
      onSubmit={(event) => {
        event.preventDefault();
        const text = own.trim();
        if (text && !extra.includes(text)) setExtra((e) => [...e, text]);
        setOwn("");
      }}
    >
      <input
        value={own}
        onChange={(e) => setOwn(e.target.value)}
        placeholder="再加一个条件…"
        aria-label="再加一个条件"
      />
      <button type="submit" className="pp-btn" aria-label="加上这个条件" disabled={!own.trim()}>
        <Plus aria-hidden />
      </button>
    </form>
  );
}

/** “我理解的需求”：用户可以改重要程度、删掉不要的、加自己的条件，再“按这些条件再找” */
export function NeedCard(props: NeedProps) {
  const { need } = props;
  const editor = useNeedEditor(need);
  const { sent } = editor;
  const submit = submitNeed(props, editor);
  return (
    <section className="pp pp-need" aria-label="我理解的需求">
      <h3>我理解的需求</h3>
      <p className="pp-need-goal">{need.goal}</p>
      <ExistingCriteria editor={editor} />
      <AddedCriteria editor={editor} />
      {!sent && <NewCriterion editor={editor} />}
      <div className="pp-actions">
        <button type="button" className="pp-btn pp-btn-primary" disabled={sent} onClick={submit}>
          {sent ? "已按这些条件再找" : "按这些条件再找"}
        </button>
      </div>
    </section>
  );
}
