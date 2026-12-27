import {
  REGISTRATION_LIMITS,
  type RegistrationQuestion,
  type RegistrationForm,
  type RegistrationAnswer,
} from "@jiaoji/schema";
import { useId } from "react";
import { answerText, type Values, type AnswerValue } from "./answers";

type QuestionProps = {
  question: RegistrationQuestion;
  value: AnswerValue | undefined;
  suggestion: AnswerValue | undefined;
  change: (value: AnswerValue) => void;
};

function TextAnswer({ question, value, suggestion, change }: QuestionProps) {
  return (
    <>
      <input
        type="text"
        aria-label={question.label}
        autoComplete="off"
        required={question.required}
        maxLength={REGISTRATION_LIMITS.shortText}
        value={typeof value === "string" ? value : ""}
        onChange={(e) => change(e.currentTarget.value)}
      />
      {typeof suggestion === "string" && suggestion && (
        <button type="button" className="en-link" onClick={() => change(suggestion)}>
          使用名单建议「{suggestion}」
        </button>
      )}
    </>
  );
}

function Choices({ question, value, change }: QuestionProps) {
  const name = useId();
  if (question.kind === "short_text") return null;
  const many = question.kind === "multiple_choice";
  const selected = Array.isArray(value) ? value : [];
  function pick(id: string, checked: boolean) {
    if (!many) return change(id);
    change(checked ? [...selected, id] : selected.filter((item) => item !== id));
  }
  return (
    <>
      {question.options.map(({ id, label }) => (
        <label key={id} className="en-choice">
          <input
            name={name}
            type={many ? "checkbox" : "radio"}
            required={!many && question.required}
            checked={many ? selected.includes(id) : value === id}
            onChange={(e) => pick(id, e.currentTarget.checked)}
          />
          <span>{label}</span>
        </label>
      ))}
      {!many && !question.required && value && (
        <button type="button" className="en-link" onClick={() => change("")}>
          清除选择
        </button>
      )}
    </>
  );
}

type FieldsProps = {
  form: RegistrationForm;
  prefill: RegistrationAnswer[];
  values: Values;
  onChange: (id: string, value: AnswerValue) => void;
};

export function QuestionFields({ form, prefill, values, onChange }: FieldsProps) {
  return (
    <>
      {form.questions
        .filter((q) => q.active)
        .map((question, index) => {
          const props = {
            question,
            value: values.get(question.id),
            suggestion: prefill.find((item) => item.question_id === question.id)?.value,
            change: (value: AnswerValue) => onChange(question.id, value),
          };
          return (
            <fieldset className="en-question" key={question.id}>
              <legend>
                {index + 1}. {question.label}
                <small>
                  {question.kind === "multiple_choice" ? "可多选 · " : ""}
                  {question.required ? "必答" : "选答"}
                </small>
              </legend>
              {question.kind === "short_text" ? <TextAnswer {...props} /> : <Choices {...props} />}
            </fieldset>
          );
        })}
    </>
  );
}

export function AnswerSheet({
  form,
  answers,
}: {
  form: RegistrationForm;
  answers: RegistrationAnswer[];
}) {
  return (
    <dl className="en-sheet">
      {form.questions
        .filter((q) => q.active)
        .map((q) => (
          <div key={q.id}>
            <dt>{q.label}</dt>
            <dd>{answerText(q, answers)}</dd>
          </div>
        ))}
    </dl>
  );
}
