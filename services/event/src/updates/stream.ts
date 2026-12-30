import { AppError, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import type { LiveChange } from "@jiaoji/schema";
import type { EventSignups } from "../service/types";
import { requireManager } from "../service/access";
import type { UpdateFeed } from "./feed";

type Options = {
  updates?: UpdateFeed;
  signups: EventSignups;
  signedIn: (c: Context) => Promise<string>;
};
type Access = { feed: UpdateFeed; id: string; signal: AbortSignal; verify: () => Promise<void> };
const encoder = new TextEncoder();

class Subscription {
  private readonly changes = new Map<string, LiveChange>();
  private detach?: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private pulse?: ReturnType<typeof setInterval>;
  private closed = false;
  private sending = false;

  constructor(
    private readonly access: Access,
    private readonly output: ReadableStreamDefaultController<Uint8Array>,
  ) {}

  start() {
    const { feed, id, signal } = this.access;
    if (signal.aborted || !feed.ready) return this.finish();
    this.detach = feed.subscribe(id, (notice) => {
      if (!notice) return this.finish();
      this.changes.set(notice.scope === "activity" ? notice.activity_id : notice.scope, notice);
      this.schedule();
    });
    signal.addEventListener("abort", this.finish, { once: true });
    this.pulse = setInterval(() => this.schedule(), 8000);
    // 订阅先于 ready，页面收到后补读，覆盖初次读取与建连间的变化。
    this.output.enqueue(encoder.encode(": ready\n\n"));
  }

  private schedule() {
    if (!this.closed && !this.timer && !this.sending)
      this.timer = setTimeout(() => void this.flush(), 50);
  }

  private async flush() {
    this.timer = undefined;
    this.sending = true;
    const batch = [...this.changes.values()];
    this.changes.clear();
    try {
      await this.access.verify();
      if (this.closed) return;
      if (!this.output.desiredSize) return this.finish();
      const frames = batch.map((item) => "data: " + JSON.stringify(item) + "\n\n");
      this.output.enqueue(encoder.encode(frames.join("") || ": heartbeat\n\n"));
    } catch {
      // 暂时无法核实会话或权限时也停止交付，页面重新连线、核权并补读。
      this.finish();
    } finally {
      this.sending = false;
      if (this.changes.size) this.schedule();
    }
  }

  finish = () => {
    if (!this.closed) {
      this.detachReader();
      this.output.close();
    }
  };

  detachReader() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.pulse);
    this.detach?.();
    this.changes.clear();
    this.access.signal.removeEventListener("abort", this.finish);
  }
}

function updateResponse(access: Access) {
  let subscription: Subscription;
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      subscription = new Subscription(access, controller);
      subscription.start();
    },
    cancel() {
      subscription.detachReader();
    },
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "private, no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}

export function registerUpdates(api: Hono, { updates, signups, signedIn }: Options) {
  api.get("/events/:id/updates", async (c) => {
    const id = uuidParam(c, "id", "活动不存在").toLowerCase();
    const user = await signedIn(c);
    await requireManager(signups, user, id);
    if (!updates?.ready) throw new AppError("unavailable", "即时更新暂时不可用，请稍后重试");
    if (c.req.method === "HEAD") return c.body(null);
    const verify = async () => {
      if ((await signedIn(c)) !== user) throw new AppError("unauthorized", "请重新登录");
      await requireManager(signups, user, id);
    };
    return updateResponse({ feed: updates, id, signal: c.req.raw.signal, verify });
  });
}
