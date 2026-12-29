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
import type { ContactSectionItem, ProfileContactSection, ProfileData } from "@jiaoji/schema";
import type { EventPeer } from "../contacts";
import { ProfilePaper } from "./profile-paper";
import { readPanel, type ContactPage } from "./contact-access";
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

const labels = {
  wechat: "微信二维码",
  social: "社交媒体二维码",
  wechat_id: "微信",
  phone: "电话",
  email: "邮箱",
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
    const { kind } = item;
    const title = labels[kind];
    if (kind === "wechat" || kind === "social") {
      row.qrCodes.push(
        "ticket" in item
          ? {
              title,
              image: { src: contactImageUrl(surface, kind, item.ticket), alt: title },
              failed: actions.failed,
            }
          : { title, locked: actions.hint },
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

function useWatch(page: ContactPage) {
  const [snapshot, update] = useState<ContactSnapshot>({ masked: [] });
  const active = useRef<ReturnType<typeof watchContacts> | null>(null);
  const read = useEffectEvent((signal: AbortSignal) => readPanel(page, signal));
  useEffect(() => {
    const review = (active.current = watchContacts({ read: (signal) => read(signal), update }));
    return () => review.stop();
  }, []);
  const retry = () => active.current?.retry();
  function refresh(reason?: string) {
    active.current?.conceal(reason);
    if (!reason) retry();
  }
  function failed() {
    active.current?.conceal("二维码暂时无法查看，请重新核对授权。");
  }
  return { ...snapshot, retry, refresh, failed };
}

function jumpToContact(node: HTMLElement | null) {
  const contact = node?.querySelector<HTMLElement>("#contact");
  if (!contact) return;
  contact.tabIndex = -1;
  contact.focus({ preventScroll: true });
  contact.scrollIntoView({ block: "start", behavior: "instant" });
}

function useReaderPosition(position?: Props["position"]) {
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = root.current;
    if (!position || !node) return;
    const frame = requestAnimationFrame(() => {
      node.scrollTop = position.top;
    });
    const remember = () => {
      position.top = node.scrollTop;
    };
    node.addEventListener("scroll", remember);
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("scroll", remember);
    };
  }, [position]);
  return root;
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
  usePanelChange(watch.current?.panel, props.onPanel);
  const root = useReaderPosition(props.position);
  const live = liveContact(page.surface, watch.current?.panel.items ?? watch.masked, {
    hint: () => flow.show("hint"),
    failed: watch.failed,
    copy: flow.copy,
  });
  return (
    <>
      <div ref={root} className={onClose ? "paper-scroll" : "paper-reader"}>
        <ProfilePaper
          profile={profile}
          eventId={page.peer?.eventId}
          eventNeeds={eventNeeds}
          liveContact={live}
        />
        {children}
      </div>
      <ContactBar
        name={profile.owner.displayName}
        flow={flow}
        error={watch.error}
        retry={() => watch.refresh()}
        jump={() => jumpToContact(root.current)}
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
  return <LivePaper key={JSON.stringify(page)} {...props} page={page} />;
}
