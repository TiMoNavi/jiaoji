import { DOMAIN_EVENTS, type LiveChange } from "@jiaoji/schema";

type Listener = (message: LiveChange | null) => void;
type Notice = { eventId: string; change: LiveChange };

export function project(topic: string, payload: unknown): Notice | undefined {
  if (topic === "event.reports.changed") {
    const item = DOMAIN_EVENTS[topic].safeParse(payload);
    if (item.success) return { eventId: item.data.event_id, change: { scope: "notification" } };
  }
  if (topic === "activity.instance.changed") {
    const item = DOMAIN_EVENTS[topic].safeParse(payload);
    if (!item.success) return;
    return {
      eventId: item.data.event_id,
      change: { scope: "activity", activity_id: item.data.activity_id },
    };
  }
  if (
    topic === "event.duties.changed" ||
    topic === "event.member.changed" ||
    topic === "event.roster.changed"
  ) {
    const item = DOMAIN_EVENTS[topic].safeParse(payload);
    if (item.success) return { eventId: item.data.event_id, change: { scope: "enrollment" } };
  }
  if (
    topic === "event.settings.changed" ||
    topic === "event.phase.changed" ||
    topic === "event.deleted"
  ) {
    const item = DOMAIN_EVENTS[topic].safeParse(payload);
    if (item.success) return { eventId: item.data.event_id, change: { scope: "event" } };
  }
}

export class UpdateFeed {
  private readonly rooms = new Map<string, Set<Listener>>();
  private active = false;

  get ready() {
    return this.active;
  }

  open() {
    this.active = true;
  }

  close() {
    this.active = false;
    for (const listeners of this.rooms.values()) {
      for (const listener of listeners) listener(null);
    }
    this.rooms.clear();
  }

  subscribe(id: string, listener: Listener) {
    const room = id.toLowerCase();
    const listeners = this.rooms.get(room) ?? new Set<Listener>();
    this.rooms.set(room, listeners);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size && this.rooms.get(room) === listeners) this.rooms.delete(room);
    };
  }

  receive(fields: string[]) {
    const data = new Map<string, string>();
    for (let i = 0; i + 1 < fields.length; i += 2) data.set(fields[i]!, fields[i + 1]!);
    const room = data.get("key")?.toLowerCase();
    if (!room) return;
    const listeners = this.rooms.get(room);
    if (!listeners?.size) return;
    let notice;
    try {
      notice = project(data.get("topic") ?? "", JSON.parse(data.get("payload") ?? ""));
    } catch {
      // 损坏的记录不能中断其他场次或被写入日志。
      return;
    }
    if (!notice || notice.eventId.toLowerCase() !== room) return;
    for (const listener of listeners) listener(notice.change);
  }
}
