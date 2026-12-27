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
import { briefText, Identity, Reason, type PeopleActions } from "./person-summary";
import "./people.css";

export type { PeopleActions } from "./person-summary";
export { PersonDetailDialog } from "./person-detail";
export { CompareTableView } from "./comparison";
export { NeedCard } from "./need";

function OpenProfile({
  person,
  label,
  actions,
}: {
  person: PersonBrief;
  label: string;
  actions: PeopleActions;
}) {
  const summary = briefText(person.tagline);
  return (
    <button
      type="button"
      className="pp-open-profile"
      aria-label={`看${label}的详情`}
      onClick={() => actions.open(person)}
    >
      <Identity
        name={briefText(person.name) || "本场成员"}
        profile={person.page}
        eventId={actions.eventId}
      />
      {summary && <span className="pp-one-line">{summary}</span>}
      <Reason person={person} />
      <span className="pp-full-link">
        查看完整主页 <ChevronRight aria-hidden size={16} />
      </span>
    </button>
  );
}

function PersonBriefCard({
  person,
  index,
  actions,
  draft,
}: {
  person: PersonBrief;
  index: number;
  actions: PeopleActions;
  draft?: ShortlistView["drafts"][number];
}) {
  const name = briefText(person.name) || "本场成员";
  const label = `第 ${index + 1} 位 ${name}`;
  return (
    <article className="pp-profile-tile" aria-label={label}>
      <OpenProfile label={label} person={person} actions={actions} />
      {actions.introduce && person.recommendation_id && (
        <button
          type="button"
          className="pp-btn pp-btn-primary"
          aria-label={draft ? `查看给${name}的介绍草稿` : `我想认识${label}`}
          onClick={() => actions.introduce?.(person, draft)}
        >
          {draft ? "检查介绍草稿" : "想认识 TA"} <ArrowRight aria-hidden />
        </button>
      )}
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
  if (!people.length)
    return (
      <p className="pp pp-small" role="status">
        暂时没有合适的人。试试换个方向，或补充想一起做的事。
      </p>
    );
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
        {view.people.map((person, index) => {
          const draft = view.drafts.find((d) => d.person_id === person.id);
          return (
            <li key={person.id}>
              <PersonBriefCard person={person} index={index} draft={draft} actions={actions} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
