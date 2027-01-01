import { CloudState } from "@jiaoji/web-kit/sky";
import { useId, useState } from "react";
import { MessageCircleHeart, ChevronDown } from "lucide-react";
import { choices, meeting, type Meeting, type Answer } from "./service";
import { useRequest } from "./use-request";

type Selection = { answer: Answer; submitted: boolean };
type FormProps = { value: Selection; save: (answer: Answer) => void };
function FeedbackForm({ value, save }: FormProps) {
  const [answer, setAnswer] = useState(value.answer);
  const group = useId();
  const unchanged = answer === value.answer;
  return (
    <>
      <fieldset>
        <legend>后来聊上了吗？</legend>
        <div className="mail-options">
          {choices.map(([key, label]) => (
            <label key={key}>
              <input
                name={group}
                type="radio"
                checked={answer === key}
                onChange={() => setAnswer(key)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mail-buttons">
        <button
          type="button"
          className="mail-primary"
          disabled={unchanged}
          onClick={() => save(answer)}
        >
          保存我的反馈
        </button>
        {unchanged && value.submitted && <span role="status">已保存，可修改</span>}
      </div>
    </>
  );
}

function useMeeting(scope: Meeting) {
  const [open, setOpen] = useState(false);
  const { run, busy, value, error } = useRequest<Selection>();
  const update = (answer?: Answer) =>
    void run(async (signal) => ({
      answer: await meeting(scope, signal, answer),
      submitted: answer !== undefined,
    }));
  function toggle() {
    if (!open) update();
    setOpen(!open);
  }
  return { busy, toggle, open, update, value, error };
}

export function MeetingFeedback(scope: Meeting) {
  const { busy, toggle, open, update, value, error } = useMeeting(scope);
  return (
    <section className="mail-meeting">
      <button
        className="mail-link"
        type="button"
        aria-expanded={open}
        disabled={busy}
        onClick={toggle}
      >
        <MessageCircleHeart size={17} /> 见面反馈 <ChevronDown size={15} />
      </button>
      {open && (
        <div className="mail-feedback">
          <p>自愿回答。对方看不到你的选择，主办方只能看汇总。</p>
          {busy && (
            <CloudState compact role="status">
              正在核对你的反馈…
            </CloudState>
          )}
          {error && (
            <CloudState role="alert" compact pose="find">
              {error}
              <button type="button" className="mail-link" onClick={() => update()}>
                重新读取反馈
              </button>
            </CloudState>
          )}
          {value && <FeedbackForm value={value} save={update} />}
        </div>
      )}
    </section>
  );
}
