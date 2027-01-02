"use client";

import { useContext, useState, type KeyboardEvent } from "react";
import { Check, CornerDownLeft, PencilLine } from "lucide-react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";

/*
 * 选择题：AI 在对话里问，给你几个选项，也可以自己写。
 * 版式改自 AffectUI 的 Decision Card（编号选项、数字键直接答、“自己说”那一行）。
 * 单选点一下就答；多选先选，再点“就这些”。
 */

export type Option = { title: string; summary?: string };

function useChoices(
  turn: number,
  options: Option[],
  multi: boolean | undefined,
  max: number,
  ownHint: string,
) {
  const { turn: now, waiting, send } = useContext(ChatContext);
  const live = now === turn && !waiting;
  const [picked, setPicked] = useState<number[]>([]);
  const [extra, setExtra] = useState<string[]>([]);
  const [own, setOwn] = useState("");
  const [sent, setSent] = useState<string[] | null>(null);

  const count = picked.length + extra.length;
  return {
    turn,
    options,
    multi,
    max,
    ownHint,
    now,
    send,
    live,
    picked,
    setPicked,
    extra,
    setExtra,
    own,
    setOwn,
    sent,
    setSent,
    count,
  };
}

type Choices = ReturnType<typeof useChoices>;

function choiceActions(choices: Choices) {
  const { live, setSent, send, multi, options, setPicked } = choices;
  const { count, max, own, extra, setExtra, setOwn } = choices;
  const submit = (parts: string[]) => {
    if (!live || parts.length === 0) return;
    setSent(parts);
    send(parts.join("、"), []);
  };
  const choose = (i: number) => {
    if (!live) return;
    if (!multi) return submit([options[i].title]);
    setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : count >= max ? p : [...p, i]));
  };
  const addOwn = () => {
    const text = own.trim();
    if (!text || !live) return;
    if (!multi) return submit([text]);
    if (count < max && !extra.includes(text)) setExtra((e) => [...e, text]);
    setOwn("");
  };
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    const i = Number(e.key) - 1;
    if (i >= 0 && i < options.length) {
      e.preventDefault();
      choose(i);
    }
  };
  return { submit, choose, addOwn, onKey };
}

type ChoiceCard = Choices & ReturnType<typeof choiceActions>;

function listedOptions({ options, picked, live, multi, choose }: ChoiceCard) {
  return options.map((o, i) => (
    <button
      key={o.title}
      type="button"
      role="option"
      aria-selected={picked.includes(i)}
      data-on={picked.includes(i) || undefined}
      disabled={!live}
      onClick={() => choose(i)}
    >
      <kbd>{i + 1}</kbd>
      <span>
        <b>{o.title}</b>
        {o.summary && <small>{o.summary}</small>}
      </span>
      {multi && <Check aria-hidden />}
    </button>
  ));
}

function addedOptions({ extra, setExtra }: ChoiceCard) {
  return extra.map((text) => (
    <button
      key={text}
      type="button"
      role="option"
      aria-selected
      data-on
      onClick={() => setExtra((e) => e.filter((x) => x !== text))}
      title="再点一下去掉"
    >
      <kbd>
        <PencilLine aria-hidden />
      </kbd>
      <span>
        <b>{text}</b>
      </span>
      <Check aria-hidden />
    </button>
  ));
}

function freeAnswer({ own, live, ownHint, setOwn, addOwn }: ChoiceCard) {
  return (
    <div className="tp-ask-own">
      <PencilLine aria-hidden />
      <input
        value={own}
        maxLength={40}
        disabled={!live}
        placeholder={ownHint}
        aria-label="自己写一个"
        onChange={(e) => setOwn(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.key !== "Enter") return;
          e.preventDefault();
          addOwn();
        }}
      />
      <button
        type="button"
        aria-label="加上这一条"
        disabled={!own.trim() || !live}
        onClick={addOwn}
      >
        <CornerDownLeft aria-hidden />
      </button>
    </div>
  );
}

function questionCard(card: ChoiceCard) {
  const { multi, max, onKey, live, picked, extra, options, count, submit } = card;
  return (
    <section
      className="tp-ask"
      role="group"
      aria-label="选择题"
      onKeyDown={onKey}
      data-idle={!live || undefined}
    >
      <header>
        <b>{multi ? `选 1 到 ${max} 个` : "选一个"}</b>
        <span>数字键也行，或者自己写</span>
      </header>
      <div role="listbox" aria-multiselectable={multi}>
        {listedOptions(card)}
        {addedOptions(card)}
      </div>
      {freeAnswer(card)}
      {multi && (
        <footer>
          <button
            type="button"
            className="tp-ask-go"
            disabled={!live || count === 0}
            onClick={() => submit([...picked.map((i) => options[i].title), ...extra])}
          >
            就这些{count > 0 && `（${count}）`}
          </button>
        </footer>
      )}
    </section>
  );
}

export function ChoiceQuestion({
  turn,
  options,
  multi,
  max = 3,
  ownHint,
  answer,
}: {
  turn: number;
  options: Option[];
  multi?: boolean;
  max?: number;
  ownHint: string;
  answer?: string;
}) {
  const choices = useChoices(turn, options, multi, max, ownHint);
  const { sent, now } = choices;
  const actions = choiceActions(choices);
  // 答过了，或者你直接打字答了：收成一行
  if (sent || now > turn) {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        {sent ? `你选了：${sent.join("、")}` : answer ? `你的回答：${answer}` : "这一题已经翻篇了"}
      </p>
    );
  }
  return questionCard({ ...choices, ...actions });
}
