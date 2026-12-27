"use client";

import { useState } from "react";
import type { PersonDetail } from "@jiaoji/schema";
import { hideContacts } from "./components/flow/store";
import "./opening-message.css";

type Props = {
  name: string;
  topics: string[];
  busy: boolean;
  error?: string;
  draft?: { value?: string; edit: (value: string) => void };
  onSend: (message: string) => void;
  onCancel: () => void;
};

function choices(topics: string[]) {
  const clean = topics
    .map((item) => item.trim())
    .filter(
      (topic) =>
        topic &&
        hideContacts(topic) === topic &&
        !/(?:https?:\/\/|www\.|［.+?已隐藏］|@|微信号|QQ号|小红书号)/iu.test(topic),
    );
  const short = clean.map((text) => {
    const chars = Array.from(text);
    return chars.length > 64 ? chars.slice(0, 63).join("") + "…" : text;
  });
  return [...new Set(short)].slice(0, 3);
}

// 只引述卡片上获准展示的项目和经历，推荐理由里可能有自己的需要。
export function openingTopics(detail: PersonDetail & { card?: { work: string[] } }) {
  return choices(detail.card?.work ?? []);
}

function greeting(topic?: string) {
  return topic ? "你好，看到你写的“" + topic + "”，想跟你聊聊。" : "";
}

type PickerProps = { choices: string[]; note: string; edit: (text: string) => void; busy: boolean };
function TopicPicker({ choices, note, edit, busy }: PickerProps) {
  if (!choices.length) return <p>写下你想聊的事。双方同意后才会交换联系方式。</p>;
  return (
    <>
      <p>挑一件事开口，对方更容易回</p>
      <div className="jj-opening-options">
        {choices.map((topic) => (
          <button
            key={topic}
            type="button"
            disabled={busy}
            aria-pressed={greeting(topic) === note}
            onClick={() => edit(greeting(topic))}
          >
            {topic}
          </button>
        ))}
      </div>
    </>
  );
}

export function OpeningMessage(props: Props) {
  const { name, topics, busy, onSend, onCancel, error, draft } = props;
  const options = choices(topics);
  const [local, setLocal] = useState(() => greeting(options[0]));
  const note = draft?.value ?? local;
  const edit = draft?.edit ?? setLocal;
  const message = note.trim();
  const warning = hideContacts(message) !== message ? "先别留下联系方式，等双方同意后再交换。" : "";
  return (
    <section className="jj-opening">
      <h2>想和{name}聊什么？</h2>
      <TopicPicker choices={options} note={note} edit={edit} busy={busy} />
      <textarea
        aria-label="打招呼的话"
        value={note}
        rows={4}
        maxLength={500}
        disabled={busy}
        placeholder="说说你想聊什么"
        onChange={(event) => edit(event.target.value)}
      />
      {(warning || error) && <p role="alert">{warning || error}</p>}
      <button
        className="jj-opening-send"
        type="button"
        disabled={busy || !message || !!warning}
        onClick={() => onSend(message)}
      >
        {busy ? "正在发送…" : "告诉 TA"}
      </button>
      <button className="jj-opening-back" type="button" disabled={busy} onClick={onCancel}>
        先不发
      </button>
    </section>
  );
}
