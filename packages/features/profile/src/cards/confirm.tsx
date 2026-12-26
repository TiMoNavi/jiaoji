import { useContext, useState } from "react";
import { Check } from "lucide-react";
import { ChatContext } from "@jiaoji/web-kit/components/flow/chat-context";
import { api, errorText } from "@jiaoji/api-client";
import type { DraftView } from "../use-draft";
import type { Actions, Confirm } from "./inputs";

type ConfirmProps = { args: Confirm; answer?: string } & Actions;
type Decision = ReturnType<typeof useDecision>;

function useDecision({ args }: ConfirmProps) {
  const { waiting, send } = useContext(ChatContext);
  const [drop, setDrop] = useState<string[]>([]);
  const [state, setState] = useState<"open" | "sending" | "done">("open");
  const [error, setError] = useState("");
  const keep = args.items.filter((i) => !drop.includes(i.fact));
  return { waiting, send, drop, setDrop, state, setState, error, setError, keep };
}

function submitDecision({ args, apply }: ConfirmProps, decision: Decision) {
  const { setState, setError, keep, drop, send } = decision;
  return async () => {
    setState("sending");
    setError("");
    try {
      let next: DraftView | undefined;
      if (keep.length)
        next = await api<DraftView>("/me/profile/facts/confirm", "POST", {
          facts: keep.map((i) => i.fact),
        });
      if (drop.length)
        next = await api<DraftView>("/me/profile/facts/reject", "POST", { facts: drop });
      if (next) apply(next);
      setState("done");
      send(
        drop.length
          ? `确认了 ${keep.length} 条，这几条不要：${args.items
              .filter((i) => drop.includes(i.fact))
              .map((i) => i.text)
              .join("；")}`
          : `这 ${keep.length} 条都对`,
        [],
      );
    } catch (failure) {
      setError(errorText(failure));
      setState("open");
    }
  };
}

function answered({ answer }: ConfirmProps, { state, keep, drop }: Decision) {
  if (state === "done") {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        你确认了 {keep.length} 条{drop.length > 0 && `，去掉 ${drop.length} 条`}
      </p>
    );
  }
  // 刷新页面后“点过了”的状态没了：从你之后说的话认出来。没点过的卡不收起，里面的内容还等你确认
  if (
    answer &&
    /^(这 \d+ 条都对|确认了 \d+ 条|这几条我想改一改)/.test(answer.replace(/^\s+/, ""))
  ) {
    return (
      <p className="tp-ask-done">
        <Check aria-hidden />
        你的回答：{answer}
      </p>
    );
  }
  return null;
}

function Decisions({ args, decision }: { args: Confirm; decision: Decision }) {
  const { state, drop, setDrop } = decision;
  return (
    <ul className="pp-confirm">
      {args.items.map((item) => (
        <li key={item.fact} data-off={drop.includes(item.fact) || undefined}>
          <span>
            {item.text}
            {item.quote && <small>你说过：{item.quote}</small>}
          </span>
          <button
            type="button"
            disabled={state !== "open"}
            aria-pressed={drop.includes(item.fact)}
            onClick={() =>
              setDrop((d) =>
                d.includes(item.fact) ? d.filter((x) => x !== item.fact) : [...d, item.fact],
              )
            }
          >
            {drop.includes(item.fact) ? "改回来" : "不要"}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 确认卡：逐条点“对”或“不要”，一起提交；“对”由服务端直接确认 */
export function ConfirmCard(props: ConfirmProps) {
  const { args } = props;
  const decision = useDecision(props);
  const { state, waiting, drop, keep, send, error } = decision;
  const submit = submitDecision(props, decision);
  const summary = answered(props, decision);
  if (summary) return summary;
  return (
    <section className="tp-ask" role="group" aria-label="请你确认">
      <header>
        <b>{args.prompt ?? "我这样记对吗？"}</b>
        <span>不对的点“不要”</span>
      </header>
      <Decisions args={args} decision={decision} />
      <footer>
        <button
          type="button"
          className="tp-ask-go"
          disabled={state !== "open" || waiting || args.items.length === 0}
          onClick={submit}
        >
          {drop.length ? `确认 ${keep.length} 条` : "都对"}
        </button>
        <button
          type="button"
          disabled={state !== "open" || waiting}
          onClick={() => send("这几条我想改一改", [])}
        >
          我想改一下
        </button>
        {error && <span role="alert">{error}</span>}
      </footer>
    </section>
  );
}
