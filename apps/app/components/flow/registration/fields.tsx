import { useEffect, useRef, type ReactNode } from "react";
import { ContactKind } from "@jiaoji/schema";
import { Cloud } from "@jiaoji/web-kit/sky";
import { agreementFields } from "../registration-consent";
import type { Registration } from "../use-registration";
import { channels, chooseChannel, contactProblem, normalizeCode, type Invite } from "./steps";

type Input = Pick<Registration, "form" | "change">;
type Final = Pick<Registration, "askCode" | "agreed" | "setAgreed" | "invite" | "retryInvite">;
export type Fields = Input & Final & Pick<Registration, "recovery">;
type Header = { lead: string; title: string; hint?: string; children: ReactNode };

function Question({ lead, title, hint, children }: Header) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <>
      <div className="tp-signup-cloud" aria-hidden>
        <Cloud pose="hi" className="sky-float" eager />
      </div>
      <p className="tp-signup-lead">{lead}</p>
      <h1 ref={heading} tabIndex={-1} className="tp-title">
        {title}
      </h1>
      {hint && <p className="tp-sub">{hint}</p>}
      <div className="tp-signup-answer">{children}</div>
    </>
  );
}

function Name({ form, change }: Input) {
  return (
    <Question
      lead="你好，我是交集的小云"
      title="大家怎么称呼你？"
      hint="活动里会显示这个名字，之后可以修改。"
    >
      <input
        className="tp-signup-line"
        value={form.name}
        onChange={(event) => change({ ...form, name: event.target.value })}
        placeholder="名字或昵称"
        aria-label="名字或昵称"
        maxLength={16}
        autoComplete="nickname"
        enterKeyHint="next"
        required
      />
    </Question>
  );
}

function Channels({ form, change }: Input) {
  return (
    <div role="group" aria-label="联系方式类型" className="tp-signup-channels">
      {ContactKind.options.map((kind) => (
        <button
          type="button"
          key={kind}
          aria-pressed={kind === form.kind}
          onClick={() => change(chooseChannel(form, kind))}
        >
          {channels[kind].name}
        </button>
      ))}
    </div>
  );
}

function ContactInput({ form, change }: Input) {
  const channel = channels[form.kind];
  const problem = form.value && contactProblem(form);
  return (
    <>
      <input
        key={form.kind}
        className="tp-signup-line"
        data-registration-contact=""
        value={form.value}
        onChange={(event) => change({ ...form, value: event.target.value })}
        placeholder={channel.placeholder}
        aria-label={channel.placeholder}
        maxLength={80}
        autoComplete={channel.complete}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        inputMode={channel.mode}
        enterKeyHint="next"
        aria-invalid={!!problem}
        aria-describedby={problem ? "contact-problem contact-hint" : "contact-hint"}
        required
      />
      {problem && (
        <p className="tp-register-error" id="contact-problem" role="status">
          {problem}
        </p>
      )}
    </>
  );
}

function Contact({ form, change, recovery }: Fields) {
  const greeting = recovery
    ? "账号已创建，联系方式还需要核对"
    : `${form.name.trim()}，很高兴认识你`;
  return (
    <Question
      lead={greeting}
      title="别人怎么联系你？"
      hint={recovery ? "检查后重新保存，不会再注册一次。" : "至少留一个。以后参加活动都不用再填。"}
    >
      <Channels form={form} change={change} />
      <ContactInput form={form} change={change} />
      <p id="contact-hint" className="tp-signup-note">
        默认成为好友后，对方才看得到。主办方看不到，推荐也不会读取。
      </p>
    </Question>
  );
}

function inviteMessage(invite: Invite) {
  if (invite.status === "checking") return "正在查找活动…";
  if (invite.status === "ok")
    return `「${invite.title}」${invite.approval ? "，需要主办方通过" : ""}`;
  if (invite.status === "bad") return invite.message;
  return "";
}

function Invitation({ form, change, invite, retryInvite }: Fields) {
  return (
    <>
      <input
        className="tp-signup-line"
        value={form.code}
        onChange={(event) => change({ ...form, code: normalizeCode(event.target.value) })}
        placeholder="邀请码（选填）"
        aria-label="活动邀请码"
        aria-describedby="invite-status"
        aria-invalid={invite.status === "bad"}
        autoCapitalize="characters"
        spellCheck={false}
        autoComplete="off"
      />
      <p id="invite-status" className="tp-register-invite" data-state={invite.status} role="status">
        {inviteMessage(invite)}
        {invite.status === "bad" && (
          <button type="button" onClick={retryInvite}>
            重新查找
          </button>
        )}
      </p>
    </>
  );
}

function Confirmation(fields: Fields) {
  const { askCode } = fields;
  return (
    <Question
      lead="最后一步"
      title={askCode ? "有活动邀请码吗？" : "最后确认一下"}
      hint={askCode ? "没有也可以先进来看看。" : "注册后回到原来的页面。报名或名单核验仍由你确认。"}
    >
      {askCode && <Invitation {...fields} />}
      {agreementFields(fields)}
    </Question>
  );
}

export function RegistrationFields(fields: Fields) {
  if (fields.form.step === 0) return <Name {...fields} />;
  if (fields.form.step === 1) return <Contact {...fields} />;
  return <Confirmation {...fields} />;
}
