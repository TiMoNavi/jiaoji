import {
  ACTIVITY_BLOCKS,
  blockDefinition,
  type ActivityHomeModule,
  type ActivityHomeSession,
  type BlockDescription,
  type MemberHomeSlot,
  type WidgetEntry,
} from "@jiaoji/schema";
import type { HomeData } from "./sources";
import { entryFor, type HomeSlot, type State } from "./entry";
import { localTime } from "./time";

type Session = ActivityHomeSession | null;

function configured({ event }: HomeData) {
  const options = event.settings.entrances;
  return !!(
    options?.order?.length ||
    options?.hidden?.length ||
    options?.removed?.length ||
    options?.widgets?.length
  );
}

function detail(item: ActivityHomeModule, state: State, data: HomeData) {
  if (item.status === "upcoming") {
    return item.opens_at
      ? `待 · ${localTime(item.opens_at, data.event.time_zone)} 开放`
      : "尚未到时间";
  }
  const { home } = blockDefinition(item.kind);
  if (item.status === "blocked") return home.blocked ?? "查看参与条件";
  if (home.results && (item.actions.includes("results") || item.status === "completed"))
    return home.results;
  return state.detail ?? home.detail;
}

function activitySlot(item: ActivityHomeModule, data: HomeData, session: Session): HomeSlot[] {
  const describe = entryFor(item.kind)?.describe;
  const state = describe ? describe(item, { data, session }) : {};
  if (!state) return [];
  const { title, label, icon } = blockDefinition(item.kind);
  const { icon: custom, ...publicItem } = (state.visible ?? item) as ActivityHomeModule & {
    icon?: string;
  };
  const actions =
    item.status === "upcoming" || item.status === "blocked"
      ? item.actions.filter((action) => action === "view")
      : item.actions;
  const value: MemberHomeSlot = {
    kind: item.kind,
    instance_id: item.activity_id.toLowerCase(),
    icon: custom && custom.length <= 1000 ? custom : icon,
    focus: false,
    label: item.title === title ? label : item.title,
    status: item.status,
    detail: detail(item, state, data),
    activity: { ...publicItem, activity_id: item.activity_id.toLowerCase(), actions },
  };
  return [{ value, state, listed: true }];
}

function priority(slot: HomeSlot) {
  const status = slot.value.status;
  const available = status === "available" ? 2 : status === "completed" ? 1 : 0;
  return 3 * (slot.state.priority ?? 0) + available;
}

function placeholder(block: BlockDescription, offline: boolean): HomeSlot {
  return {
    listed: true,
    state: {},
    value: {
      kind: block.kind,
      label: block.label,
      activity: null,
      focus: false,
      status: offline ? "unavailable" : "closed",
      detail: offline ? "暂不可用，请重试" : "未开启",
    },
  };
}

function activityGroups(data: HomeData, session: Session) {
  const defaults: HomeSlot[] = [];
  const more: HomeSlot[] = [];
  const hasOrder = !!data.event.settings.entrances?.order?.length;
  for (const block of ACTIVITY_BLOCKS) {
    if (!block.pages.includes("member")) continue;
    const items =
      data.activity?.modules.filter((row) => row.kind === block.kind && row.status !== "closed") ??
      [];
    const group = items.flatMap((row) => activitySlot(row, data, session));
    const [first, ...remaining] = group.toSorted((a, b) => priority(b) - priority(a));
    // 未手排时，新板块按创建顺序展示，但只指定种类的引导仍优先指向当前可用的一项。
    if (!hasOrder && block.engine !== "native") {
      if (first) first.preferredForGuide = true;
      defaults.push(...group);
      continue;
    }
    // 原来的八格按种类保留占位，不会带出关闭实例的编号或名称。
    if (first) defaults.push(first);
    else if (block.engine === "native" && (!configured(data) || !data.activity))
      defaults.push(placeholder(block, !data.activity));
    more.push(...remaining);
  }
  return { defaults, more };
}

function widgetSlot(widget: WidgetEntry, data: HomeData): HomeSlot[] {
  const { kind, title, id, open, initial } = widget;
  const block = blockDefinition(kind);
  if (!block.pages.includes("member")) return [];
  const describe = entryFor(kind)?.widget;
  const state = describe ? describe(data, widget) : {};
  const settings = data.event.settings.entrances;
  if (!open || !state)
    return !configured(data) && initial === "always" ? [placeholder(block, false)] : [];
  return [
    {
      listed: !!id || initial === "always" || !!settings?.order?.includes(kind),
      state,
      value: {
        kind,
        label: title,
        icon: block.icon,
        instance_id: id?.toLowerCase(),
        ...(state.canPost !== undefined && id ? { can_post: state.canPost } : {}),
        activity: null,
        detail: state.detail ?? block.home.detail,
        status: "available",
        focus: false,
      },
    },
  ];
}

function caption(rows: HomeSlot[]) {
  const counts = new Map<string, number>();
  const used = new Map<string, number>();
  for (const { value } of rows) {
    if (value.status !== "closed") counts.set(value.label, (counts.get(value.label) ?? 0) + 1);
  }
  for (const { value } of rows) {
    if ((counts.get(value.label) ?? 0) < 2 || !value.instance_id) continue;
    const index = (used.get(value.label) ?? 0) + 1;
    used.set(value.label, index);
    value.label += " · " + index;
  }
}

function byBlockOrder(a: HomeSlot, b: HomeSlot) {
  return blockDefinition(a.value.kind).order - blockDefinition(b.value.kind).order;
}

export function ordinarySlots(data: HomeData, session: Session) {
  const { defaults, more } = activityGroups(data, session);
  const widgets = data.widgets.flatMap((widget) => widgetSlot(widget, data));
  const slots = [...defaults, ...widgets];
  const settings = data.event.settings.entrances;
  if (settings && configured(data)) {
    slots.push(...more);
    const order = new Map(settings.order?.map((key, index) => [key.toLowerCase(), index]));
    const rank = ({ value }: HomeSlot) =>
      order.get(value.instance_id ?? value.kind) ?? order.get(value.kind) ?? Infinity;
    slots.sort((a, b) => rank(a) - rank(b) || byBlockOrder(a, b));
  } else {
    slots.sort(byBlockOrder);
    slots.push(...more);
  }
  caption(slots);
  return slots;
}
