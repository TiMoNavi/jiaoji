import {
  REGISTRATION_LIMITS as limits,
  type RegistrationQuestion,
  type RegistrationAnswer,
  type RegistrationForm,
  type ContactChannel,
  type ContactKind,
} from "@jiaoji/schema";
import { useId } from "react";
import { answerText, type AnswerValue } from "./answers";
import { destinationNote } from "./targets";
import type { Reused } from "./reuse";

export const channelNames: Record<ContactKind, string> = {
  wechat_id: "微信",
  phone: "手机号",
  email: "邮箱",
};

type QuestionProps = {
  question: RegistrationQuestion;
  value: AnswerValue | undefined;
  suggestion: AnswerValue | undefined;
  contacts: ContactChannel[];
  prior?: Reused;
  change: (value: AnswerValue) => void;
};

function ContactChoices({ contacts, change }: Pick<QuestionProps, "contacts" | "change">) {
  if (!contacts.length) return null;
  return (
    <div className="en-contact-choices">
      <small>可自行填写，或选一项带入。提交后本场主办方会看到这一项。</small>
      {contacts.map((item, index) => (
        <button type="button" key={item.id} className="en-link" onClick={() => change(item.value)}>
          使用我的{channelNames[item.kind]}
          {contacts.length > 1 ? " · " + (index + 1) : ""}
        </button>
      ))}
    </div>
  );
}

function TextAnswer(props: QuestionProps) {
  const { question, value, suggestion, change } = props;
  const maxLength = question.target === "role" ? limits.profileRole : limits.shortText;
  return (
    <>
      <input
        type="text"
        aria-label={question.label}
        autoComplete="off"
        required={question.required}
        maxLength={maxLength}
        value={typeof value === "string" ? value : ""}
        placeholder={question.target === "skills" ? "例如，电路、结构设计" : "在这里填写"}
        onChange={(e) => change(e.currentTarget.value)}
      />
      {question.target === "skills" && (
        <small>用顿号或逗号分开，最多 20 项，每项 80 字以内。</small>
      )}
      {question.target === "contact" && <ContactChoices {...props} />}
      {(!question.target || question.target === "organizer") &&
        typeof suggestion === "string" &&
        suggestion && (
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
    <div className="en-chips">
      {question.options.map(({ id, label }) => (
        <label key={id} className="en-chip">
          <input
            name={name}
            type={many ? "checkbox" : "radio"}
            required={!many && question.required}
            checked={many ? selected.includes(id) : value === id}
            onChange={(event) => pick(id, event.currentTarget.checked)}
          />
          <span>{label}</span>
        </label>
      ))}
      {!many && !question.required && value && (
        <button type="button" className="en-link" onClick={() => change("")}>
          清除选择
        </button>
      )}
    </div>
  );
}

export function QuestionField(props: QuestionProps) {
  const { question, prior } = props;
  return (
    <fieldset className="en-question">
      <legend>
        {question.label}
        <small>
          {question.kind === "multiple_choice" ? "可多选 · " : ""}
          {question.required ? "必答" : "选答"}
        </small>
      </legend>
      {prior && (
        <p className="en-muted">
          你之前填过“{prior.labels.join("、")}”。
          {!prior.value && "这场的选项或填写方式不同，请重新核对。"}
        </p>
      )}
      {question.kind === "short_text" ? <TextAnswer {...props} /> : <Choices {...props} />}
      <p
        className="en-purpose"
        data-mapped={question.target === "role" || question.target === "skills"}
      >
        {destinationNote(question)}
      </p>
    </fieldset>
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
            <small className="en-muted">{destinationNote(q)}</small>
          </div>
        ))}
    </dl>
  );
}
