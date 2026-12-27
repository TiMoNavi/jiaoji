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
      {question.kind === "short_text" ? (
        <label>
          提供名单建议
          <select
            value={question.prefill_field ?? ""}
            onChange={(e) => {
              const value = e.currentTarget.value;
              change({
                ...question,
                prefill_field: value === "name" || value === "role" ? value : undefined,
              });
            }}
          >
            <option value="">不提供</option>
            <option value="name">姓名</option>
            <option value="role">身份</option>
          </select>
        </label>
      ) : (
        <Choices question={question} change={change} />
      )}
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
        本场最多 {limits.questions}{" "}
        题。必答题适用于普通报名和名单直通。名单建议仅在核验后提供，需本人确认。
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
