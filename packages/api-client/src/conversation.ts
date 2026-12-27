import { request } from "./transport";

/** SSE 文本里切出一个个事件块 */
function* blocks(text: string): Generator<{ type: string; data: unknown }> {
  for (const block of text.split("\n\n")) {
    let type = "";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) type = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
    }
    if (!type || !data.length) continue;
    try {
      yield { type, data: JSON.parse(data.join("\n")) };
    } catch {
      // 不完整的块跳过，下一次读到完整的
    }
  }
}

export function sendTurn(
  conversationId: string,
  message: string,
  module: "people" | "event" | "profile" | "activity",
  signal?: AbortSignal,
  eventId?: string,
) {
  return request(`/api/conversations/${conversationId}/turns`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: message, module, event_id: eventId }),
    ...(signal ? { signal } : {}),
  });
}

export function replayConversation(id: string, signal: AbortSignal) {
  return request(`/api/conversations/${encodeURIComponent(id)}/stream`, {
    cache: "no-store",
    signal,
  });
}

export async function readEvents(
  body: NonNullable<Response["body"]>,
  handle: (type: string, data: Record<string, unknown>) => void,
) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    pending += chunk.value;
    const cut = pending.lastIndexOf("\n\n");
    if (cut === -1) continue;
    const ready = pending.slice(0, cut + 2);
    pending = pending.slice(cut + 2);
    for (const { type, data } of blocks(ready)) handle(type, data as Record<string, unknown>);
  }
}

export function discardThread(id: string) {
  void request(`/api/conversations/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(
    () => {},
  );
}
