import { REGISTRATION_LIMITS, type RegistrationQuestion } from "@jiaoji/schema";
import { destinations, retarget, type Destination } from "./targets";
import "./editor.css";

type Props = { question: RegistrationQuestion; change: (next: RegistrationQuestion) => void };

function allowed(kind: RegistrationQuestion["kind"]): Destination[] {
  if (kind === "short_text") return ["organizer", "role", "skills", "contact"];
  if (kind === "multiple_choice") return ["organizer", "skills"];
  return ["organizer", "role", "skills"];
}

function ContactPurpose({ question, change }: Props) {
  return (
    <label>
      联系方式用途
      <input
        type="text"
        required
        value={question.contact_purpose ?? ""}
        placeholder="例如，活动前发送场地变更通知"
        maxLength={REGISTRATION_LIMITS.contactPurpose}
        onChange={(e) => change({ ...question, contact_purpose: e.currentTarget.value })}
      />
      <small>参加者会看到用途。只给这场的主办方，不进画像和推荐。</small>
    </label>
  );
}
function RosterHint({ question, change }: Props) {
  if (question.kind !== "short_text") return null;
  return (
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
  );
}

function Visibility(props: Props) {
  const { question } = props;
  switch (question.target) {
    case "contact":
      return <ContactPurpose {...props} />;
    case "role":
    case "skills":
      return (
        <p className="en-muted">
          主办方可看答卷。此项还会带入本人画像草稿，核对并发布后才能用于推荐。
          {question.kind === "short_text" &&
            (question.target === "role" ? "身份最多 120 字。" : "技能最多 20 项，用顿号分开。")}
        </p>
      );
    default:
      return (
        <>
          <p className="en-muted">只给本场主办方，例如 T 恤尺码、到场时间。不进画像和推荐。</p>
          <RosterHint {...props} />
        </>
      );
  }
}

export function QuestionTarget(props: Props) {
  const { question, change } = props;
  const options = allowed(question.kind);
  return (
    <div className="en-destination">
      <label>
        这题对应的资料
        <select
          value={question.target ?? "organizer"}
          onChange={(event) => {
            const value = options.find((item) => item === event.currentTarget.value);
            if (value) change(retarget(question, value));
          }}
        >
          {options.map((item) => (
            <option key={item} value={item}>
              {destinations[item]}
            </option>
          ))}
        </select>
      </label>
      <Visibility {...props} />
    </div>
  );
}
