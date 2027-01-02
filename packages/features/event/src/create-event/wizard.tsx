import { useLayoutEffect, useRef } from "react";
import { joinOptions } from "@jiaoji/schema";
import { CloudState } from "@jiaoji/web-kit/sky";
import { EditSheet, Preview } from "./preview";
import { Idea, TemplatePicker } from "./template-picker";
import { Details } from "./fields";
import { Success } from "./success";
import { publishLabel, templateGroup, type Form } from "./model";
import { useWorkflow, type Workflow } from "./workflow";

function heading(form: Form) {
  if (form.step === 1) return "办一场活动";
  if (form.step === 3) return "参加者会看到这样";
  return templateGroup(form)!.card.label + " · " + joinOptions[form.join!].label;
}

function StepTitle({ form }: { form: Form }) {
  const title = useRef<HTMLHeadingElement>(null);
  const previous = useRef(form.step);
  useLayoutEffect(() => {
    // 同一个底栏按钮下一屏可能变成「发布」，切屏后不能停在那里。
    if (previous.current !== form.step) {
      title.current?.closest(".ce-flow")?.scrollTo({ top: 0 });
      title.current?.focus({ preventScroll: true });
    }
    previous.current = form.step;
  }, [form.step]);
  return (
    <h1 ref={title} tabIndex={-1}>
      {heading(form)}
    </h1>
  );
}

function Header({ form, edit, busy }: Workflow) {
  const { step } = form;
  return (
    <>
      <header className="ce-head">
        {step === 1 ? (
          <a href="/events">取消</a>
        ) : (
          <button type="button" disabled={busy} onClick={() => edit({ step: step === 2 ? 1 : 2 })}>
            上一步
          </button>
        )}
        <StepTitle form={form} />
        {step === 1 ? <a href="/organizer/new/chat">历史对话</a> : <span />}
      </header>
      <div
        className="ce-progress"
        role="progressbar"
        aria-label="办活动的步骤"
        aria-valuemin={1}
        aria-valuenow={step}
        aria-valuemax={3}
      >
        {[1, 2, 3].map((index) => (
          <i key={index} data-active={index <= step} />
        ))}
      </div>
    </>
  );
}

function Message({ issue, conflict, separate }: Workflow) {
  if (!issue) return null;
  return (
    <CloudState className="ce-problem" compact role="alert">
      {issue.message}
      {conflict && (
        <div className="ce-retry">
          <a className="ce-link" href={conflict.href}>
            {conflict.eventId ? "打开原活动" : "查看我的活动"}
          </a>
          <button type="button" className="ce-link" onClick={separate}>
            保留当前内容另办
          </button>
        </div>
      )}
    </CloudState>
  );
}

function controls(form: Form, busy: boolean) {
  if (form.step === 1) return form.template ? "下一步" : "先选一种活动";
  if (form.step === 2) return "看看效果";
  if (busy) return "正在发布…";
  return publishLabel(form);
}

function DraftStatus({ warning, restored, restart, busy }: Workflow) {
  const message = restored ? "已恢复上次的草稿" : "草稿自动保存在这台设备";
  return (
    <div className="ce-save">
      <span role="status" className={warning ? "ce-problem" : undefined}>
        {warning || message}
      </span>
      <button type="button" className="ce-link" disabled={busy} onClick={restart}>
        重新开始
      </button>
    </div>
  );
}

function Footer(state: Workflow) {
  const { form, busy, next } = state;
  return (
    <footer className="ce-foot">
      <DraftStatus {...state} />
      <Message {...state} />
      <button
        className="host-primary"
        type="button"
        disabled={busy || !form.template || !form.join}
        onClick={(event) => {
          if (event.detail > 1) return;
          if (form.step === 3) event.currentTarget.focus({ preventScroll: true });
          next();
        }}
      >
        {controls(form, busy)}
      </button>
    </footer>
  );
}

function Screen(state: Workflow) {
  const { form } = state;
  return (
    <div key={form.step} className="ce-body">
      <fieldset disabled={state.busy}>
        {form.step === 1 && (
          <>
            <Idea {...state} />
            {form.assisted && (
              <p className="ce-tip">能确认的内容已经填好，请再选活动类型和谁能来。</p>
            )}
            <TemplatePicker {...state} />
          </>
        )}
        {form.step === 2 && <Details {...state} />}
        {form.step === 3 && <Preview {...state} />}
      </fieldset>
    </div>
  );
}

function StaleAccount({
  publication,
  stale,
  retry,
}: Pick<Workflow, "publication" | "stale" | "retry">) {
  return (
    <CloudState role="alert" className="sky-card">
      {publication === "confirmed" && "活动已发布，暂不展示邀请。"}
      {publication === "possible" && "尚未确认发布结果，请先查看我的活动。"}
      {stale}{" "}
      {retry ? (
        <button className="ap-link" type="button" onClick={retry}>
          重新核对账号
        </button>
      ) : (
        <a className="ap-link" href="/organizer/new/form">
          重新打开表单
        </a>
      )}{" "}
      <a className="ap-link" href="/events">
        查看我的活动
      </a>
    </CloudState>
  );
}

export function CreateWizard({ owner }: { owner: string }) {
  const state = useWorkflow(owner);
  if (state.stale)
    return <StaleAccount stale={state.stale} publication={state.publication} retry={state.retry} />;
  if (state.checking)
    return (
      <CloudState role="status" pose="card">
        正在核对账号…
      </CloudState>
    );
  if (state.saved) return <Success event={state.saved} />;
  if (state.conflict && state.conflict.publication !== "conflict")
    return (
      <section className="sky-card">
        <Message {...state} />
        <button className="ce-link" type="button" onClick={state.restart}>
          重新开始
        </button>
      </section>
    );
  return (
    <div className="host-surface ce-flow sky-motion" key={state.form.request}>
      <Header {...state} />
      <Screen {...state} />
      <Footer {...state} />
      {state.field && (
        <EditSheet
          field={state.field}
          form={state.form}
          edit={state.edit}
          close={() => state.open(undefined)}
        />
      )}
    </div>
  );
}
