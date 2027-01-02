import { Cloud } from "@jiaoji/web-kit/sky";
import { QuestionField } from "./fields";
import { Review, Start } from "./summary";
import { type Step, type WalkProps, useStep, useWalkFrame } from "./use-step";
import "./stages.css";
import "./mobile.css";

type View = { step: Step; props: WalkProps };

type ProgressProps = View & { exit: () => void; pending: boolean };

function Progress({ step, props, exit, pending }: ProgressProps) {
  const { total, index, editing, advance } = step;
  return (
    <header className="en-progress">
      <button
        type="button"
        className="en-link en-back"
        disabled={!editing && index === 1}
        onClick={() => void advance(-1)}
      >
        返回
      </button>
      <progress max={total} value={index} aria-label={"第 " + index + " 步，共 " + total + " 步"} />
      <span>
        {index} / {total}
      </span>
      <button
        className="en-exit en-link"
        type="button"
        onClick={props.mine.correction_of ? props.reload : exit}
      >
        {props.mine.correction_of ? "取消修改" : pending ? "保存并退出" : "关闭"}
      </button>
    </header>
  );
}

function StepContent({ props, step }: View) {
  const { mine, sheet, context, flow, participant } = props;
  const { question, value, edit, issue } = step;
  const review = { mine, sheet, participant, edit };
  if (step.start) return <Start {...review} title={flow?.title} context={context} />;
  if (!question) return <Review {...review} />;
  const suggestion = mine.prefill.find((item) => item.question_id === question.id)?.value;
  return (
    <>
      <p className="en-eyebrow">
        {step.editing ? "修改这一项" : mine.correction_of ? "补正报名答卷" : "主办方想问"}
      </p>
      <QuestionField
        key={question.id}
        question={question}
        value={value}
        contacts={context.contacts}
        suggestion={suggestion}
        prior={sheet.plan.carried.get(question.id)}
        change={(answer) => sheet.update(question.id, answer)}
      />
      {issue && value?.length ? (
        <p role="alert" className="ev-error">
          {issue}
        </p>
      ) : null}
      {mine.correction_of && <p className="en-muted">取消修改会保留原答卷。</p>}
    </>
  );
}

function label({ step, props }: View) {
  const { mine, flow, sheet } = props;
  if (props.busy) return "处理中…";
  if (step.editing) return "改好了";
  if (step.start)
    return sheet.plan.prompts.length === sheet.plan.active.length ? "开始" : "都对，继续";
  if (step.question) return !step.question.required && !step.value?.length ? "跳过这题" : "下一步";
  if (mine.correction_of) return "提交补正并重新申请";
  if (!flow) return "提交答卷";
  return flow.mode ? "提交答卷并" + flow.label : flow.label;
}

function StepPage({ step, props }: View) {
  const { mine, flow, run, sheet, proceed } = props;
  return (
    <div className="en-walk-page" tabIndex={-1} aria-label={"第 " + step.index + " 步"}>
      <Cloud pose="write" className="en-mobile-cloud sky-float" />
      {step.reapplyHint && <p className="en-muted">{step.reapplyHint}</p>}
      {sheet.plan.resume && <p className="en-eyebrow">接着上次的草稿填写</p>}
      <StepContent step={step} props={props} />
      {step.start && mine.complete && flow && (
        <button type="button" className="en-link" onClick={() => void run(proceed)}>
          跳过本版答卷，{flow.label}
        </button>
      )}
      {step.final && flow?.approval && <p className="en-muted">提交后需等主办方通过，才能入场。</p>}
      {sheet.saved && <p role="status">已保存草稿，提交前只有你能看到。</p>}
    </div>
  );
}

function Aside({ props }: Pick<View, "props">) {
  const { sheet, flow } = props;
  return (
    <aside className="en-walk-aside">
      <Cloud pose="write" className="sky-float" />
      <p>这场报名</p>
      <strong>{flow?.title ?? "我的报名答卷"}</strong>
      <p>
        已填 {sheet.answers.length} / {sheet.plan.active.length} 题
      </p>
      <p>草稿只有你可见。提交后，本场主办方可以查看答卷。</p>
      <p>只有标明带入画像的身份和技能，才会出现在你的画像草稿里。</p>
    </aside>
  );
}

function Controls({ props, step }: View) {
  const { sheet } = props;
  const blocked = step.issue !== "" || (step.final && sheet.needConsent && !sheet.consent);
  return (
    <footer className="en-walk-actions">
      <button type="submit" className="ev-primary" disabled={blocked || props.busy}>
        {label({ props, step })}
      </button>
    </footer>
  );
}

export function Walk(props: WalkProps) {
  const step = useStep(props);
  const { frame, exit, pending } = useWalkFrame(props, step);
  return (
    <form
      ref={frame}
      className="en-walk"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!props.busy) void step.advance(1);
      }}
    >
      <Aside props={props} />
      <fieldset className="en-fields" disabled={props.busy}>
        <Progress step={step} props={props} exit={exit} pending={pending} />
        <StepPage step={step} props={props} />
        <Controls step={step} props={props} />
      </fieldset>
    </form>
  );
}
