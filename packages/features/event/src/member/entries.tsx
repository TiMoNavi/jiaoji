import { Suspense, type ComponentType } from "react";
import { CloudState } from "@jiaoji/web-kit/sky";
import {
  BLOCKS,
  findBlock,
  widgetIds,
  originalWidgetId,
  type BlockKey,
  type ContentReport,
  type MemberHome,
  type MemberHomeSlot,
  type NotificationKind,
  type PublicEvent,
} from "@jiaoji/schema";
import { entrances } from "../generated/extensions/entrances";

export interface WidgetProps {
  eventId: string;
  instanceId?: string;
  organizer: boolean;
  settings: PublicEvent["settings"];
  home?: MemberHome;
  onClose: () => void;
}

export interface MemberEntry {
  Page?: ComponentType<WidgetProps>;
  dialog?: boolean;
  participantOnly?: boolean;
  menu?: boolean;
  legacy?: (home: MemberHome) => boolean;
  invitation?: { position: "first" | "last"; locked: string };
  notice?: { param: "target" | "activity"; hints: Partial<Record<NotificationKind, string>> };
  publicMessage?: boolean;
  report?: { kind: ContentReport["target_kind"]; label: string };
  exitAfterClosure?: boolean;
  recommendation?: readonly [string, string];
  poster?: boolean;
  viewPosterWhenBlocked?: boolean;
}

const registry: Partial<Record<string, MemberEntry>> = entrances;
export function moduleFor(key: string) {
  return Object.hasOwn(registry, key) ? registry[key] : undefined;
}

export function noticeFor(kind: NotificationKind) {
  if (kind === "activity_update") return;
  const block = BLOCKS.find((item) => item.notifications.includes(kind));
  if (!block) return;
  const notice = moduleFor(block.kind)?.notice;
  return {
    destination: block.kind,
    param: notice?.param ?? "target",
    hint: notice?.hints[kind] ?? "查看" + block.label,
  };
}

export function publicMessage() {
  return BLOCKS.find((item) => moduleFor(item.kind)?.publicMessage)?.kind;
}

export function reportTitle(kind: ContentReport["target_kind"]) {
  const entry = Object.values(registry).find((item) => item?.report?.kind === kind);
  return entry?.report?.label ?? "内容";
}

export function slotId(slot: MemberHomeSlot) {
  return slot.instance_id ?? slot.activity?.activity_id;
}

export function visibleSlot(slot: MemberHomeSlot) {
  return slot.status !== "closed" && slot.status !== "unavailable";
}

export function slotFor(home: MemberHome, key: string, id?: string) {
  const widget = widgetIds.find((kind) => kind === key);
  if (!widget)
    return home.slots.find(
      (slot) => slot.kind === key && (!id || slotId(slot)?.toLowerCase() === id.toLowerCase()),
    );
  const original = originalWidgetId(widget);
  const requested = id?.toLowerCase() ?? original;
  return home.slots.find(
    (slot) => slot.kind === key && (slotId(slot)?.toLowerCase() ?? original) === requested,
  );
}

export function secondaryEntries(home: MemberHome) {
  return home.secondary ?? widgetIds.filter((kind) => moduleFor(kind)?.legacy?.(home));
}

export function widgetOpen(home: MemberHome, key: string, id?: string) {
  const slot = slotFor(home, key, id);
  if (slot) return visibleSlot(slot);
  return (
    !id &&
    !home.slots.some((slot) => slot.kind === key) &&
    secondaryEntries(home).some((item) => item === key)
  );
}

export function ComponentPage({ kind, ...props }: WidgetProps & { kind: BlockKey }) {
  const Page = moduleFor(kind)?.Page;
  if (!Page || !findBlock(kind)?.pages.includes("member"))
    return <CloudState role="status">这个入口暂时不可用，请回活动主页查看。</CloudState>;
  return (
    <Suspense
      fallback={
        <CloudState pose="find" role="status">
          正在打开…
        </CloudState>
      }
    >
      <Page key={[props.eventId, kind, props.instanceId].join("/")} {...props} />
    </Suspense>
  );
}
