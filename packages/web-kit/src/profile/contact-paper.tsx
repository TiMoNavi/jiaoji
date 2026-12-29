"use client";

import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { contactImageUrl, type ContactSurface } from "@jiaoji/api-client";
import type { LiveContact } from "@jiaoji/blocks";
import {
  CONTACT_METHODS,
  type ContactSectionItem,
  type ProfileContactSection,
  type ProfileData,
} from "@jiaoji/schema";
import type { EventPeer } from "../contacts";
import { ProfilePaper } from "./profile-paper";
import { maskedItems, readPanel, type ContactPage } from "./contact-access";
import { keepContactPosition } from "./contact-position";
import { watchContacts, type ContactSnapshot } from "./contact-watch";
import { ContactBar } from "./contact-bar";
import { useContactFlow } from "./contact-flow";
import "./contact-paper.css";

type Props = {
  surface: ContactSurface;
  profile: ProfileData;
  peer?: EventPeer;
  eventNeeds?: readonly string[];
  onClose?: () => void;
  onChange?: () => void;
  viewer?: string;
  onPanel?: (panel: ProfileContactSection) => void;
  position?: { top: number };
  extra?: ReactNode;
  children?: ReactNode;
};

type Choices = {
  hint: () => void;
  failed: () => void;
  copy: (item: ContactSectionItem) => void;
};

export function liveContact(
  surface: ContactSurface,
  items: ContactSectionItem[],
  actions: Choices,
) {
  const row: LiveContact = { qrCodes: [], links: [] };
  for (const item of items) {
    const method = CONTACT_METHODS.find((entry) => entry.kind === item.kind);
    if (!method) continue;
    const title = method.format === "qr" ? method.name : method.shortName;
    if (method.format === "qr") {
      row.qrCodes.push(
        "ticket" in item
          ? {
              kind: method.kind,
              title,
              image: { src: contactImageUrl(surface, method.kind, item.ticket), alt: title },
              failed: actions.failed,
            }
          : { kind: method.kind, title, locked: actions.hint },
      );
    } else if ("value" in item) {
      row.links.push({
        title: (item.label || title) + "：" + item.value,
        choose: () => actions.copy(item),
      });
    } else {
      row.links.push({ title: title + "：同意后可看", choose: actions.hint, locked: true });
    }
  }
  return row;
}

// 只接受当前阅读区里此次授权的全部缩略图和已打开的预览，头像或旧图片不能恢复重试机会。
export function loadedContactImages(
  root: HTMLElement,
  target: EventTarget,
  surface: ContactSurface,
  panel: ProfileContactSection,
) {
  const images = Array.from(
    root.querySelectorAll<HTMLImageElement>(
      ".profile-paper[data-live-contact] #contact :is(.qr-list img.qr-image, #qr-preview img.qr-preview-image)",
    ),
  );
  if (!images.some((image) => image === target)) return false;
  const urls = panel.items.flatMap((item) =>
    "ticket" in item ? [contactImageUrl(surface, item.kind, item.ticket)] : [],
  );
  const expected = new Set(urls);
  for (const image of images) {
    const src = image.getAttribute("src");
    if (!image.complete || !image.naturalWidth || !src || !urls.includes(src)) return false;
    if (image.classList.contains("qr-image")) expected.delete(src);
  }
  return expected.size === 0;
}

function useWatch(page: ContactPage) {
  // 外层按读者、场次、本人和发布版隔离。推荐号只核对起草和发送，发出后移除它不能取消已确认的联系栏。
  const key = JSON.stringify(page.surface);
  const [last, update] = useState<{ key: string; value: ContactSnapshot }>({
    key,
    value: { masked: [] },
  });
  const snapshot: ContactSnapshot =
    last.key === key ? last.value : { masked: maskedItems(last.value.current?.panel) };
  const active = useRef<ReturnType<typeof watchContacts> | null>(null);
  const read = useEffectEvent((signal: AbortSignal) => readPanel(page, signal));
  useLayoutEffect(() => {
    const review = (active.current = watchContacts({
      read: (signal) => read(signal),
      update: (value) => update({ key, value }),
    }));
    return () => review.stop();
  }, [key]);
  const retry = () => active.current?.retry();
  function refresh(reason?: string) {
    active.current?.conceal(reason);
    if (!reason) retry();
  }
  function failed() {
    if (snapshot.current) active.current?.imageFailed(snapshot.current);
  }
  function loaded(event: React.SyntheticEvent<HTMLDivElement>) {
    const view = snapshot.current;
    if (view && loadedContactImages(event.currentTarget, event.target, page.surface, view.panel))
      active.current?.imagesLoaded(view);
  }
  return { ...snapshot, retry, refresh, failed, loaded };
}

function jumpToContact(node: HTMLElement | null) {
  const contact = node?.querySelector<HTMLElement>("#contact");
  if (!contact) return;
  contact.tabIndex = -1;
  contact.focus({ preventScroll: true });
  contact.scrollIntoView({ block: "start", behavior: "instant" });
}

function useReaderPosition(
  position?: Props["position"],
  state?: ProfileContactSection["state"],
  details?: ReactNode,
) {
  const root = useRef<HTMLDivElement>(null);
  const spacer = useRef<HTMLDivElement>(null);
  const home = useRef<{ top: number } | null>(null);
  // 确认已申请后，下一次同场复核才会移除推荐理由。此时底栏状态仍相同，须在绘制前重新测量。
  useLayoutEffect(() => {
    const body = root.current;
    if (!body || !spacer.current) return;
    const pane = position ? body : body.closest<HTMLElement>(".paper-public");
    if (!pane) return;
    const current = position ?? (home.current ??= { top: pane.scrollTop });
    return keepContactPosition(pane, spacer.current, current, body);
  }, [position, state, details]);
  function jump() {
    jumpToContact(root.current);
    if (!home.current) return;
    const pane = root.current?.closest<HTMLElement>(".paper-public");
    if (pane) home.current.top = pane.scrollTop;
  }
  return { root, spacer, jump };
}

function usePanelChange(panel?: ProfileContactSection, onPanel?: Props["onPanel"]) {
  const notify = useEffectEvent((fresh: ProfileContactSection) => onPanel?.(fresh));
  useEffect(() => {
    if (panel) notify(panel);
  }, [panel]);
}

function LivePaper({ page, ...props }: Props & { page: ContactPage }) {
  const { profile, eventNeeds, onClose, extra, children } = props;
  const watch = useWatch(page);
  const flow = useContactFlow(page, watch.current, watch.refresh, props.onChange);
  usePanelChange(flow.panel, props.onPanel);
  const { root, spacer, jump } = useReaderPosition(props.position, flow.panel?.state, children);
  const live = liveContact(page.surface, flow.panel?.items ?? watch.masked, {
    hint: () => flow.show("hint"),
    failed: watch.failed,
    copy: flow.copy,
  });
  return (
    <>
      <div
        ref={root}
        onLoadCapture={watch.loaded}
        className={onClose ? "paper-scroll" : "paper-reader"}
      >
        <ProfilePaper
          profile={profile}
          eventId={page.peer?.eventId}
          eventNeeds={eventNeeds}
          liveContact={live}
        />
        {children}
        {(props.position || !onClose) && <div aria-hidden ref={spacer} />}
      </div>
      <ContactBar
        name={profile.owner.displayName}
        flow={flow}
        error={watch.error}
        retry={() => watch.refresh()}
        jump={jump}
        close={onClose}
        extra={extra}
      />
    </>
  );
}

/** 只有普通访问和活动里已核对的完整画像使用这一入口。预览、匿名分享和导出均不取联系栏。 */
export function ContactPaper(props: Props) {
  const { profile, surface, peer } = props;
  const page = {
    surface,
    version: profile.meta.publishedNo ?? 0,
    owner: profile.meta.view === "owner",
    viewer: props.viewer,
    peer,
  };
  const identity =
    peer && page.viewer ? [peer.eventId, peer.targetId, page.viewer, page.version] : page;
  return <LivePaper key={JSON.stringify(identity)} {...props} page={page} />;
}
