import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { api } from "@jiaoji/api-client";
import {
  PublicEvent,
  PublicEventSettings,
  widgetByInstance,
  widgetEntries,
  widgetIds,
  type OwnedEvent,
} from "@jiaoji/schema";
import { EventHome } from "../event-home";
import { canApply, joinLabel } from "../invitation-state";
import { useResource } from "../manage/resources";

type Source = { id: string; code: string };

export async function readInvitation(
  { id, code }: Source,
  signal: AbortSignal,
): Promise<PublicEvent> {
  const raw = await api("/invites/" + encodeURIComponent(code), "GET", undefined, signal);
  const parsed = PublicEvent.safeParse(raw);
  if (!parsed.success) throw new Error("邀请内容不完整。");
  const event = parsed.data;
  const current = event.viewer?.event_id;
  if (event.status === "draft" || event.code !== code || (current && current !== id))
    throw new Error("邀请信息已经变化，请回到后台核对最新链接。");
  // 接口仍按当前账号查。只把公开邀请字段交给模板，不带本人的身份、取消原因或名单查询权限。
  return {
    code,
    status: event.status,
    info: event.info,
    settings: event.settings,
    announcement: event.announcement,
    join_policy: event.join_policy,
    join_deadline: event.join_deadline,
    registration: event.registration,
    full: event.full,
    viewer: null,
    people_visibility: "organizer",
  };
}

function PreviewActions({ event, ended }: { event: PublicEvent; ended: boolean }) {
  const lookup =
    !ended && event.join_policy !== "roster" && (event.full || event.registration !== "open");
  return (
    <div className="ev-actions">
      <button type="button" className="ev-ghost" disabled>
        分享海报
      </button>
      {lookup && (
        <button type="button" className="ev-ghost" disabled>
          核对名单
        </button>
      )}
      <button
        type="button"
        className="ev-primary"
        disabled
        data-available={canApply(event, ended, null)}
      >
        {joinLabel(event, ended, null)}
      </button>
    </div>
  );
}

export function ReadOnlyInvitation({ event, url }: { event: PublicEvent; url: string }) {
  if (event.status === "cancelled")
    return <p className="ce-invitation-status">“{event.info.title}”已取消。</p>;
  const ended = !!event.info.ends_at && Date.parse(event.info.ends_at) <= Date.now();
  return (
    <div className="ce-invitation-page" tabIndex={0} role="region" aria-label="邀请页内容">
      <fieldset disabled>
        <EventHome
          event={event}
          url={url}
          ended={ended}
          embedded
          activityPanel={null}
          previewActions={<PreviewActions event={event} ended={ended} />}
        />
      </fieldset>
    </div>
  );
}

function InvitationContent({ code, id }: Source) {
  const read = useCallback(
    (signal: AbortSignal) => readInvitation({ code, id }, signal),
    [code, id],
  );
  const { data, error, loading, load } = useResource(read);
  if (loading)
    return (
      <p className="ce-invitation-status" role="status">
        正在读取邀请…
      </p>
    );
  if (error || !data)
    return (
      <div className="ce-invitation-status" role="alert">
        <p>{error || "暂时读不到邀请。"}</p>
        <button className="ap-link" type="button" onClick={load}>
          重新读取
        </button>
      </div>
    );
  return <ReadOnlyInvitation event={data} url={window.location.origin + "/e/" + code} />;
}

// 只压入同一地址，保留后台锚点及 Next 的完整状态。后退已经离开这一条时不再退第二次。
export function previewHistory(dialog: HTMLDialogElement) {
  const { history, location } = window;
  const url = location.href;
  try {
    history.pushState(history.state, "");
  } catch {
    // 浏览器限制写历史时仍可用关闭按钮和 Escape。
    return;
  }
  const key = window.navigation?.currentEntry?.key;
  let left = false;
  function back() {
    left = true;
    dialog.close();
  }
  window.addEventListener("popstate", back);
  return () => {
    window.removeEventListener("popstate", back);
    if (!left && location.href === url && window.navigation?.currentEntry?.key === key)
      history.back();
  };
}

function PreviewHeading({ close }: { close: () => void }) {
  return (
    <header>
      <div>
        <h2>邀请页预览</h2>
        <p>这是访客看到的样子，预览时不能报名。</p>
      </div>
      <button className="ap-link" type="button" onClick={close}>
        关闭
      </button>
    </header>
  );
}

const publicWidgets = widgetIds.filter((kind) => Object.hasOwn(PublicEventSettings.shape, kind));

// 只让公开内容重新读取，保留外层弹窗、焦点和后退记录。人数变化只在满员状态改变时影响邀请。
export function invitationContentKey(event: OwnedEvent, now: number) {
  const { info, settings, status, code } = event;
  if (status === "cancelled") return JSON.stringify([code, status, info.title]);
  const reached = (date: string | null) => date !== null && Date.parse(date) <= now;
  const entries = widgetEntries(settings);
  return JSON.stringify([
    code,
    status,
    info,
    settings.poster_id,
    publicWidgets.map((kind) => widgetByInstance(entries, kind)?.open ?? false),
    event.announcement_public ? event.announcement : "",
    event.join_policy,
    event.registration_paused,
    event.join_deadline,
    reached(event.join_deadline),
    reached(info.ends_at),
    info.capacity !== null && event.member_count >= info.capacity,
  ]);
}

type Props = { event: OwnedEvent; className: string };
export function InvitationPreview({ event, className }: Props) {
  const { id, code } = event;
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open || !dialog.current) return;
    dialog.current.showModal();
    return previewHistory(dialog.current);
  }, [open]);
  if (!code) return null;
  return (
    <>
      <button
        type="button"
        className={className}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.currentTarget.focus({ preventScroll: true });
          setOpen(true);
        }}
      >
        看邀请页
      </button>
      <dialog
        ref={dialog}
        className="ce-invitation-dialog"
        aria-label="邀请页预览"
        onCancel={(e) => e.stopPropagation()}
        onClose={() => setOpen(false)}
      >
        <PreviewHeading close={() => dialog.current?.close()} />
        {open && (
          <InvitationContent key={invitationContentKey(event, Date.now())} id={id} code={code} />
        )}
      </dialog>
    </>
  );
}
