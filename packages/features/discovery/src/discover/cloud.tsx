"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp } from "lucide-react";
import { errorText } from "@jiaoji/api-client";
import type { DiscoveryPerson } from "@jiaoji/schema";
import { CloudButton } from "./cloud-button";
import { askAboutCard, asksForPeople, cloudExamples } from "./cloud-question";
import "./cloud.css";

export type CloudAskProps = {
  event: string;
  person?: DiscoveryPerson;
  disabled?: boolean;
  nudge?: boolean;
  coach?: boolean;
  onWant: () => void;
  onNote: () => void;
  onPlanet: (query?: string) => void;
  onDismiss: () => void;
};

type Bubble =
  | { view: "coach" | "nudge" | "examples" | "transfer" | "loading" }
  | { view: "reply"; answer: string; grounded: boolean }
  | { view: "error"; message: string; question: string };

async function answer(
  event: string,
  person: DiscoveryPerson,
  question: string,
  signal: AbortSignal,
): Promise<Bubble> {
  try {
    return { view: "reply", ...(await askAboutCard(event, person, question, signal)) };
  } catch (error) {
    return { view: "error", message: errorText(error), question };
  }
}

function useRequest(props: CloudAskProps) {
  const { event, person, onDismiss, onPlanet } = props;
  const active = useRef<AbortController | null>(null);
  const [bubble, show] = useState<Bubble>();
  const cancel = useCallback(() => {
    active.current?.abort();
    active.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const hide = useCallback(() => {
    cancel();
    show(undefined);
    onDismiss();
  }, [cancel, onDismiss]);

  function ask(text: string) {
    const question = text.trim();
    if (!question || active.current) return;
    onDismiss();
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    if (!person || asksForPeople(question, person.display_name)) {
      show({ view: "transfer" });
      const timer = window.setTimeout(() => {
        hide();
        onPlanet(question);
      }, 700);
      signal.addEventListener("abort", () => window.clearTimeout(timer), { once: true });
      return;
    }
    show({ view: "loading" });
    void answer(event, person, question, signal).then((reply) => {
      if (signal.aborted) return;
      active.current = null;
      show(reply);
    });
  }
  return { bubble, show, hide, ask };
}

function promptFor({ person, nudge, coach }: CloudAskProps): Bubble | undefined {
  if (!person) return;
  if (nudge) return { view: "nudge" };
  if (coach) return { view: "coach" };
}

function useBubble(props: CloudAskProps) {
  const { onPlanet, person } = props;
  const request = useRequest(props);
  const { hide, show } = request;
  const visible = request.bubble ?? promptFor(props);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!visible) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) hide();
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [visible, hide]);
  const act = (next: () => void) => () => {
    hide();
    next();
  };
  const planet = act(() => onPlanet());
  const examples = act(() => show({ view: "examples" }));
  return { ...request, visible, container, planet, tap: person ? examples : planet, act };
}

type CloudState = ReturnType<typeof useBubble>;
type ContentProps = { props: CloudAskProps; state: CloudState; name: string };

function Explanation({ props, state, name }: ContentProps) {
  const result = state.visible;
  if (result?.view === "error")
    return (
      <>
        <p role="alert">{result.message}</p>
        <div className="jd-cloud-choices">
          <button type="button" onClick={() => state.ask(result.question)}>
            重试
          </button>
          <button type="button" onClick={state.hide}>
            知道了
          </button>
        </div>
      </>
    );
  if (result?.view !== "reply") return null;
  return (
    <>
      <p className="jd-cloud-text">{result.answer}</p>
      <p className="jd-cloud-source">
        依据：{name}已发布的画像
        {result.grounded ? "，以及你允许引用的画像资料（如有）" : "中的原文"}
      </p>
      <div className="jd-cloud-choices">
        <button type="button" className="jd-cloud-primary" onClick={state.act(props.onWant)}>
          想认识
        </button>
        <button type="button" onClick={state.act(props.onNote)}>
          完整画像
        </button>
        <button type="button" onClick={state.hide}>
          知道了
        </button>
      </div>
    </>
  );
}

function Coach({ hide }: Pick<CloudState, "hide">) {
  return (
    <>
      <b>左右滑，看看今天有谁</b>
      <p>右滑写申请，点“发送申请”才发出。左滑跳过，TA 不会知道。</p>
      <p>TA 同意后，你们能看到彼此愿意给好友看的联系方式。</p>
      <p>问 TA 怎么样就点我，找特定的人就长按我。</p>
      <div className="jd-cloud-choices">
        <button type="button" className="jd-cloud-primary" onClick={hide}>
          开始看
        </button>
      </div>
    </>
  );
}

function Nudge({ planet, hide }: Pick<CloudState, "planet" | "hide">) {
  return (
    <>
      <b>这几位都不太对？</b>
      <p>告诉我你想找谁，我去全场找。</p>
      <div className="jd-cloud-choices">
        <button type="button" className="jd-cloud-primary" onClick={planet}>
          去星球找
        </button>
        <button type="button" onClick={hide}>
          再刷刷
        </button>
      </div>
    </>
  );
}

function Content({ props, state, name }: ContentProps) {
  switch (state.visible?.view) {
    case "coach":
      return <Coach hide={state.hide} />;
    case "nudge":
      return <Nudge planet={state.planet} hide={state.hide} />;
    case "examples":
      return (
        <>
          <b>想知道{name}什么？</b>
          <div className="jd-cloud-choices">
            {cloudExamples.map((q) => (
              <button type="button" key={q} onClick={() => state.ask(q)}>
                {q}
              </button>
            ))}
          </div>
          <p className="jd-cloud-source">想找别的人，长按我</p>
        </>
      );
    case "loading":
      return <p>正在看 TA 写的内容…</p>;
    case "transfer":
      return <p>听起来你在找别人，带你去全场找。</p>;
    default:
      return <Explanation props={props} state={state} name={name} />;
  }
}

function QuestionInput({ props, state, name }: ContentProps) {
  const input = useRef<HTMLInputElement>(null);
  const [value, set] = useState("");
  const busy = state.visible?.view === "loading" || state.visible?.view === "transfer";
  function send() {
    if (busy || !value.trim()) return;
    state.ask(value);
    set("");
    input.current?.blur();
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send();
  }
  return (
    <form className="jd-cloud-form" onSubmit={submit}>
      <div className="jd-cloud-input">
        <input
          ref={input}
          aria-label="问问云朵"
          placeholder={name ? "问问" + name + "怎么样" : "说说你想找谁"}
          maxLength={60}
          enterKeyHint="send"
          autoComplete="off"
          disabled={props.disabled || busy}
          value={value}
          onFocus={state.hide}
          onChange={(event) => set(event.target.value)}
        />
        {value.trim() && <SendButton disabled={props.disabled || busy} />}
      </div>
      <CloudButton
        disabled={props.disabled}
        onTap={value.trim() ? send : state.tap}
        onHold={state.planet}
      />
    </form>
  );
}

function SendButton({ disabled }: { disabled: boolean }) {
  return (
    <button type="submit" disabled={disabled} aria-label="发送问题">
      <ArrowUp size={19} aria-hidden />
    </button>
  );
}

function CloudPanel(props: CloudAskProps) {
  const state = useBubble(props);
  const data = { props, state, name: props.person?.display_name ?? "" };
  return (
    <div className="jd-cloud" ref={state.container}>
      <QuestionInput {...data} />
      <div className="jd-cloud-bubble" aria-live="polite" hidden={!state.visible || props.disabled}>
        <Content {...data} />
      </div>
    </div>
  );
}

/** 推荐号变化即放弃上一张的计时器、回答和未发送的提问。 */
export function CloudAsk(props: CloudAskProps) {
  const { event, person, disabled } = props;
  const key = [event, person?.id, person?.recommendation_id, !!disabled].join("/");
  return <CloudPanel key={key} {...props} />;
}
