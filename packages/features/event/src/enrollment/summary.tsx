import { useState } from "react";
import type { RegistrationQuestion } from "@jiaoji/schema";
import { answerText } from "./answers";
import type { AnswerState } from "./answer-state";
import type { AdmissionContext } from "./context";
import { channelNames } from "./fields";
import { destinations, destinationNote } from "./targets";
import { MyHistory, type EnabledMine } from "./read";
import type { Participant } from "./data";

type Props = { sheet: AnswerState; edit: (item: RegistrationQuestion) => void };

function ContactRow({ contacts }: { contacts: AdmissionContext["contacts"] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <dt>联系方式</dt>
      <dd>
        <button
          type="button"
          className="en-reveal"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "收起" : "查看"} ·{" "}
          {Array.from(new Set(contacts.map((item) => channelNames[item.kind]))).join("、")}
        </button>
        {open && contacts.map((item) => <span key={item.id}>{item.value}</span>)}
        <small>仅你可见，不随报名自动提交</small>
      </dd>
      <a aria-label="改联系方式，另开个人资料" href="/me#contacts" target="_blank" rel="noreferrer">
        改
      </a>
    </div>
  );
}

function Account({ context }: { context: AdmissionContext }) {
  const { account, contacts } = context;
  if (!account) return null;
  return (
    <dl className="en-checklist">
      <div>
        <dt>称呼</dt>
        <dd>
          {account.display_name}
          <small>你之前填过 · 主办方会看到</small>
        </dd>
        <a aria-label="改称呼，另开个人资料" href="/me" target="_blank" rel="noreferrer">
          改
        </a>
      </div>
      {contacts.length > 0 && <ContactRow contacts={contacts} />}
    </dl>
  );
}

function CheckRows({ sheet, edit, start = false }: Props & { start?: boolean }) {
  const { plan, answers } = sheet;
  const questions = start ? plan.active.filter((q) => !plan.prompts.includes(q)) : plan.active;
  if (!questions.length) return null;
  return (
    <dl className="en-checklist">
      {questions.map((question) => {
        const prior = plan.carried.get(question.id);
        const field =
          question.target === "role" || question.target === "skills"
            ? destinations[question.target]
            : question.label;
        return (
          <div key={question.id}>
            <dt>{start ? field : question.label}</dt>
            <dd>
              <span>{answerText(question, answers)}</span>
              {start && prior ? (
                <small>
                  {JSON.stringify(prior.value) === JSON.stringify(sheet.values.get(question.id))
                    ? "你之前填过 · " + prior.source
                    : "本次已修改"}
                </small>
              ) : (
                <small>{destinationNote(question)}</small>
              )}
            </dd>
            <button
              type="button"
              aria-label={"改" + (start ? field : question.label)}
              onClick={() => edit(question)}
            >
              改
            </button>
          </div>
        );
      })}
    </dl>
  );
}

type ReviewProps = Props & { mine: EnabledMine; participant: Participant };

export function Start({
  context,
  title,
  ...props
}: ReviewProps & { context: AdmissionContext; title?: string }) {
  const {
    sheet: { plan },
    mine,
    participant,
  } = props;
  const carried = plan.prompts.length !== plan.active.length;
  const count = plan.prompts.length;
  const contact = plan.active.some((q) => q.target === "contact");
  const headline =
    count === 0
      ? "核对一下你之前填过的资料"
      : carried
        ? "这次只问你 " + count + " 件事"
        : "主办方想问你 " + count + " 件事";
  return (
    <>
      {title && <div className="en-event-name">{title}</div>}
      <h4>{headline}</h4>
      <p className="en-muted">
        {carried
          ? "沿用的身份和技能会交给本场主办方，也能带入画像草稿。"
          : "一屏一题，可以随时返回。"}
        {contact
          ? "主办方另有联系方式题，请先看用途再决定提供哪一项。"
          : "本场不会自动提交你的联系方式。"}
      </p>
      <Account context={context} />
      <CheckRows {...props} start />
      <MyHistory participant={participant} mine={mine} />
    </>
  );
}

export function Review({ mine, participant, ...props }: ReviewProps) {
  const { sheet } = props;
  return (
    <>
      <h4>看一眼，没问题就提交</h4>
      {mine.correction_of && <p>提交补正后会替换本版原答卷。取消修改会保留原答卷。</p>}
      <CheckRows {...props} />
      {sheet.plan.active.some((q) => q.target === "role" || q.target === "skills") && (
        <p className="en-muted">
          带入画像草稿的内容，要等你核对并发布后才能用于推荐。改画像不会改动这份答卷。
        </p>
      )}
      {sheet.needConsent && (
        <label className="en-choice">
          <input
            type="checkbox"
            required
            checked={sheet.consent}
            onChange={(e) => sheet.setConsent(e.target.checked)}
          />
          我已经核对，确认沿用名单建议
        </label>
      )}
      <MyHistory participant={participant} mine={mine} />
    </>
  );
}
