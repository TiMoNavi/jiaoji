import { QuestionTarget } from "./mapping";
import { newRequestId } from "@jiaoji/web-kit/lib/utils";
import {
  REGISTRATION_LIMITS as limits,
  type RegistrationQuestion,
  type RegistrationFormChange,
} from "@jiaoji/schema";

type Kind = RegistrationQuestion["kind"];
type Option = { id: string; label: string };
type ChoiceQuestion = Exclude<RegistrationQuestion, { kind: "short_text" }>;
type EditProps = {
  question: RegistrationQuestion;
  change: (question: RegistrationQuestion) => void;
  index: number;
  remove: () => void;
};

const kinds: Record<Kind, string> = {
  short_text: "短文本",
  single_choice: "单选",
  multiple_choice: "多选",
};
const option = (): Option => ({ id: newRequestId(), label: "" });
function newQuestion(kind: Kind): RegistrationQuestion {
  const common = { id: newRequestId(), label: "", active: true, required: false };
  return kind === "short_text"
    ? { ...common, kind }
    : { ...common, kind, options: [option(), option()] };
}

function Choices({ question, change }: { question: ChoiceQuestion; change: EditProps["change"] }) {
  const { options } = question;
  function edit(id: string, label: string) {
    change({ ...question, options: options.map((o) => (o.id === id ? { ...o, label } : o)) });
  }
  return (
    <div className="en-stack">
      {options.map(({ id, label }, i) => (
        <div className="en-option" key={id}>
          <input
            type="text"
            value={label}
            aria-label={"选项 " + (i + 1)}
            placeholder={"选项 " + (i + 1)}
            maxLength={limits.optionLabel}
            onChange={(e) => edit(id, e.currentTarget.value)}
          />
          <button
            type="button"
            className="en-link en-danger"
            aria-label={"删除选项 " + (i + 1)}
            disabled={options.length <= 2}
            onClick={() => change({ ...question, options: options.filter((o) => o.id !== id) })}
          >
            删除
          </button>
        </div>
      ))}
      <button
        type="button"
        className="en-link"
        disabled={options.length >= limits.options}
        onClick={() => change({ ...question, options: [...options, option()] })}
      >
        添加选项
      </button>
    </div>
  );
}

function QuestionBody({ question, change, index }: EditProps) {
  return (
    <>
      <label>
        第 {index + 1} 题 · {kinds[question.kind]}
        <input
          type="text"
          placeholder="输入问题"
          value={question.label}
          maxLength={limits.label}
          onChange={(e) => change({ ...question, label: e.currentTarget.value })}
        />
      </label>
      {question.kind !== "short_text" && <Choices question={question} change={change} />}
      <QuestionTarget question={question} change={change} />
    </>
  );
}

function EditQuestion(props: EditProps) {
  const { question, change, remove, index } = props;
  return (
    <section
      className="en-stack en-editor"
      data-inactive={!question.active}
      aria-label={"第 " + (index + 1) + " 题"}
    >
      <QuestionBody {...props} />
      <div className="en-toolbar">
        <label className="en-choice">
          <input
            type="checkbox"
            checked={question.required}
            onChange={(e) => change({ ...question, required: e.currentTarget.checked })}
          />
          必答
        </label>
        <label className="en-choice">
          <input
            type="checkbox"
            checked={question.active}
            onChange={(e) => change({ ...question, active: e.currentTarget.checked })}
          />
          启用此题
        </label>
        <button type="button" className="en-link en-danger" onClick={remove}>
          删除此题
        </button>
      </div>
    </section>
  );
}

type EditorProps = {
  draft: RegistrationFormChange;
  change: (draft: RegistrationFormChange) => void;
};

function AddButtons({ draft, change }: EditorProps) {
  const { questions } = draft;
  return (
    <div className="en-actions">
      {(Object.keys(kinds) as Kind[]).map((kind) => (
        <button
          key={kind}
          type="button"
          className="ev-ghost"
          disabled={questions.length >= limits.questions}
          onClick={() => change({ ...draft, questions: [...questions, newQuestion(kind)] })}
        >
          添加{kinds[kind]}
        </button>
      ))}
    </div>
  );
}
export function Questions({ draft, change }: EditorProps) {
  const { questions } = draft;
  const update = (next: RegistrationQuestion[]) => change({ ...draft, questions: next });
  return (
    <>
      <label className="en-choice">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(e) => change({ ...draft, enabled: e.currentTarget.checked })}
        />
        启用报名题
      </label>
      <p className="en-muted">
        本场最多 {limits.questions} 题，必答题也适用于名单直通。称呼已随报名提供，不必重复询问。
        身份、会什么各限一道启用题。名单建议要本人核验并确认，不能直接用于画像。
      </p>
      <p className="en-contact-rule">
        默认看不到联系方式。如确有需要，请单独添加短文本，选择“联系方式”并说明用途。
      </p>
      <div className="en-columns">
        {questions.map((q, index) => (
          <EditQuestion
            key={q.id}
            question={q}
            index={index}
            change={(item) =>
              update(questions.map((current) => (current.id === q.id ? item : current)))
            }
            remove={() => update(questions.filter((current) => current.id !== q.id))}
          />
        ))}
      </div>
      <AddButtons draft={draft} change={change} />
    </>
  );
}
