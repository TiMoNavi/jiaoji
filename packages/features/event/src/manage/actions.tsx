import type { OwnedEvent } from "@jiaoji/schema";
import { api, errorText } from "@jiaoji/api-client";
import { useState } from "react";
import type { EventEditorProps } from "./settings";

function useOwnerActions(event: OwnedEvent) {
  const [confirming, setConfirming] = useState<"" | "end" | "delete">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const published = event.status === "published";
  const { starts_at: start, ends_at: end } = event.info;
  const running =
    published &&
    !!start &&
    Date.parse(start) <= Date.now() &&
    (!end || Date.parse(end) > Date.now());

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
      setConfirming("");
    }
  }
  return { event, confirming, setConfirming, error, busy, published, running, run };
}

type OwnerActions = ReturnType<typeof useOwnerActions>;
function DuplicateEvent({ event, run, busy }: OwnerActions) {
  return (
    <li>
      <div>
        <b>复制成新活动</b>
        <small>内容、类型和报名方式带过去，日期和邀请码不带，成为一份新草稿</small>
      </div>
      <button
        type="button"
        className="ap-pill"
        disabled={busy}
        onClick={() =>
          void run(async () => {
            const copy = await api<OwnedEvent>(`/events/${event.id}/duplicate`, "POST");
            window.location.assign(`/organizer/${copy.id}`);
          })
        }
      >
        复制
      </button>
    </li>
  );
}

function EndEvent({
  event,
  confirming,
  setConfirming,
  run,
  busy,
  onChange,
}: OwnerActions & EventEditorProps) {
  return (
    <li>
      <div>
        <b>提前结束活动</b>
        <small>把结束时间改成现在，报名随即关闭，活动进入“往期”</small>
      </div>
      {confirming === "end" ? (
        <span className="ap-confirm">
          <button
            type="button"
            className="ap-pill ap-pill-danger"
            disabled={busy}
            onClick={() =>
              void run(async () =>
                onChange(await api<OwnedEvent>(`/events/${event.id}/end`, "POST")),
              )
            }
          >
            确认结束
          </button>
          <button type="button" className="ap-pill" onClick={() => setConfirming("")}>
            取消
          </button>
        </span>
      ) : (
        <button type="button" className="ap-pill" onClick={() => setConfirming("end")}>
          结束
        </button>
      )}
    </li>
  );
}

function DeleteDraft({ event, confirming, setConfirming, run, busy }: OwnerActions) {
  return (
    <li>
      <div>
        <b>删除这份草稿</b>
        <small>删掉后找不回来。已发布的活动不能删除</small>
      </div>
      {confirming === "delete" ? (
        <span className="ap-confirm">
          <button
            type="button"
            className="ap-pill ap-pill-danger"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await api(`/events/${event.id}`, "DELETE");
                window.location.assign("/events");
              })
            }
          >
            确认删除
          </button>
          <button type="button" className="ap-pill" onClick={() => setConfirming("")}>
            取消
          </button>
        </span>
      ) : (
        <button
          type="button"
          className="ap-pill ap-pill-quiet"
          style={{ opacity: 1 }}
          onClick={() => setConfirming("delete")}
        >
          删除
        </button>
      )}
    </li>
  );
}

/** 复制、提前结束、删除。都要再点一次确认 */
export function MoreActions({ event, onChange }: EventEditorProps) {
  const actions = useOwnerActions(event);
  const { error, published, running } = actions;
  // 结束、复制、删除只有创建者能做
  if (!event.is_owner) return null;

  return (
    <section className="ap-card ap-more">
      <h2>更多操作</h2>
      <ul>
        <DuplicateEvent {...actions} />
        {running && <EndEvent {...actions} onChange={onChange} />}
        {!published && <DeleteDraft {...actions} />}
      </ul>
      {error && (
        <p role="alert" className="ev-error">
          {error}
        </p>
      )}
    </section>
  );
}
