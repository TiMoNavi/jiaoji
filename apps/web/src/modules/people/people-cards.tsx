"use client";

/**
 * 对话里的找人界面（任务 43）：人物简卡、详情、对比表、“我理解的需求”、候选夹。
 * 都是展示组件：数据来自 SSE 的 ui.directive（见 packages/schema 的 UiDirective），内容全部由服务端按读者的权限生成。
 * 用户的点击通过 `say` 作为下一条用户消息回到对话里。联系方式不在任何数据里，这里也没有展示联系方式的位置。
 * 产品页没有 Tailwind，样式在 people.css（pp- 前缀）。
 */
import { useEffect, useRef, useState } from "react";
import { ArrowRight, MessageCircle, Plus, Quote, X } from "lucide-react";
import type {
  CompareTable,
  NeedView,
  PersonBrief,
  PersonDetail,
  ShortlistView,
} from "@jiaoji/schema";
import "./people.css";

const FIT_LABEL = { direct: "对口", partial: "比较接近", weak: "最接近" } as const;
const LEVEL_MARK = ["✗", "△", "○", "✓"] as const;
const LEVEL_TEXT = ["没写到", "只沾边或自述", "写了内容", "具体、可核对"] as const;
const IMPORTANCE_TEXT = { must: "必须", important: "重要", nice: "加分" } as const;

export interface PeopleActions {
  /** 在对话里说一句话（选择题的答案、“我想认识第 N 位”等），作为下一条用户消息发出 */
  say: (text: string) => void;
  /** 打开某个人的详情 */
  open: (person: PersonBrief) => void;
}

const initial = (name: string) => [...name].at(-1) ?? "?";

function Face({ name }: { name: string }) {
  return (
    <span className="pp-face" aria-hidden>
      {initial(name)}
    </span>
  );
}

export function PersonBriefCard({
  person,
  index,
  actions,
}: {
  person: PersonBrief;
  index?: number;
  actions: PeopleActions;
}) {
  const label = index === undefined ? person.name : `第 ${index + 1} 位 ${person.name}`;
  return (
    <article className="pp-card" aria-label={label}>
      <div className="pp-head">
        <Face name={person.name} />
        <div className="pp-who">
          <h3 className="pp-name">
            {index !== undefined && <span className="pp-no">{index + 1}</span>}
            {person.name}
            {person.angle && <span className="pp-badge">{person.angle}</span>}
            {person.fit && person.fit !== "direct" && (
              <span className="pp-badge pp-badge-quiet">{FIT_LABEL[person.fit]}</span>
            )}
          </h3>
          {person.tagline && <p className="pp-tagline">{person.tagline}</p>}
        </div>
      </div>
      {person.reason && <p className="pp-reason">{person.reason}</p>}
      {person.evidence && (
        <blockquote className="pp-quote">
          <Quote aria-hidden />
          <span>
            <span className="sr-only">TA 自己写的：</span>
            {person.evidence}
          </span>
        </blockquote>
      )}
      {person.note && <p className="pp-note">{person.note}</p>}
      {person.opener && (
        <p className="pp-opener">
          <MessageCircle aria-hidden />
          <span>
            <span className="sr-only">可以这样开场：</span>
            {person.opener}
          </span>
        </p>
      )}
      {person.tags.length > 0 && (
        <ul className="pp-tags" aria-label="标签">
          {person.tags.map((tag) => (
            <li key={tag}>{tag}</li>
          ))}
        </ul>
      )}
      <div className="pp-actions">
        <button
          type="button"
          className="pp-btn"
          aria-label={`看${label}的详情`}
          onClick={() => actions.open(person)}
        >
          看详情
        </button>
        <button
          type="button"
          className="pp-btn pp-btn-primary"
          aria-label={`我想认识${label}`}
          onClick={() =>
            actions.say(`我想认识${index === undefined ? person.name : `第 ${index + 1} 位`}`)
          }
        >
          想认识 TA <ArrowRight aria-hidden />
        </button>
      </div>
    </article>
  );
}

export function PeopleStrip({
  title,
  people,
  actions,
}: {
  title?: string;
  people: readonly PersonBrief[];
  actions: PeopleActions;
}) {
  return (
    <section className="pp" aria-label={title ?? "推荐的人"}>
      {title && <h2 className="pp-title">{title}</h2>}
      <ol className="pp-list">
        {people.map((person, index) => (
          <li key={person.id}>
            <PersonBriefCard person={person} index={index} actions={actions} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** 详情：TA 自己写的资料（按栏目分组）+ 这次的逐条对照；在对话中间以对话框打开 */
export function PersonDetailDialog({
  person,
  focus,
  introDraft,
  load,
  onClose,
  actions,
}: {
  person: PersonBrief | undefined;
  focus?: string;
  /** 起草好的介绍（用户确认后才发出，发送由 24 实现） */
  introDraft?: { draft_id: string; note: string };
  load: (id: string) => Promise<PersonDetail>;
  onClose: () => void;
  actions: Pick<PeopleActions, "say">;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "error"; message: string }
    | { status: "ok"; detail: PersonDetail }
  >({ status: "loading" });
  const id = person?.id;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (person && !element.open) element.showModal();
    if (!person && element.open) element.close();
  }, [person]);

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setState({ status: "loading" });
    load(id).then(
      (detail) => alive && setState({ status: "ok", detail }),
      (error: unknown) =>
        alive &&
        setState({ status: "error", message: error instanceof Error ? error.message : "打不开" }),
    );
    return () => {
      alive = false;
    };
  }, [id, load]);

  const detail = state.status === "ok" ? state.detail : undefined;
  const groups = new Map<string, PersonDetail["facts"]>();
  for (const fact of detail?.facts ?? []) {
    groups.set(fact.block, [...(groups.get(fact.block) ?? []), fact]);
  }
  return (
    <dialog ref={dialog} className="pp pp-dialog" aria-label={person?.name} onClose={onClose}>
      {person && (
        <div className="pp-dialog-body">
          <button type="button" className="pp-btn pp-close" aria-label="关闭" onClick={onClose}>
            <X aria-hidden />
          </button>
          <div className="pp-head">
            <Face name={person.name} />
            <div className="pp-who">
              <h2>{person.name}</h2>
              <p className="pp-tagline">{person.tagline || "TA 自己写的资料"}</p>
            </div>
          </div>
          {state.status === "loading" && <p role="status">正在打开…</p>}
          {state.status === "error" && (
            <p role="alert" className="pp-error">
              {state.message}
            </p>
          )}
          {detail?.coverage && detail.coverage.length > 0 && (
            <section className="pp-block" aria-label="对照你的要求">
              <h3>对照你要的几点</h3>
              <ul className="pp-cover">
                {detail.coverage.map((item) => (
                  <li key={item.text}>
                    <span aria-hidden className="pp-level">
                      {LEVEL_MARK[item.level]}
                    </span>
                    <span className="sr-only">{LEVEL_TEXT[item.level]}：</span>
                    {item.text}
                    <span className="pp-small"> · {IMPORTANCE_TEXT[item.importance]}</span>
                    {item.quote && <div className="pp-small">「{item.quote}」</div>}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {[...groups].map(([block, facts]) => (
            <section key={block} className="pp-block" aria-label={block}>
              <h3>{block}</h3>
              <ul className="pp-facts">
                {facts.map((fact) => (
                  <li key={fact.id} {...(fact.id === focus ? { "data-focus": "" } : {})}>
                    {fact.text}
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {introDraft && (
            <section className="pp-block" aria-label="介绍草稿">
              <h3>介绍草稿</h3>
              <p className="pp-draft">{introDraft.note}</p>
              <p className="pp-small">
                这只是草稿。点“发送介绍请求”才会发出，对方本人确认后你们才能说上话。
              </p>
            </section>
          )}
          <div className="pp-actions">
            {introDraft ? (
              <button
                type="button"
                className="pp-btn pp-btn-primary"
                disabled
                title="发送由介绍请求功能提供（任务 24）"
              >
                发送介绍请求
              </button>
            ) : (
              <button
                type="button"
                className="pp-btn pp-btn-primary"
                onClick={() => {
                  actions.say(`我想认识${person.name}`);
                  onClose();
                }}
              >
                想认识 TA
              </button>
            )}
            <button type="button" className="pp-btn" onClick={onClose}>
              回到对话
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}

/** 并排对比：行是这次的判断标准，列是被比较的人；没评过的格子留空 */
export function CompareTableView({ table }: { table: CompareTable }) {
  return (
    <section className="pp" aria-label="并排对比">
      <h2 className="pp-title">{table.focus ? `按「${table.focus}」对比` : "并排对比"}</h2>
      <div className="pp-scroll">
        <table className="pp-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">判断标准</span>
              </th>
              {table.people.map((person) => (
                <th key={person.id} scope="col">
                  {person.name}
                  {person.tagline && <span className="pp-cell-quote">{person.tagline}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row) => (
              <tr key={row.text}>
                <th scope="row">
                  {row.text}
                  <span className="pp-cell-quote">{IMPORTANCE_TEXT[row.importance]}</span>
                </th>
                {row.cells.map((cell, i) => (
                  <td key={table.people[i]?.id ?? i}>
                    {cell ? (
                      <>
                        <span aria-hidden className="pp-level">
                          {LEVEL_MARK[cell.level]}
                        </span>
                        <span className="sr-only">{LEVEL_TEXT[cell.level]}</span>
                        {cell.quote && <span className="pp-cell-quote">「{cell.quote}」</span>}
                      </>
                    ) : (
                      <span className="pp-cell-none">—</span>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

type Importance = keyof typeof IMPORTANCE_TEXT;
type Draft = { id: string; text: string; importance: Importance }[];

/** “我理解的需求”：用户可以改重要程度、删掉不要的、加自己的条件，再“按这些条件再找” */
export function NeedCard({ need, say }: { need: NeedView; say: (text: string) => void }) {
  const [angles, setAngles] = useState(
    need.angles.map((a) => ({ ...a, criteria: a.criteria.map((c) => ({ ...c })) as Draft })),
  );
  const [extra, setExtra] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [sent, setSent] = useState(false);

  const update = (a: string, c: string, change: (item: Draft[number]) => Draft[number] | null) =>
    setAngles((now) =>
      now.map((angle) =>
        angle.id === a
          ? {
              ...angle,
              criteria: angle.criteria.flatMap((item) =>
                item.id === c ? (change(item) ? [change(item)!] : []) : [item],
              ),
            }
          : angle,
      ),
    );
  const submit = () => {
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
  return (
    <section className="pp pp-need" aria-label="我理解的需求">
      <h3>我理解的需求</h3>
      <p className="pp-need-goal">{need.goal}</p>
      {angles.map((angle) => (
        <div key={angle.id} className="pp-angle">
          <p className="pp-angle-name">{angle.label}</p>
          <ul className="pp-crit">
            {angle.criteria.map((c) => (
              <li key={c.id}>
                <span>{c.text}</span>
                <select
                  aria-label={`${c.text}的重要程度`}
                  value={c.importance}
                  disabled={sent}
                  onChange={(e) =>
                    update(angle.id, c.id, (item) => ({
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
                  aria-label={`去掉“${c.text}”`}
                  disabled={sent}
                  onClick={() => update(angle.id, c.id, () => null)}
                >
                  <X aria-hidden size={14} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {extra.length > 0 && (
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
      )}
      {!sent && (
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
      )}
      <div className="pp-actions">
        <button type="button" className="pp-btn pp-btn-primary" disabled={sent} onClick={submit}>
          {sent ? "已按这些条件再找" : "按这些条件再找"}
        </button>
      </div>
    </section>
  );
}

/** 候选夹：想认识的人和起草过的介绍 */
export function ShortlistCard({ view, actions }: { view: ShortlistView; actions: PeopleActions }) {
  if (view.people.length === 0) {
    return (
      <p className="pp pp-small" role="status">
        还没有标记“想认识”的人。
      </p>
    );
  }
  return (
    <section className="pp" aria-label="候选夹">
      <h2 className="pp-title">你想认识的人（{view.people.length}）</h2>
      <ul className="pp-list">
        {view.people.map((person) => {
          const draft = view.drafts.find((d) => d.person_id === person.id);
          return (
            <li key={person.id}>
              <article className="pp-card" aria-label={person.name}>
                <div className="pp-head">
                  <Face name={person.name} />
                  <div className="pp-who">
                    <h3 className="pp-name">{person.name}</h3>
                    {person.tagline && <p className="pp-tagline">{person.tagline}</p>}
                  </div>
                </div>
                {draft ? (
                  <p className="pp-draft">
                    <span className="pp-small">介绍草稿（还没发出）：</span>
                    {draft.note}
                  </p>
                ) : (
                  <p className="pp-small">还没有起草介绍。</p>
                )}
                <div className="pp-actions">
                  <button type="button" className="pp-btn" onClick={() => actions.open(person)}>
                    看详情
                  </button>
                </div>
              </article>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
