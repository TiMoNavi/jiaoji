import type { RegistrationSubmissions } from "@jiaoji/schema";
import { useCallback } from "react";
import { answerText } from "../../enrollment/answers";
import { loadForm, readResponses } from "../../enrollment/data";
import { useReload } from "../live";
import { useResource } from "../resources";

export type Excerpt = { question: string; answer: string };

export function excerpts(data: RegistrationSubmissions) {
  const result = new Map<string, Excerpt>();
  const questions =
    data.form?.questions.filter((item) => item.active && item.target !== "contact") ?? [];
  for (const { user_id, answers } of data.items) {
    const question = questions.find(({ id }) =>
      answers.some((answer) => answer.question_id === id),
    );
    if (question)
      result.set(user_id, { question: question.label, answer: answerText(question, answers) });
  }
  return result;
}

export function useExcerpts(eventId: string, enabled: boolean, revision: number) {
  const read = useCallback(
    async (signal: AbortSignal) => {
      if (!enabled) return;
      const { form } = await loadForm(eventId);
      if (signal.aborted || !form?.enabled) return;
      return excerpts(await readResponses(eventId, form.version));
    },
    [eventId, enabled],
  );
  const resource = useResource(read);
  useReload(revision, resource.refresh);
  return resource;
}
