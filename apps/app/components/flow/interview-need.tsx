import { useRef, useState, type FormEvent } from "react";
import { errorText } from "@jiaoji/api-client";
import type { EventNeed, NeedVisibility } from "@jiaoji/schema";
import { initialNeed, saveNeed, stopNeed } from "@jiaoji/feature-discovery/needs";
import { Choices, InterviewLead, Proceed } from "./interview-lead";
import type { Interview } from "./use-interview";

const audiences: Record<NeedVisibility, string> = {
  members: "同场的人能看到",
  recommendation_only: "只给推荐用",
};

type Props = { interview: Interview };

export function SavedNeeds({ interview }: Props) {
  const { needs, step } = interview;
  if (!needs.enabled) return null;
  return (
    <div className="iv-saved">
      <div className="iv-row">
        <strong>这场想找</strong>
        <div>
          {needs.items.map((row) => (
            <p key={row.id}>
              {row.text}
              <small>{audiences[row.visibility]} · 仅本场</small>
            </p>
          ))}
          {!needs.items.length && (
            <small>{needs.error || (needs.data ? "还没填写" : "正在读取…")}</small>
          )}
        </div>
        <button type="button" onClick={() => step.open("need")}>
          {needs.items.length ? "修改" : "去看看"}
        </button>
      </div>
    </div>
  );
}

function useNeedForm(
  { needs, step, submitting: busy, setSubmitting: setBusy }: Interview,
  item?: EventNeed,
) {
  const [value, set] = useState(() => initialNeed(needs.data!.default_visibility, item));
  const [error, fail] = useState("");
  const lock = useRef(false);
  const write = async (stop: boolean) => {
    if (lock.current || !needs.id || !needs.data?.writable) return;
    lock.current = true;
    setBusy(true);
    fail("");
    try {
      const saved = stop && item ? await stopNeed(needs.id, item) : await saveNeed(needs.id, value);
      needs.apply(saved);
      step.next();
    } catch (reason) {
      fail(errorText(reason));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void write(false);
  };
  return { value, set, busy, error, submit, stop: () => void write(true) };
}

function NeedFields({ value, set }: ReturnType<typeof useNeedForm>) {
  const change = (text: string) => set({ ...value, text });
  return (
    <>
      <textarea
        value={value.text}
        aria-label="这场想找"
        maxLength={300}
        rows={3}
        placeholder="比如，会做供电的队友"
        onChange={(e) => change(e.target.value)}
      />
      {!value.original && (
        <Choices items={["会做供电的队友", "能一起路演的人"]} value={value.text} change={change} />
      )}
      <div>
        <p>谁能看到这一条</p>
        <div className="iv-picks" role="group" aria-label="谁能看到这一条">
          {(["members", "recommendation_only"] as const).map((visibility) => (
            <button
              key={visibility}
              type="button"
              aria-pressed={visibility === value.visibility}
              onClick={() => set({ ...value, visibility })}
            >
              {audiences[visibility]}
            </button>
          ))}
        </div>
      </div>
      <small>保存后在本场生效，分享版不会显示。请不要填联系方式。</small>
    </>
  );
}

function NeedForm({ interview, item }: Props & { item?: EventNeed }) {
  const model = useNeedForm(interview, item);
  const { needs, step } = interview;
  return (
    <form className="iv-sheet iv-step" onSubmit={model.submit}>
      <InterviewLead
        lead={item ? "你之前填过" : "轮到你了，只管这一场"}
        title="你想在这场找什么样的人？"
      >
        活动结束就失效，下一场再问你。
      </InterviewLead>
      <fieldset className="iv-fields" disabled={model.busy}>
        <NeedFields {...model} />
        {model.error && (
          <p role="alert">
            {model.error}{" "}
            <button type="button" onClick={needs.retry}>
              重新读取
            </button>
          </p>
        )}
        {item && (
          <button type="button" onClick={model.stop}>
            停止这条需要
          </button>
        )}
      </fieldset>
      <div className="iv-actions">
        <Proceed disabled={!model.value.text.trim() || model.busy}>
          {model.busy ? "正在保存…" : "保存并继续"}
        </Proceed>
        <button type="button" onClick={step.next} disabled={model.busy}>
          {item ? "不改了" : "还没想好"}
        </button>
      </div>
    </form>
  );
}

export function InterviewNeed({ interview }: Props) {
  const { needs, step } = interview;
  const [editing, edit] = useState<string>();
  const item = needs.items.find((row) => row.id === editing);
  if (needs.data && (!needs.items.length || item))
    return <NeedForm interview={interview} item={item} />;
  return (
    <section className="iv-sheet iv-step">
      <InterviewLead lead="仅在本场生效" title="这场想找的人" />
      {needs.error ? (
        <p role="alert">
          {needs.error}{" "}
          <button type="button" onClick={needs.retry}>
            重新读取
          </button>
        </p>
      ) : needs.data ? (
        <div className="iv-saved">
          {needs.items.map((row) => (
            <div key={row.id} className="iv-row">
              <div>
                {row.text}
                <small>你之前填过 · {audiences[row.visibility]}</small>
              </div>
              <button type="button" onClick={() => edit(row.id)}>
                改
              </button>
            </div>
          ))}
        </div>
      ) : (
        <p role="status">正在读取本场需要…</p>
      )}
      <div className="iv-actions">
        <Proceed onClick={step.next}>{needs.items.length ? "都对，继续" : "先跳过"}</Proceed>
      </div>
    </section>
  );
}
