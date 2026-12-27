"use client";

/**
 * 对话里的找人界面（任务 43）：人物简卡、详情、对比表、“我理解的需求”、候选夹。
 * 都是展示组件：数据来自 SSE 的 ui.directive（见 packages/schema 的 UiDirective），内容全部由服务端按读者的权限生成。
 * 简卡按用户 ID 打开详情和介绍草稿，只有用户确认才会提交介绍请求。
 * 产品页没有 Tailwind，样式在 people.css（pp- 前缀）。
 */
import { useEffect, useState } from "react";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import type { PersonBrief, ShortlistView } from "@jiaoji/schema";
import { aboutText, Identity, type PeopleActions } from "./person-summary";
import "./people.css";

export type { PeopleActions } from "./person-summary";
export { PersonDetailDialog } from "./person-detail";
export { CompareTableView } from "./comparison";
export { NeedCard } from "./need";

const initial = (name: string) => [...name].at(-1) ?? "?";
function Face({ name, onClick }: { name: string; onClick?: () => void }) {
  if (onClick) {
    return (
      <button
        type="button"
        className="pp-face pp-face-button"
        aria-label={`查看${name}的用户画像`}
        onClick={onClick}
      >
        {initial(name)}
      </button>
    );
  }
  return (
    <span className="pp-face" aria-hidden>
      {initial(name)}
    </span>
  );
}

function PersonBriefCard({
  person,
  index,
  actions,
}: {
  person: PersonBrief;
  index: number;
  actions: PeopleActions;
}) {
  const label = `第 ${index + 1} 位 ${person.name}`;
  return (
    <article className="pp-profile-tile" aria-label={label}>
      <Identity name={person.name} profile={person.page} angle={person.angle} />
      <div className="pp-profile-tile-about">
        <span>关于我</span>
        <p>{aboutText(person.page) || person.tagline || "还没有填写关于我"}</p>
      </div>
      <div className="pp-profile-tile-actions">
        <button
          type="button"
          className="pp-btn"
          aria-label={`看${label}的详情`}
          onClick={() => actions.open(person)}
        >
          看详情 <ChevronRight aria-hidden />
        </button>
        {actions.introduce && (
          <button
            type="button"
            className="pp-btn pp-btn-primary"
            aria-label={`我想认识${label}`}
            onClick={() => actions.introduce?.(person)}
          >
            想认识 TA <ArrowRight aria-hidden />
          </button>
        )}
      </div>
    </article>
  );
}

type StripProps = {
  title?: string;
  people: readonly PersonBrief[];
  actions: PeopleActions;
};

function usePeopleTrack(people: readonly PersonBrief[]) {
  const [track, setTrack] = useState<HTMLOListElement | null>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = track;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1,
        right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [track, people.length]);
  function slide(direction: number) {
    const el = track;
    if (!el || el.children.length < 2) return;
    const step =
      el.children[1]!.getBoundingClientRect().left - el.children[0]!.getBoundingClientRect().left;
    el.scrollBy({ left: direction * step });
  }
  const scrollable = people.length > 1 && (edges.left || edges.right);
  return { setTrack, scrollable, edges, slide };
}

function StripControls({ track }: { track: ReturnType<typeof usePeopleTrack> }) {
  const { edges, slide } = track;
  return (
    <div>
      <button type="button" aria-label="上一位" disabled={!edges.left} onClick={() => slide(-1)}>
        <ChevronLeft size={16} />
      </button>
      <button type="button" aria-label="下一位" disabled={!edges.right} onClick={() => slide(1)}>
        <ChevronRight size={16} />
      </button>
    </div>
  );
}

export function PeopleStrip({ title, people, actions }: StripProps) {
  const track = usePeopleTrack(people);
  const { setTrack, scrollable, slide } = track;
  return (
    <section className="pp pp-strip" aria-label={title ?? "推荐的人"}>
      {(title || scrollable) && (
        <div className="pp-strip-bar">
          <h2 className="pp-title">{title || `推荐 ${people.length} 人`}</h2>
          {scrollable && <StripControls track={track} />}
        </div>
      )}
      <ol
        ref={setTrack}
        className="pp-track"
        tabIndex={scrollable ? 0 : undefined}
        onKeyDown={(e) => {
          if (scrollable && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            e.preventDefault();
            slide(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        {people.map((person, index) => (
          <li key={person.id}>
            <PersonBriefCard person={person} index={index} actions={actions} />
          </li>
        ))}
      </ol>
    </section>
  );
}

type ShortlistEntryProps = {
  person: ShortlistView["people"][number];
  draft: ShortlistView["drafts"][number] | undefined;
  actions: PeopleActions;
};

function ShortlistEntry({ person, draft, actions }: ShortlistEntryProps) {
  return (
    <li>
      <article className="pp-card" aria-label={person.name}>
        <div className="pp-shortlist-head">
          <Face name={person.name} onClick={() => actions.open(person)} />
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
          return <ShortlistEntry key={person.id} person={person} draft={draft} actions={actions} />;
        })}
      </ul>
    </section>
  );
}
