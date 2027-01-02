"use client";

import { useEffect, useId, useRef, useState } from "react";
import { questions, type Question } from "./questions";
import "./icebreaker.css";

const turns = [
  { title: "你先来", hint: "说说怎么称呼你，再聊聊这道题。", next: "换朋友回答" },
  { title: "朋友来答", hint: "把手机递给新朋友，听听对方怎么说。", next: "看看追问" },
  { title: "一起聊聊", hint: "把你们刚才的答案放在一起想一想。", next: "再来一题" },
];

function Partners() {
  return (
    <svg className="ev-ice-faces" viewBox="0 0 118 80" fill="none" aria-hidden="true">
      <g transform="rotate(-11 39 36)">
        <path fill="#D9F85F" d="M9 34a32 28 0 1 1 21 26l-15 5 2-12A28 28 0 0 1 9 34Z" />
        <path d="M35 27v5m14-5v5m-17 9q10 13 20 0" />
      </g>
      <g transform="rotate(12 83 45)">
        <path fill="#fff" d="M54 44a28 25 0 1 1 49 17l3 11-14-5A28 25 0 0 1 54 44Z" />
        <path d="M71 42q3-6 6 0m10 0q3-6 6 0m-19 9q7 9 15 0" />
      </g>
      <path fill="#FFF" d="M85 0q1 10 10 11-9 1-10 11-2-10-10-11 8-1 10-11Z" />
      <path fill="#D9F85F" d="M45 62q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Z" />
    </svg>
  );
}

function QuestionCard({ card, turn }: { card: Question; turn: number }) {
  const question = turn === 2 ? card.followUp : card.prompt;
  const pause = question.indexOf("，") + 1;
  return (
    <div className="ev-ice-live" aria-live="polite" aria-atomic="true">
      <div className="ev-ice-card" key={card.topic}>
        <div className="ev-ice-topic">
          <span>{turn === 2 ? "追问" : card.topic}</span>
          <Partners />
        </div>
        <h3>
          {pause > 0 && <span>{question.slice(0, pause)}</span>}
          {question.slice(pause)}
        </h3>
      </div>
      <div className="ev-ice-turn">
        <strong>{turns[turn].title}</strong>
        <p>{turns[turn].hint}</p>
      </div>
    </div>
  );
}

function Round() {
  const [index, setIndex] = useState(0);
  const [turn, setTurn] = useState(0);
  function nextCard() {
    setTurn(0);
    setIndex((current) => (current + 1) % questions.length);
  }
  const followUp = turn === 2;
  return (
    <>
      <QuestionCard card={questions[index]} turn={turn} />
      <div className="ev-ice-actions">
        <button type="button" onClick={followUp ? () => setTurn(0) : nextCard}>
          {followUp ? "看原题" : "换一题"}
        </button>
        <button type="button" onClick={followUp ? nextCard : () => setTurn(turn + 1)}>
          {turns[turn].next}
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" aria-hidden="true">
            <path d="M3 10h14m-6-6 6 6-6 6" />
          </svg>
        </button>
      </div>
    </>
  );
}

export function IcebreakerPanel({
  onClose,
  title: heading,
}: {
  onClose: () => void;
  title?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function close() {
    dialog.current?.close();
    onClose();
  }
  return (
    <dialog
      className="ev-ice"
      ref={dialog}
      aria-labelledby={title}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="ev-ice-head">
        <h2 id={title}>{heading ?? "破冰问答"}</h2>
        <button type="button" onClick={close}>
          返回活动
        </button>
      </div>
      <p className="ev-ice-intro">邀请一位新朋友，轮流答同一道题。</p>
      <Round />
      <p className="ev-ice-note">只管当面聊，回答不会被记录。</p>
    </dialog>
  );
}
