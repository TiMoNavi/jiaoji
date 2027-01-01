import { api, ApiFailure, errorText } from "@jiaoji/api-client";
import { CloudState, SkyButton } from "@jiaoji/web-kit/sky";
import type { ActivityFeedback, FeedbackOpinion, FeedbackTopic } from "@jiaoji/schema";
import { useEffect, useState, type FormEvent } from "react";

function useCurrentForm(path: string) {
  const [form, setForm] = useState<ActivityFeedback>();
  const [error, setError] = useState("");
  const [attempt, reload] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)]);
    api<ActivityFeedback>(path, "GET", undefined, signal).then(
      (data) => {
        if (!request.signal.aborted) setForm(data);
      },
      (reason) => {
        if (!request.signal.aborted) setError(errorText(reason));
      },
    );
    return () => request.abort();
  }, [path, attempt]);
  function retry() {
    setForm(undefined);
    setError("");
    reload((n) => n + 1);
  }
  return { form, setForm, error, setError, retry };
}

function useFeedback(eventId: string, instanceId?: string) {
  const path =
    `/events/${eventId}/activities/feedback` +
    (instanceId ? "?instance_id=" + encodeURIComponent(instanceId) : "");
  const { form, setForm, error, setError, retry } = useCurrentForm(path);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || saving) return;
    const { version, opinion, topic } = form;
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      setForm(
        await api<ActivityFeedback>(
          path,
          "PUT",
          { version, opinion, topic },
          AbortSignal.timeout(15_000),
        ),
      );
      setSaved(true);
    } catch (failure) {
      if (
        failure instanceof ApiFailure &&
        ["not_found", "forbidden", "unauthorized"].includes(failure.code)
      )
        setForm(undefined);
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }
  return { form, setForm, error, saved, setSaved, saving, send, retry };
}

const ratings: [FeedbackOpinion | null, string][] = [
  ["again", "还想再参加"],
  ["okay", "还可以"],
  ["improve", "希望有改进"],
  [null, "暂不回答"],
];
const topics: [FeedbackTopic | null, string][] = [
  ["process", "流程安排"],
  ["venue", "场地设施"],
  ["people", "认识和交流"],
  [null, "没有意见"],
];

function Questions({
  form,
  setForm,
}: {
  form: ActivityFeedback;
  setForm: (next: ActivityFeedback) => void;
}) {
  return (
    <>
      <fieldset>
        <legend>这次体验怎么样？</legend>
        {ratings.map(([opinion, label]) => (
          <label key={label}>
            <input
              type="radio"
              name="opinion"
              checked={form.opinion === opinion}
              onChange={() => setForm({ ...form, opinion })}
            />
            {label}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>哪方面最需要改进？</legend>
        {topics.map(([topic, label]) => (
          <label key={label}>
            <input
              type="radio"
              name="topic"
              checked={form.topic === topic}
              onChange={() => setForm({ ...form, topic })}
            />
            {label}
          </label>
        ))}
      </fieldset>
    </>
  );
}

function FeedbackResult({ saved, error, retry }: ReturnType<typeof useFeedback>) {
  return (
    <>
      {saved && (
        <CloudState compact pose="cheer" role="status">
          已保存，谢谢你的反馈。
        </CloudState>
      )}
      {error && (
        <CloudState compact role="alert">
          {error}{" "}
          <button type="button" onClick={retry}>
            重新读取
          </button>
        </CloudState>
      )}
    </>
  );
}

export function Feedback({ eventId, instanceId }: { eventId: string; instanceId?: string }) {
  const feedback = useFeedback(eventId, instanceId);
  const { form, setForm, error, saving, setSaved, send } = feedback;
  if (form && form.state !== "open")
    return (
      <CloudState role="status">
        {form.state === "upcoming"
          ? "活动结束后，可以回来填写反馈。"
          : "本场反馈已经截止，谢谢参与。"}
      </CloudState>
    );
  return (
    <form className="mh-feedback" onSubmit={send} onChange={() => setSaved(false)}>
      {!form && !error && (
        <CloudState pose="find" role="status">
          正在查看你的答卷…
        </CloudState>
      )}
      {form && (
        <>
          <p>主办方只看到匿名汇总。再次提交只更新这份答卷。</p>
          <fieldset disabled={saving}>
            <Questions form={form} setForm={setForm} />
          </fieldset>
          <SkyButton type="submit" disabled={saving}>
            {saving ? "提交中…" : form.version ? "更新反馈" : "提交反馈"}
          </SkyButton>
        </>
      )}
      <FeedbackResult {...feedback} />
    </form>
  );
}
