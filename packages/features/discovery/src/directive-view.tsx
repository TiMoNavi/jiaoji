"use client";

import { useState } from "react";
import type { PersonBrief, PersonDetail, UiDirective } from "@jiaoji/schema";
import {
  CompareTableView,
  NeedCard,
  PeopleStrip,
  PersonDetailDialog,
  ShortlistCard,
} from "./people-cards";
import type { PeopleActions } from "./people-cards";

const PEOPLE_TOOLS = [
  "ui.show_people",
  "ui.open_person",
  "ui.compare_people",
  "ui.show_need",
  "ui.show_shortlist",
] as const;
export type PeopleDirective = Extract<UiDirective, { tool: (typeof PEOPLE_TOOLS)[number] }>;
export const isPeopleDirective = (d: { tool?: unknown }): d is PeopleDirective =>
  PEOPLE_TOOLS.includes(d.tool as never);

type PeopleProps = {
  eventId?: string;
  allowIntroduce?: boolean;
  directive: PeopleDirective;
  say: (text: string) => void;
  load: (id: string, recommendationId?: string) => Promise<PersonDetail>;
};

function usePeopleDialog({ directive, load, eventId, allowIntroduce }: PeopleProps) {
  const [opened, setOpened] = useState<PersonBrief | undefined>(
    directive.tool === "ui.open_person" ? directive.args.person : undefined,
  );
  const [draft, setDraft] = useState(
    directive.tool === "ui.open_person" ? directive.args.intro_draft : undefined,
  );
  const actions: PeopleActions = {
    open(person) {
      setDraft(undefined);
      setOpened(person);
    },
    introduce:
      allowIntroduce === false || !eventId
        ? undefined
        : (person, draft) => {
            if (!person.recommendation_id) return;
            setDraft(draft ?? { draft_id: person.id, note: "" });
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
  return { actions, detail };
}

/**
 * 渲染找人相关的 ui.directive：简卡、详情（在对话上方打开画像）、对比表、
 * “我理解的需求”、候选夹。选择题（ui.ask_choice）仍由对话页自己的选项卡处理。
 * 修改找人条件通过 `say` 回到对话。打开详情和起草介绍直接使用所选人员的 ID。
 */
export function PeopleDirectiveView(props: PeopleProps) {
  const { directive, say } = props;
  const { actions, detail } = usePeopleDialog(props);
  switch (directive.tool) {
    case "ui.show_people":
      return (
        <>
          <PeopleStrip
            {...(directive.args.title ? { title: directive.args.title } : {})}
            people={directive.args.people}
            actions={actions}
          />
          {detail}
        </>
      );
    case "ui.open_person":
      return detail;
    case "ui.compare_people":
      return (
        <>
          <CompareTableView table={directive.args} actions={actions} />
          {detail}
        </>
      );
    case "ui.show_need":
      return <NeedCard need={directive.args} say={say} />;
    case "ui.show_shortlist":
      return (
        <>
          <ShortlistCard view={directive.args} actions={actions} />
          {detail}
        </>
      );
  }
}
