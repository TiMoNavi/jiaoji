import { useEffect, useState } from "react";
import type { RegistrationQuestion } from "@jiaoji/schema";
import type { AdmissionContext } from "./context";
import type { Participant } from "./data";
import type { EnabledMine } from "./read";
import type { AnswerState } from "./answer-state";
import { questionProblem } from "./reuse";
import { useEnrollmentViewport } from "./viewport";

export type WalkProps = {
  mine: EnabledMine;
  context: AdmissionContext;
  participant: Participant;
  sheet: AnswerState;
  busy: boolean;
  flow?: {
    label: string;
    title?: string;
    reapplyHint?: string;
    approval?: boolean;
    mode?: "roster" | "pending";
    onExit?: () => void;
  };
  run: (work: () => Promise<void>) => Promise<void>;
  reload: () => void;
  submit: () => Promise<void>;
  proceed: () => Promise<void>;
};
function useCursor({ sheet, flow, mine }: WalkProps) {
  const { plan } = sheet;
  const welcome = !mine.correction_of && (!!flow || plan.prompts.length < plan.active.length);
  const first = welcome ? -1 : 0;
  const initial = plan.resume ? plan.start : first;
  const [position, go] = useState(initial);
  const [editing, edit] = useState<RegistrationQuestion>();
  const question = editing ?? plan.prompts[position];
  const total = plan.prompts.length + 1 - first;
  const index = position - first + 1;
  function move(delta: number) {
    if (editing) edit(undefined);
    else go((current) => current + delta);
  }
  const start = position === -1 && !editing;
  const reapplyHint =
    !editing && position === initial && !mine.correction_of ? flow?.reapplyHint : undefined;
  return { question, editing, edit, index, total, move, start, reapplyHint };
}

export function useStep(props: WalkProps) {
  const cursor = useCursor(props);
  const { run, sheet, submit } = props;
  const { question, move } = cursor;
  const value = question && sheet.values.get(question.id);
  const issue = question ? questionProblem(question, value) : "";
  const final = !question && !cursor.start;
  function advance(delta: number) {
    if (delta === 1 && issue) return;
    return run(async () => {
      if (delta === 1 && final) return submit();
      if (sheet.canDraft && (sheet.changed || sheet.answers.length > 0)) await sheet.draft();
      move(delta);
    });
  }
  return { ...cursor, value, issue, final, advance };
}

export type Step = ReturnType<typeof useStep>;

export function useWalkFrame(props: WalkProps, step: Step) {
  const frame = useEnrollmentViewport<HTMLFormElement>();
  const { sheet, run, busy, reload } = props;
  const pending = sheet.canDraft && sheet.changed;
  function exit() {
    void run(async () => {
      if (pending) await sheet.draft();
      if (props.flow?.onExit) return props.flow.onExit();
      const dialog = frame.current?.closest("dialog");
      if (dialog?.open) dialog.close();
      else reload();
    });
  }
  useEffect(() => {
    const dialog = frame.current?.closest("dialog");
    function cancel(e: Event) {
      if (busy || (!pending && !props.flow?.onExit)) return;
      e.preventDefault();
      exit();
    }
    dialog?.addEventListener("cancel", cancel);
    return () => dialog?.removeEventListener("cancel", cancel);
  });
  useEffect(() => {
    const form = frame.current;
    const dialog = form?.closest("dialog");
    if (dialog) dialog.scrollTop = 0;
    const page = form?.querySelector<HTMLElement>(".en-walk-page");
    if (page) {
      page.scrollTop = 0;
      page.focus({ preventScroll: true });
    }
  }, [step.index, step.editing]);
  return { frame, exit, pending };
}
