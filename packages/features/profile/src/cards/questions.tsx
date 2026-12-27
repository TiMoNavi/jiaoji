import { useContext, useState } from "react";
import { Check } from "lucide-react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { api, errorText } from "@jiaoji/api-client";
import { InterviewEvent } from "./evidence";
import { draftPath } from "../draft-path";
import type { DraftView } from "../use-draft";
import type { Actions, Ask } from "./inputs";

type AskProps = { round: number; args: Ask; answer?: string } & Actions;
type AnswerState = ReturnType<typeof useAnswerState>;

function useAnswerState({ round, args }: AskProps) {
  const { turn, waiting, send } = useContext(ChatContext);
  const [chosen, setChosen] = useState<string[][]>(() => args.questions.map(() => []));
  const [own, setOwn] = useState("");
  const [state, setState] = useState<"open" | "sending" | "done">("open");
  const [error, setError] = useState("");
  const live = state === "open" && turn === round && !waiting;

  const toggle = (q: number, label: string, multi: boolean) => {
    if (!live) return;
    setChosen((all) =>
      all.map((now, i) =>
        i !== q
          ? now
          : multi
            ? now.includes(label)
              ? now.filter((x) => x !== label)
              : [...now, label]
            : [label],
      ),
    );
  };
  const ready = chosen.every((c) => c.length > 0) || own.trim().length > 0;
  return { turn, send, chosen, own, setOwn, state, setState, error, setError, live, toggle, ready };
}

function submitAnswers({ args, apply }: AskProps, form: AnswerState, eventId?: string) {
  const { live, ready, setState, setError, chosen, own, send } = form;
  return async () => {
    if (!live || !ready) return;
    setState("sending");
    setError("");
    try {
      // 只有带 writes 的选项才写进页面；其余的只是回答，交给 AI 往下问
      const writing = args.questions.flatMap((q, i) =>
        chosen[i]!.filter((label) => q.options.find((o) => o.label === label)?.writes_text),
      );
      if (writing.length)
        apply(
          await api<DraftView>(
            draftPath(`cards/${encodeURIComponent(args.card_id)}/pick`, eventId),
            "POST",
            {
              choices: writing,
            },
            AbortSignal.timeout(15000),
          ),
        );
      const said = args.questions
        .map((q, i) =>
          chosen[i]!.length ? `${q.header ?? q.question}：${chosen[i]!.join("、")}` : "",
        )
        .filter(Boolean);
      if (own.trim()) said.push(`补充：${own.trim()}`);
      setState("done");
      send(said.join("；"), []);
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  };
}

type QuestionProps = {
  question: Ask["questions"][number];
  index: number;
  form: AnswerState;
};

function Question({ question, index, form }: QuestionProps) {
  const { chosen, live, toggle } = form;
  return (
    <div>
      <header>
        <b>{question.question}</b>
        <span>{question.multi ? "可多选" : "选一个"}</span>
      </header>
      <div role="listbox" aria-multiselectable={question.multi}>
        {question.options.map((option, i) => (
          <button
            key={option.label}
            type="button"
            role="option"
            aria-selected={chosen[index]!.includes(option.label)}
            data-on={chosen[index]!.includes(option.label) || undefined}
            disabled={!live}
            onClick={() => toggle(index, option.label, question.multi)}
          >
            <kbd>{i + 1}</kbd>
            <span>
              <b>
                {option.label}
                {option.recommended && "（推荐）"}
              </b>
              {option.description && <small>{option.description}</small>}
            </span>
            {chosen[index]!.includes(option.label) && <Check aria-hidden />}
          </button>
        ))}
      </div>
    </div>
  );
}

function CompletedAnswer({ args, answer, form }: AskProps & { form: AnswerState }) {
  const { state } = form;
  return (
    <p className="tp-ask-done">
      <Check aria-hidden />
      {state === "done"
        ? "你选好了"
        : answer && args.questions.some((q) => answer.includes(q.header ?? q.question))
          ? `你的回答：${answer}`
          : "这一题先放下了，你已经往下聊了"}
    </p>
  );
}

/** 选项卡：点中的选项如果带“写进页面的内容”，由服务端直接写入；然后把选择作为一条消息告诉 AI */
export function AskCard(props: AskProps) {
  const { args, round } = props;
  const form = useAnswerState(props);
  const { state, turn, live, own, setOwn, ready, error } = form;
  const submit = submitAnswers(props, form, useContext(InterviewEvent));
  if (state === "done" || turn > round) return <CompletedAnswer {...props} form={form} />;
  return (
    <section className="tp-ask" role="group" aria-label="选择题" data-idle={!live || undefined}>
      {args.questions.map((question, index) => (
        <Question key={question.question} question={question} index={index} form={form} />
      ))}
      <div className="tp-ask-own">
        <input
          value={own}
          maxLength={80}
          disabled={!live}
          placeholder="都不太对？自己说"
          aria-label="自己说"
          onChange={(e) => setOwn(e.target.value)}
        />
      </div>
      <footer>
        <button type="button" className="tp-ask-go" disabled={!live || !ready} onClick={submit}>
          就这些
        </button>
        {error && <span role="alert">{error}</span>}
      </footer>
    </section>
  );
}
