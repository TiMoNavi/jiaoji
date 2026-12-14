"use client";

import { useContext, useState } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { ChatContext } from "@/components/flow/chat-context";
import { api, errorText } from "@/src/modules/event/api";
import "./profile.css";
import type { ProfileDirective } from "./directives";
import type { DraftView } from "./use-draft";

type Actions = { apply: (next: DraftView) => void };
type Ask = Extract<ProfileDirective, { tool: "ui.ask" }>["args"];
type Confirm = Extract<ProfileDirective, { tool: "ui.confirm_facts" }>["args"];
type Preview = Extract<ProfileDirective, { tool: "ui.show_preview" }>["args"];

/** 选项卡：点中的选项如果带“写进页面的内容”，由服务端直接写入；然后把选择作为一条消息告诉 AI */
function AskCard({ round, args, apply, answer }: { round: number; args: Ask; answer?: string } & Actions) {
  const { turn, waiting, send } = useContext(ChatContext);
  const [chosen, setChosen] = useState<string[][]>(() => args.questions.map(() => []));
  const [own, setOwn] = useState("");
  const [state, setState] = useState<"open" | "sending" | "done">("open");
  const [error, setError] = useState("");
  const live = state === "open" && turn === round && !waiting;

  const toggle = (q: number, label: string, multi: boolean) => {
    if (!live) return;
    setChosen((all) => all.map((now, i) => (i !== q ? now : multi ? (now.includes(label) ? now.filter((x) => x !== label) : [...now, label]) : [label])));
  };
  const ready = chosen.every((c) => c.length > 0) || own.trim().length > 0;

  const submit = async () => {
    if (!live || !ready) return;
    setState("sending");
    setError("");
    try {
      // 只有带 writes 的选项才写进页面；其余的只是回答，交给 AI 往下问
      const writing = args.questions.flatMap((q, i) => chosen[i]!.filter((label) => q.options.find((o) => o.label === label)?.writes_text));
      if (writing.length) apply(await api<DraftView>(`/me/profile/cards/${args.card_id}/pick`, "POST", { choices: writing }));
      const said = args.questions.map((q, i) => (chosen[i]!.length ? `${q.header ?? q.question}：${chosen[i]!.join("、")}` : "")).filter(Boolean);
      if (own.trim()) said.push(`补充：${own.trim()}`);
      setState("done");
      send(said.join("；"), []);
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  };

  if (state === "done" || turn > round) {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        {state === "done" ? "你选好了" : answer && args.questions.some((q) => answer.includes(q.header ?? q.question)) ? `你的回答：${answer}` : "这一题先放下了，你已经往下聊了"}
      </p>
    );
  }
  return (
    <section className="tp-ask" role="group" aria-label="选择题" data-idle={!live || undefined}>
      {args.questions.map((q, qi) => (
        <div key={q.question}>
          <header>
            <b>{q.question}</b>
            <span>{q.multi ? "可多选" : "选一个"}</span>
          </header>
          <div role="listbox" aria-multiselectable={q.multi}>
            {q.options.map((o, i) => (
              <button key={o.label} type="button" role="option" aria-selected={chosen[qi]!.includes(o.label)} data-on={chosen[qi]!.includes(o.label) || undefined} disabled={!live} onClick={() => toggle(qi, o.label, q.multi)}>
                <kbd>{i + 1}</kbd>
                <span>
                  <b>
                    {o.label}
                    {o.recommended && "（推荐）"}
                  </b>
                  {o.description && <small>{o.description}</small>}
                </span>
                {chosen[qi]!.includes(o.label) && <Check aria-hidden />}
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="tp-ask-own">
        <input value={own} maxLength={80} disabled={!live} placeholder="都不太对？自己说" aria-label="自己说" onChange={(e) => setOwn(e.target.value)} />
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

/** 确认卡：逐条点“对”或“不要”，一起提交；“对”由服务端直接确认 */
function ConfirmCard({ args, apply, answer }: { args: Confirm; answer?: string } & Actions) {
  const { waiting, send } = useContext(ChatContext);
  const [drop, setDrop] = useState<string[]>([]);
  const [state, setState] = useState<"open" | "sending" | "done">("open");
  const [error, setError] = useState("");
  const keep = args.items.filter((i) => !drop.includes(i.fact));

  const submit = async () => {
    setState("sending");
    setError("");
    try {
      let next: DraftView | undefined;
      if (keep.length) next = await api<DraftView>("/me/profile/facts/confirm", "POST", { facts: keep.map((i) => i.fact) });
      if (drop.length) next = await api<DraftView>("/me/profile/facts/reject", "POST", { facts: drop });
      if (next) apply(next);
      setState("done");
      send(drop.length ? `确认了 ${keep.length} 条，这几条不要：${args.items.filter((i) => drop.includes(i.fact)).map((i) => i.text).join("；")}` : `这 ${keep.length} 条都对`, []);
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  };

  if (state === "done") {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        你确认了 {keep.length} 条{drop.length > 0 && `，去掉 ${drop.length} 条`}
      </p>
    );
  }
  // 刷新页面后“点过了”的状态没了：从你之后说的话认出来。没点过的卡不收起，里面的内容还等你确认
  if (answer && /^(这 \d+ 条都对|确认了 \d+ 条|这几条我想改一改)/.test(answer.replace(/^\s+/, ""))) {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        你的回答：{answer}
      </p>
    );
  }
  return (
    <section className="tp-ask" role="group" aria-label="请你确认">
      <header>
        <b>{args.prompt ?? "我这样记对吗？"}</b>
        <span>不对的点“不要”</span>
      </header>
      <ul className="pp-confirm">
        {args.items.map((item) => (
          <li key={item.fact} data-off={drop.includes(item.fact) || undefined}>
            <span>
              {item.text}
              {item.quote && <small>你说过：{item.quote}</small>}
            </span>
            <button type="button" disabled={state !== "open"} aria-pressed={drop.includes(item.fact)} onClick={() => setDrop((d) => (d.includes(item.fact) ? d.filter((x) => x !== item.fact) : [...d, item.fact]))}>
              {drop.includes(item.fact) ? "改回来" : "不要"}
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <button type="button" className="tp-ask-go" disabled={state !== "open" || waiting || args.items.length === 0} onClick={submit}>
          {drop.length ? `确认 ${keep.length} 条` : "都对"}
        </button>
        <button type="button" disabled={state !== "open" || waiting} onClick={() => send("这几条我想改一改", [])}>
          我想改一下
        </button>
        {error && <span role="alert">{error}</span>}
      </footer>
    </section>
  );
}

function PreviewCard({ args }: { args: Preview }) {
  return (
    <section className="tp-ask" role="group" aria-label="预览">
      <header>
        <b>{args.caption ?? "现在页面上是这样"}</b>
      </header>
      {args.items.length > 0 ? (
        <ul className="pp-confirm">
          {args.items.map((item) => (
            <li key={item.fact}>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="pp-hint">整页初稿在右边，往下翻就能看到。</p>
      )}
    </section>
  );
}

function ContactCard({ reason }: { reason?: string }) {
  return (
    <section className="tp-ask" role="group" aria-label="联系方式">
      <header>
        <b>想让别人联系到你</b>
        <span>你自己填，AI 看不到</span>
      </header>
      {reason && <p className="pp-hint">{reason}</p>}
      <footer>
        <Link href="/me" className="tp-ask-go">
          去填联系方式
        </Link>
      </footer>
    </section>
  );
}

export function ProfileDirectiveView({ directive, round, apply, answer }: { directive: ProfileDirective; round: number; answer?: string } & Actions) {
  switch (directive.tool) {
    case "ui.ask":
      return <AskCard round={round} args={directive.args} apply={apply} answer={answer} />;
    case "ui.confirm_facts":
      return <ConfirmCard args={directive.args} apply={apply} answer={answer} />;
    case "ui.show_preview":
      return <PreviewCard args={directive.args} />;
    case "ui.open_contact_settings":
      return <ContactCard reason={directive.args.reason} />;
  }
}
