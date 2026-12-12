"use client";

import { useCallback, useState } from "react";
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

/**
 * 渲染找人相关的 ui.directive：简卡、详情（在对话中间以对话框打开，不离开对话）、对比表、
 * “我理解的需求”、候选夹。选择题（ui.ask_choice）仍由对话页自己的选项卡处理。
 * 用户的点击通过 `say` 作为下一条用户消息回到对话；详情通过 `load` 直接请求 REST，不经过模型。
 */
export function PeopleDirectiveView({
  directive,
  say,
  load,
}: {
  directive: PeopleDirective;
  say: (text: string) => void;
  load: (id: string) => Promise<PersonDetail>;
}) {
  const [opened, setOpened] = useState<PersonBrief | undefined>(
    directive.tool === "ui.open_person" ? directive.args.person : undefined,
  );
  const open = useCallback((person: PersonBrief) => setOpened(person), []);
  const actions: PeopleActions = { say, open };
  const detail = (
    <PersonDetailDialog
      person={opened}
      {...(directive.tool === "ui.open_person" && directive.args.focus
        ? { focus: directive.args.focus }
        : {})}
      {...(directive.tool === "ui.open_person" && directive.args.intro_draft
        ? { introDraft: directive.args.intro_draft }
        : {})}
      load={load}
      onClose={() => setOpened(undefined)}
      actions={actions}
    />
  );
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
      return <CompareTableView table={directive.args} />;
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
