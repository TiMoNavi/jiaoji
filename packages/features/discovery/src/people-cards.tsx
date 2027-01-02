"use client";

/**
 * 对话里的找人界面（任务 43）：人物简卡、详情、对比表、“我理解的需求”、候选夹。
 * 都是展示组件：数据来自 SSE 的 ui.directive（见 packages/schema 的 UiDirective），内容全部由服务端按读者的权限生成。
 * 简卡只打开完整画像。先重新核对同场权限，再在详情里提供好友申请入口。
 * 产品页没有 Tailwind，样式在 people.css（pp- 前缀）。
 */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { PersonSlip } from "@jiaoji/blocks";
import type { PersonBrief, ShortlistView } from "@jiaoji/schema";
import {
  briefAvatar,
  briefLabels,
  briefText,
  ChatReason,
  type PeopleActions,
} from "./person-summary";
import "./people.css";

export type { PeopleActions } from "./person-summary";
export { PersonDetailDialog } from "./person-detail";
export { CompareTableView } from "./comparison";
export { NeedCard } from "./need";

function PersonBriefCard({
  person,
  index,
  actions,
}: {
  person: PersonBrief;
  index: number;
  actions: PeopleActions;
}) {
  const name = briefText(person.name) || "本场成员";
  const label = "第 " + (index + 1) + " 位 " + name;
  const avatar = briefAvatar(person, actions.eventId);
  return (
    <article className="pp-profile-tile" aria-label={label}>
      <button
        type="button"
        className="pp-open-profile"
        aria-label={`看${label}的详情`}
        onClick={() => actions.open(person)}
      >
        <PersonSlip
          name={name}
          avatar={avatar}
          tagline={briefText(person.tagline)}
          tags={briefLabels(person, actions.eventId)}
        />
      </button>
    </article>
  );
}

type StripProps = {
  title?: string;
  hasReply?: boolean;
  people: readonly PersonBrief[];
  actions: PeopleActions;
};

function usePeopleTrack(people: readonly PersonBrief[]) {
  const [track, setTrack] = useState<HTMLOListElement | null>(null);
  const [range, select] = useState({ start: 0, end: 1 });
  const [edges, setEdges] = useState({ left: false, right: false });
  useEffect(() => {
    const el = track;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1,
        right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      const { start, end } = visiblePeople(el);
      select((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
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
    el.scrollBy({ left: direction * trackStep(el) });
  }
  const scrollable = people.length > 1 && (edges.left || edges.right);
  return { setTrack, scrollable, edges, slide, visible: people.slice(range.start, range.end) };
}

function trackStep(el: HTMLOListElement) {
  if (el.children.length < 2) return 0;
  return (
    el.children[1]!.getBoundingClientRect().left - el.children[0]!.getBoundingClientRect().left
  );
}

// 桌面经常能并排放两位，滚到最右时最后一张只贴右边，不一定对齐左边的步长。
function visiblePeople(el: HTMLOListElement) {
  const total = el.children.length;
  const step = trackStep(el);
  if (!step || el.scrollWidth <= el.clientWidth + 1) return { start: 0, end: total };
  const gap = step - el.children[0]!.getBoundingClientRect().width;
  const count = Math.max(1, Math.floor((el.clientWidth + gap + 1) / step));
  const right = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
  const start = right ? total - count : Math.max(0, Math.round(el.scrollLeft / step));
  return { start, end: start + count };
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

export function PeopleStrip({ title, people, actions, hasReply }: StripProps) {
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
      {!hasReply && track.visible.map((person) => <ChatReason key={person.id} person={person} />)}
    </section>
  );
}

/** 候选夹只展示本人在这段对话中标记为感兴趣且仍可查看的人。 */
export function ShortlistCard({ view, actions }: { view: ShortlistView; actions: PeopleActions }) {
  if (view.people.length === 0) {
    return (
      <p className="pp pp-small" role="status">
        暂时没有可查看的人。你可以在对话里标记感兴趣的人。
      </p>
    );
  }
  return (
    <section className="pp" aria-label="候选夹">
      <h2 className="pp-title">你标记为感兴趣的人（{view.people.length}）</h2>
      <ul className="pp-list">
        {view.people.map((person, index) => (
          <li key={person.id}>
            <PersonBriefCard person={person} index={index} actions={actions} />
          </li>
        ))}
      </ul>
    </section>
  );
}
