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
import { CloudState } from "@jiaoji/web-kit/sky";
import { EventHome } from "../event-home";
import { canApply, invitationStatus, joinLabel } from "../invitation-state";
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
    artwork: event.artwork,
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
    return <CloudState className="ce-invitation-status">“{event.info.title}”已取消。</CloudState>;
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
      <CloudState pose="hi" className="ce-invitation-status" role="status">
        正在读取邀请…
      </CloudState>
    );
  if (error || !data)
    return (
      <CloudState className="ce-invitation-status" role="alert">
        <p>{error || "暂时读不到邀请。"}</p>
        <button className="ap-link" type="button" onClick={load}>
          重新读取
        </button>
      </CloudState>
    );
  return <ReadOnlyInvitation event={data} url={window.location.origin + "/e/" + code} />;
}

function entryKey() {
  return window.navigation?.currentEntry?.key;
}

// 浏览器回到带锚点的记录时，可能在 popstate 之后才清空弹窗刚归还的焦点。
function restoreFocus(button: HTMLButtonElement, returned: boolean, atOrigin: () => boolean) {
  const page = button.ownerDocument;
  const available = () => page.activeElement === button || page.activeElement === page.body;
  if (!available() || !button.isConnected) return;
  // 浏览器可能忽略过于频繁的返回请求。到期只清理，不能让下一次导航触发旧回焦。
  const expiry = setTimeout(cancel, 1000);
  let frame: number | undefined;
  function cancel() {
    clearTimeout(expiry);
    window.removeEventListener("popstate", restore);
    page.removeEventListener("focusin", cancel, { capture: true });
    page.removeEventListener("pointerdown", cancel, { capture: true });
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = undefined;
  }
  function restore() {
    if (!atOrigin() || !available()) return cancel();
    frame = window.requestAnimationFrame(() => {
      cancel();
      if (atOrigin() && button.isConnected && page.activeElement === page.body)
        button.focus({ preventScroll: true });
    });
  }
  page.addEventListener("focusin", cancel, { capture: true });
  page.addEventListener("pointerdown", cancel, { capture: true });
  if (returned) restore();
  else window.addEventListener("popstate", restore, { once: true });
  return cancel;
}

// 只压入同一地址，保留后台锚点及 Next 的完整状态。后退已经离开这一条时不再退第二次。
export function previewHistory(dialog: HTMLDialogElement, button?: HTMLButtonElement) {
  const { history, location } = window;
  const url = location.href;
  const origin = entryKey();
  try {
    history.pushState(history.state, "");
  } catch {
    // 浏览器限制写历史时仍可用关闭按钮和 Escape。
    return;
  }
  const key = entryKey();
  let left = false;
  function back() {
    left = true;
    dialog.close();
  }
  window.addEventListener("popstate", back, { once: true });
  return () => {
    window.removeEventListener("popstate", back);
    if (location.href !== url || (!left && entryKey() !== key)) return;
    const atOrigin = () => location.href === url && entryKey() === origin;
    const cancel = button && !dialog.open ? restoreFocus(button, left, atOrigin) : undefined;
    try {
      if (!left) history.back();
    } catch {
      // 页面不再活跃时，浏览器可能拒绝后退。此时仅保留原生关闭效果。
      cancel?.();
      return;
    }
    return cancel;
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
  const { registration, ended, full } = invitationStatus(event, now);
  const entries = widgetEntries(settings);
  return JSON.stringify([
    code,
    status,
    info,
    settings.poster_id,
    event.artwork,
    publicWidgets.map((kind) => widgetByInstance(entries, kind)?.open ?? false),
    event.announcement_public ? event.announcement : "",
    event.join_policy,
    event.registration_paused,
    event.join_deadline,
    registration,
    ended,
    full,
  ]);
}

function usePreviewDialog() {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const pending = useRef<(() => void) | undefined>(undefined);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    if (!open || !dialog.current || !trigger.current) return;
    pending.current?.();
    dialog.current.showModal();
    const finish = previewHistory(dialog.current, trigger.current);
    return () => {
      pending.current = finish?.();
    };
  }, [open]);
  useLayoutEffect(() => () => pending.current?.(), []);
  return { dialog, trigger, open, setOpen };
}

type Props = { event: OwnedEvent; className: string };
export function InvitationPreview({ event, className }: Props) {
  const { id, code } = event;
  const { dialog, trigger, open, setOpen } = usePreviewDialog();
  if (!code) return null;
  return (
    <>
      <button
        type="button"
        ref={trigger}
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
