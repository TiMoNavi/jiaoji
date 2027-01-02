import type { ReactNode } from "react";
import { X } from "lucide-react";
import { PaperDialog } from "@jiaoji/web-kit/components/flow/profile-overlay";
import { Select } from "@jiaoji/web-kit/components/aui/select-clean";
import type { ShareFeedback } from "./sharing-feedback";
import "./sharing-panel.css";

const choices = [
  ["yes", "愿意"],
  ["no", "不愿意"],
  ["unknown", "暂不回答"],
] as const;
type Props = { feedback: ShareFeedback };

function EventChoice({ feedback }: Props) {
  const { options, event, select, unavailable, retry } = feedback.scope;
  if (retry)
    return (
      <p role="alert">
        活动暂时无法读取。<button onClick={retry}>重试</button>
      </p>
    );
  return (
    <>
      {unavailable && <p role="alert">你指定的活动目前不能提交反馈，未记入其他活动。</p>}
      {select && options.length && (!event || options.length > 1) ? (
        <Select
          label="反馈所属活动"
          value={event?.id ?? null}
          onChange={select}
          disabled={!!feedback.pending}
          placeholder="请选择一场你已参加的活动"
          options={options.map(({ id, title }) => ({ value: id, label: title }))}
        />
      ) : (
        event && <p className="share-scope">{event.title}</p>
      )}
    </>
  );
}

function Intention({ feedback }: Props) {
  const { pending, record, result } = feedback;
  if (!result) return null;
  return (
    <div role="group" aria-label="分享意愿">
      <p>你愿意把这份个人说明书分享给别人吗？</p>
      <div className="share-options">
        {choices.map(([willingness, label]) => (
          <button
            key={willingness}
            type="button"
            disabled={!!pending}
            aria-pressed={result.willingness === willingness}
            onClick={() => void record({ willingness })}
          >
            {label}
          </button>
        ))}
      </div>
      <small>可改选或取消回答，不影响公开范围、入场和推荐。</small>
    </div>
  );
}

function Outcome({ feedback }: Props) {
  const { result, pending, downloaded, canConfirm, record } = feedback;
  if (!result) return null;
  return (
    <div className="share-outcome">
      <h4>本场记录</h4>
      <p>
        {result.copied ? "已复制链接" : "未记录复制"} · {result.saved ? "已保存长图" : "未确认保存"}{" "}
        · {result.shared ? "已分享" : "未确认分享"}
      </p>
      {canConfirm && (
        <div className="share-options">
          {downloaded && !result.saved && (
            <button type="button" disabled={!!pending} onClick={() => void record("saved")}>
              我已保存长图
            </button>
          )}
          {!result.shared && (
            <button type="button" disabled={!!pending} onClick={() => void record("shared")}>
              我确认已分享
            </button>
          )}
        </div>
      )}
      <small>复制成功会单独记录。文件存好或实际发出后再确认。不会收集收件人。</small>
    </div>
  );
}

function Responses({ feedback }: Props) {
  const { error, pending, retry } = feedback;
  return (
    <>
      <Intention feedback={feedback} />
      <Outcome feedback={feedback} />
      {pending && <p role="status">{pending === "read" ? "正在读取本场记录…" : "正在保存…"}</p>}
      {error && retry && (
        <p role="alert">
          {error} <button onClick={() => void feedback.record(retry)}>重试</button>
        </p>
      )}
    </>
  );
}

export function SharingPanel({ feedback, children }: Props & { children?: ReactNode }) {
  if (!feedback.open) return null;
  const { scope, close } = feedback;
  const title = children ? "公开与分享" : "分享反馈";
  return (
    <PaperDialog label={title} className="share-modal" onClose={close}>
      <header>
        <h2>{title}</h2>
        <button type="button" onClick={close} aria-label="关闭">
          <X aria-hidden size={18} />
        </button>
      </header>
      {children}
      {!!(scope.options.length || scope.unavailable || scope.retry) && (
        <section>
          {children && <h3>分享反馈 · 自愿填写</h3>}
          <EventChoice feedback={feedback} />
          {scope.event && <Responses feedback={feedback} />}
        </section>
      )}
    </PaperDialog>
  );
}

export function FeedbackLink({ feedback, saved }: Props & { saved?: boolean }) {
  if (!feedback.scope.event) return null;
  return (
    <button type="button" className="share-review" onClick={feedback.show}>
      {feedback.error ? "反馈未保存，点此重试" : saved ? "核对保存和分享" : "分享反馈（选填）"}
    </button>
  );
}
