"use client";

import { useCallback, useState } from "react";
import type { PersonBrief, PersonDetail, UiDirective } from "@jiaoji/schema";
import { ChoiceCard, PeopleStrip, PersonDetailDialog } from "./people-cards";
import type { PeopleActions } from "./people-cards";

type Directive = Extract<
  UiDirective,
  { tool: "ui.show_people" | "ui.open_person" | "ui.ask_choice" }
>;
export const isPeopleDirective = (d: UiDirective): d is Directive =>
  d.tool === "ui.show_people" || d.tool === "ui.open_person" || d.tool === "ui.ask_choice";

/**
 * 渲染找人相关的 ui.directive：简卡（ui.show_people）、选择题（ui.ask_choice）、
 * 详情（ui.open_person，在对话中间以对话框打开，不离开对话）。
 * 工作台壳（14）收到 SSE 事件后，对这三类 tool 交给本组件；其余指令由壳处理。
 */
export function PeopleDirectiveView({
  directive,
  say,
  load,
  answered,
}: {
  directive: Directive;
  say: (text: string) => void;
  load: (id: string) => Promise<PersonDetail>;
  /** 这道选择题用户已经答过的内容（来自后续的用户消息） */
  answered?: string;
}) {
  const [opened, setOpened] = useState<PersonBrief | undefined>(
    directive.tool === "ui.open_person" ? directive.args.person : undefined,
  );
  const open = useCallback((person: PersonBrief) => setOpened(person), []);
  const actions: PeopleActions = { say, open };
  if (directive.tool === "ui.ask_choice") {
    return (
      <ChoiceCard
        question={directive.args.question}
        options={directive.args.options}
        multi={directive.args.multi}
        allowOther={directive.args.allow_other}
        {...(answered !== undefined ? { answered } : {})}
        onSubmit={say}
      />
    );
  }
  return (
    <>
      {directive.tool === "ui.show_people" && (
        <PeopleStrip
          {...(directive.args.title ? { title: directive.args.title } : {})}
          people={directive.args.people}
          actions={actions}
        />
      )}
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
    </>
  );
}
