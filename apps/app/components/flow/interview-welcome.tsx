import { useState, type FormEvent } from "react";
import { errorText } from "@jiaoji/api-client";
import { RegistrationReview } from "@jiaoji/feature-profile/panel";
import { answerChange, reviewable } from "@/lib/interview-plan";
import { InterviewLead, Proceed, Talk } from "./interview-lead";
import type { Interview } from "./use-interview";
import "./interview-welcome.css";

type Props = { interview: Interview };

export function leaveInterview({ event, router }: Interview) {
  router.push(event?.code ? "/e/" + encodeURIComponent(event.code) : "/events");
}

function useName({ step }: Interview, onEdit: (value: boolean) => void) {
  const [editing, update] = useState(false);
  const edit = (value: boolean) => {
    update(value);
    onEdit(value);
  };
  const [name, change] = useState("");
  const [error, fail] = useState("");
  const saved = step.page!.display_name;
  function begin() {
    change(saved);
    fail("");
    edit(true);
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    fail("");
    try {
      if (
        saved === name.trim() ||
        (await step.save(answerChange(step.page!, "display_name", name)))
      )
        edit(false);
    } catch (reason) {
      fail(errorText(reason));
    }
  }
  return { editing, begin, cancel: () => edit(false), name, change, error, submit, saved };
}

function NameField({ model }: { model: ReturnType<typeof useName> }) {
  return model.editing ? (
    <input
      aria-label="称呼"
      maxLength={16}
      value={model.name}
      onChange={(event) => model.change(event.target.value)}
    />
  ) : (
    model.saved
  );
}
export function DisplayName({ interview, onEdit }: Props & { onEdit: (value: boolean) => void }) {
  const model = useName(interview, onEdit);
  return (
    <form className="iv-saved" onSubmit={model.submit}>
      <div className="iv-row">
        <strong>称呼</strong>
        <div>
          <NameField model={model} />
          <small>
            {model.saved === interview.account.display_name ? "注册时填的" : "你之前填过"} ·
            仅修改画像
          </small>
        </div>
        {model.editing ? (
          <>
            <button type="submit" disabled={!model.name.trim() || interview.step.saving}>
              保存
            </button>
            <button type="button" disabled={interview.step.saving} onClick={model.cancel}>
              取消
            </button>
          </>
        ) : (
          <button type="button" onClick={model.begin}>
            改
          </button>
        )}
      </div>
      {model.error && <p role="alert">{model.error}</p>}
    </form>
  );
}

function welcomeActions({ interview, mappedOnly }: Props & { mappedOnly: boolean }) {
  const { step, busy, draft } = interview;
  const likes = draft.view?.profile.facts.some((fact) => fact.block === "interests");
  return (
    <div className="iv-actions">
      <div className="iv-alternatives">
        {mappedOnly && (
          <button type="button" onClick={() => step.open("review")}>
            去核对
          </button>
        )}
        {!likes && !draft.view?.published_no && (
          <button type="button" onClick={() => step.open("interest")}>
            只写一项兴趣
          </button>
        )}
        {(!step.gaps?.sources ||
          step.page?.next === "interview" ||
          interview.thread.entries.length > 0) && <Talk interview={interview} />}
      </div>
      <Proceed onClick={step.next} disabled={busy}>
        {draft.view?.published_no ? "都对，继续" : "接着聊"}
      </Proceed>
      <button type="button" disabled={busy} onClick={() => leaveInterview(interview)}>
        以后再说
      </button>
    </div>
  );
}

function EarlierAnswers({ interview, blocked }: { interview: Interview; blocked: boolean }) {
  const { step, draft } = interview;
  const view = draft.view!;
  const prior = reviewable(view).filter((row) => !view.registration?.[row.id]);
  if (!prior.length) return null;
  return (
    <div className="iv-saved iv-row">
      <div>
        你之前填过的内容
        {prior.slice(0, 3).map((row) => (
          <small key={row.id}>{row.text}</small>
        ))}
        {prior.length > 3 && <small>还有 {prior.length - 3} 项</small>}
      </div>
      <button type="button" disabled={blocked} onClick={() => step.open("review")}>
        去核对
      </button>
    </div>
  );
}

export function InterviewWelcome({ interview }: Props) {
  const { step, draft, event, needs } = interview;
  const page = step.page!;
  const view = draft.view!;
  const [mapped, count] = useState(0);
  const [editing, edit] = useState(false);
  const [loading, wait] = useState(!!event?.id && view.event?.id === event.id && !!view.owner_id);
  const blocked = editing || loading || interview.busy;
  const prior = reviewable(view).filter((row) => !view.registration?.[row.id]);
  const total = 1 + mapped + prior.length;
  const lead = needs.enabled ? "已加入活动，可以直接参加" : "先看看已有的内容";
  const title = page.display_name + "，你的画像已经有 " + total + " 项了";
  return (
    <section className="iv-sheet iv-step iv-welcome">
      <InterviewLead lead={lead} title={title}>
        {view.published_no
          ? "以前填过的，核对一下就行。这里的修改不会改变交给主办方的答案。"
          : "再聊几句，做成自己的个人主页。发布后，还能请活动助手帮你找人。每一步都可以跳过。"}
      </InterviewLead>
      <div className="iv-summary">
        <DisplayName interview={interview} onEdit={edit} />
        <RegistrationReview
          eventId={event?.id}
          view={view}
          apply={draft.apply}
          onCount={count}
          onLoading={wait}
        />
        <EarlierAnswers interview={interview} blocked={blocked} />
      </div>
      <fieldset className="iv-forward" disabled={blocked}>
        {welcomeActions({ interview, mappedOnly: !!mapped && !prior.length })}
      </fieldset>
    </section>
  );
}
