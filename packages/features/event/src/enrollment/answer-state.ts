import { useRef, useState } from "react";
import type { RegistrationSubmitInput } from "@jiaoji/schema";
import { answerList, missingRequired, requiresConsent, type AnswerValue } from "./answers";
import { saveDraft, submitAnswers, retryTicket, type Participant } from "./data";
import { verifyOwner, type AdmissionContext } from "./context";
import type { EnabledMine } from "./read";
import { prepareAnswers, questionProblem } from "./reuse";

export type ReturningMember = { eventId: string; userId: string };

function useInput(mine: EnabledMine, context: AdmissionContext) {
  const [plan] = useState(() => prepareAnswers(mine, context));
  const [values, setValues] = useState(plan.values);
  const [consent, setConsent] = useState(false);
  const [saved, setSaved] = useState(plan.resume);
  function update(id: string, value: AnswerValue) {
    setValues((previous) => new Map(previous).set(id, value));
    setSaved(false);
    setConsent(false);
  }
  const answers = answerList(mine.form, values);
  const needConsent = requiresConsent(answers, mine.prefill);
  const changed = values !== plan.values;
  return {
    plan,
    values,
    update,
    consent,
    setConsent,
    saved,
    setSaved,
    answers,
    needConsent,
    changed,
  };
}

type Inputs = ReturnType<typeof useInput>;

function validate(mine: EnabledMine, local: Inputs) {
  const missing = missingRequired(mine.form, local.answers);
  if (missing) throw new Error("请先回答「" + missing + "」。");
  for (const question of local.plan.active) {
    const message = questionProblem(question, local.values.get(question.id));
    if (message) throw new Error("「" + question.label + "」" + message);
  }
  if (local.needConsent && !local.consent) throw new Error("请核对并确认沿用的名单建议。");
}

export function useAnswers(mine: EnabledMine, participant: Participant, context: AdmissionContext) {
  const local = useInput(mine, context);
  const [submitted, setSubmitted] = useState(false);
  const previous = useRef<RegistrationSubmitInput>(undefined);
  const { answers, consent, needConsent, saved } = local;
  const packet = { version: mine.form.version, answers };
  const userId = context.account?.id;
  const returning =
    local.plan.returning && userId ? { userId, eventId: participant.eventId } : undefined;
  const canDraft = !mine.correction_of && !saved && !submitted;
  async function draft() {
    if (!canDraft) return;
    await verifyOwner(userId);
    await saveDraft(participant, packet);
    local.setSaved(true);
  }
  async function submit() {
    validate(mine, local);
    const ticket = retryTicket(
      previous.current,
      packet,
      needConsent && consent,
      mine.correction_of,
    );
    if (previous.current !== ticket) await draft();
    await verifyOwner(userId);
    previous.current = ticket;
    await submitAnswers(participant, ticket);
    setSubmitted(true);
  }
  return { ...local, submitted, canDraft, draft, submit, returning };
}

export type AnswerState = ReturnType<typeof useAnswers>;
