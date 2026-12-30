import { openOrganizerUpdates } from "@jiaoji/api-client";
import { LiveChange } from "@jiaoji/schema";

type Batch = readonly LiveChange[] | null;
type Listener = { refresh: (changes: Batch) => void; status: (mode: Connection) => void };
export type Connection = "connecting" | "live" | "degraded";
export const initialVersion = {
  event: 0,
  enrollment: 0,
  activity: 0,
  assistant: 0,
  notification: 0,
};

export function changesAfter(version: typeof initialVersion, batch: Batch) {
  const changed = new Set(batch?.map((change) => change.scope));
  const next = { ...version };
  for (const scope of Object.keys(next) as (keyof typeof next)[]) {
    if (!batch || changed.has(scope)) next[scope]++;
  }
  return next;
}

// 一帧可能跨网络分片。只有经过公共契约校验的失效范围才能触发重读。
export function frames(receive: (message: LiveChange | "ready" | "heartbeat") => void) {
  let text = "";
  return (chunk: string) => {
    text = (text + chunk).replaceAll("\r\n", "\n");
    const parts = text.split("\n\n");
    text = parts.pop()!;
    if (text.length > 4096) throw new Error("更新消息不完整");
    for (const part of parts) {
      if (part === ": ready") receive("ready");
      else if (part === ": heartbeat") receive("heartbeat");
      else if (part.startsWith("data: ")) receive(LiveChange.parse(JSON.parse(part.slice(6))));
      else throw new Error("无法识别更新消息");
    }
  };
}

async function listen(response: Response, signal: AbortSignal, receive: ReturnType<typeof frames>) {
  const type = response.headers.get("content-type")?.split(";")[0];
  if (!response.ok || type !== "text/event-stream" || !response.body) {
    await response.body?.cancel();
    throw new Error("即时更新暂时不可用");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (signal.aborted || done) break;
      receive(decoder.decode(value, { stream: true }));
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

class OrganizerStream {
  private active?: AbortController;
  private retry?: ReturnType<typeof setTimeout>;
  private poll?: ReturnType<typeof setInterval>;
  private idle?: ReturnType<typeof setTimeout>;
  private flush?: ReturnType<typeof setTimeout>;
  private batch = new Map<string, LiveChange>();
  private delay = 1000;

  constructor(
    private readonly id: string,
    private readonly listener: Listener,
  ) {}

  private renew(request: AbortController, wait: number) {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => request.abort(), wait);
  }

  private received(request: AbortController, notice: LiveChange | "ready" | "heartbeat") {
    if (this.active !== request || request.signal.aborted) return;
    this.renew(request, 18000);
    if (notice === "heartbeat") return;
    if (notice === "ready") {
      clearInterval(this.poll);
      this.poll = undefined;
      this.delay = 1000;
      this.listener.status("live");
      this.listener.refresh(null);
      return;
    }
    this.batch.set(notice.scope === "activity" ? notice.activity_id : notice.scope, notice);
    if (this.flush === undefined)
      this.flush = setTimeout(() => {
        this.flush = undefined;
        this.listener.refresh([...this.batch.values()]);
        this.batch.clear();
      }, 80);
  }

  private interrupted() {
    if (this.poll === undefined) {
      this.listener.status("degraded");
      this.listener.refresh(null);
      this.poll = setInterval(() => this.listener.refresh(null), 5000);
    }
    this.retry = setTimeout(this.connect, this.delay);
    this.delay = Math.min(15000, this.delay * 2);
  }

  connect = async () => {
    this.active?.abort();
    clearTimeout(this.retry);
    const request = new AbortController();
    this.active = request;
    this.renew(request, 8000);
    try {
      const response = await openOrganizerUpdates(this.id, request.signal);
      await listen(
        response,
        request.signal,
        frames((notice) => this.received(request, notice)),
      );
    } catch {
      // 无法连接、消息无效和心跳超时走同一补读路径。重新连接也须按当前会话核权。
    } finally {
      request.abort();
      if (this.active === request) {
        this.active = undefined;
        clearTimeout(this.idle);
        this.interrupted();
      }
    }
  };

  stop = () => {
    this.active?.abort();
    this.active = undefined;
    clearTimeout(this.retry);
    clearTimeout(this.flush);
    clearTimeout(this.idle);
    clearInterval(this.poll);
    this.poll = undefined;
    this.flush = undefined;
    this.batch.clear();
  };
}

export function watchOrganizer(eventId: string, listener: Listener) {
  const channel = new OrganizerStream(eventId, listener);
  const resume = () => {
    if (document.hidden) channel.stop();
    else void channel.connect();
  };
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  resume();
  return () => {
    channel.stop();
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
  };
}
