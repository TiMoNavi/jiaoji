"use client";

import { useCallback, useEffect, useState } from "react";
import type { PersonBrief, PersonDetail, UiDirective, SkillChartRef } from "@jiaoji/schema";
import {
  CompareTableView,
  NeedCard,
  PeopleStrip,
  PersonDetailDialog,
  ShortlistCard,
} from "./people-cards";
import type { PeopleActions } from "./people-cards";
import { SkillChartCard } from "./skill-chart";

const PEOPLE_TOOLS = [
  "ui.show_people",
  "ui.open_person",
  "ui.compare_people",
  "ui.show_need",
  "ui.show_shortlist",
  "ui.show_skills",
] as const;
export type PeopleDirective = Extract<UiDirective, { tool: (typeof PEOPLE_TOOLS)[number] }>;
export const isPeopleDirective = (d: { tool?: unknown }): d is PeopleDirective =>
  PEOPLE_TOOLS.includes(d.tool as never);

type PeopleProps = {
  eventId?: string;
  conversationId?: string;
  userId?: string;
  allowIntroduce?: boolean;
  hasReply?: boolean;
  conclusion?: string;
  directive: PeopleDirective;
  claimOpen?: () => boolean;
  say: (text: string) => void;
  load: (id: string, recommendationId?: string, signal?: AbortSignal) => Promise<PersonDetail>;
};

function usePersonRequest({ directive, claimOpen, allowIntroduce, eventId }: PeopleProps) {
  const [opened, setOpened] = useState<PersonBrief>();
  const [draft, setDraft] = useState<{ draft_id: string; note: string }>();
  const request = directive.tool === "ui.open_person" ? directive.args : undefined;
  const reopen = useCallback(() => {
    const permitted = eventId && allowIntroduce !== false && request?.person.recommendation_id;
    setDraft(
      permitted && request?.application && !request.intro_draft
        ? { draft_id: request.person.id, note: "" }
        : undefined,
    );
    setOpened(request?.person);
  }, [request, allowIntroduce, eventId]);
  useEffect(() => {
    if (
      !request ||
      request.intro_draft ||
      !claimOpen?.() ||
      document.hidden ||
      document.querySelector("dialog[open]")
    )
      return;
    reopen();
  }, [request, claimOpen, reopen]);
  return { opened, setOpened, draft, setDraft, reopen };
}

function usePeopleDialog(props: PeopleProps) {
  const { directive, load, eventId, allowIntroduce } = props;
  const { opened, setOpened, draft, setDraft, reopen } = usePersonRequest(props);
  const actions: PeopleActions = {
    eventId,
    open(person) {
      setDraft(undefined);
      setOpened(person);
    },
    introduce:
      allowIntroduce === false || !eventId
        ? undefined
        : (person) => {
            if (!person.recommendation_id) return;
            setDraft({ draft_id: person.id, note: "" });
            setOpened(person);
          },
  };
  const detail = opened && (
    <PersonDetailDialog
      eventId={eventId}
      person={opened}
      {...(directive.tool === "ui.open_person" && directive.args.focus
        ? { focus: directive.args.focus }
        : {})}
      {...(draft ? { introDraft: draft } : {})}
      load={load}
      onClose={() => setOpened(undefined)}
      actions={actions}
    />
  );
  return { actions, detail, reopen };
}

/**
 * 渲染找人相关的 ui.directive：简卡、详情（在对话上方打开画像）、对比表、
 * “我理解的需求”、候选夹。选择题（ui.ask_choice）仍由对话页自己的选项卡处理。
 * 修改找人条件通过 `say` 回到对话。申请只打开独立窗口，旧对话里的草稿不能回填。
 */
export function PeopleDirectiveView(props: PeopleProps) {
  const { actions, detail, reopen } = usePeopleDialog(props);
  return (
    <>
      {card(props, actions, reopen)}
      {detail}
    </>
  );
}
function card(props: PeopleProps, actions: PeopleActions, reopen: () => void) {
  const { directive, say } = props;
  switch (directive.tool) {
    case "ui.show_people":
      return (
        <PeopleStrip
          {...(directive.args.title ? { title: directive.args.title } : {})}
          people={directive.args.people}
          hasReply={props.hasReply}
          actions={actions}
        />
      );
    case "ui.open_person":
      return (
        <div className="pp">
          <button type="button" className="pp-btn" onClick={reopen}>
            {directive.args.application &&
            !directive.args.intro_draft &&
            directive.args.person.recommendation_id &&
            actions.introduce
              ? "打开申请窗"
              : "查看这位成员的主页"}
          </button>
        </div>
      );
    case "ui.compare_people":
      return <CompareTableView table={directive.args} actions={actions} />;
    case "ui.show_need":
      return <NeedCard need={directive.args} say={say} />;
    case "ui.show_shortlist":
      return <ShortlistCard view={{ ...directive.args, drafts: [] }} actions={actions} />;
    case "ui.show_skills":
      return chartCard(props, directive.args);
  }
}

function chartCard(
  { userId, eventId, conversationId, directive, conclusion }: PeopleProps,
  chart: SkillChartRef,
) {
  if (!userId || chart.event_id !== eventId || chart.conversation_id !== conversationId)
    return null;
  const key = [
    userId,
    eventId,
    conversationId,
    chart.kind,
    chart.person_id,
    directive.directive_id,
  ].join(":");
  return (
    <SkillChartCard
      key={key}
      chart={chart}
      userId={userId}
      stamp={directive.directive_id}
      conclusion={conclusion}
    />
  );
}
