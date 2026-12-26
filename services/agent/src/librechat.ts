export type AgentMessage = { role: "system" | "user" | "assistant"; content: string };
export type AgentDelta = { text?: string; finish?: "stop" | "length" };

function* parseDelta(payload: string): Generator<AgentDelta> {
  const data = JSON.parse(payload) as {
    error?: unknown;
    choices?: { delta?: { content?: unknown }; finish_reason?: string }[];
  };
  if (data.error) {
    const detail =
      typeof data.error === "object" && data.error !== null && "message" in data.error
        ? String(data.error.message)
        : "LibreChat stream error";
    throw new Error(detail.slice(0, 500));
  }
  const choice = data.choices?.[0];
  if (typeof choice?.delta?.content === "string" && choice.delta.content) {
    yield { text: choice.delta.content };
  }
  if (choice?.finish_reason === "stop" || choice?.finish_reason === "length") {
    yield { finish: choice.finish_reason };
  }
}

async function* readStream(body: NonNullable<Response["body"]>): AsyncGenerator<AgentDelta> {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  let complete = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      pending += chunk.value;
      let newline = pending.indexOf("\n");
      while (newline !== -1) {
        const line = pending.slice(0, newline).trimEnd();
        pending = pending.slice(newline + 1);
        newline = pending.indexOf("\n");
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trimStart();
        if (payload === "[DONE]") return;
        for (const delta of parseDelta(payload)) {
          if (delta.finish) complete = true;
          yield delta;
        }
      }
    }
    if (!complete) throw new Error("LibreChat stream interrupted");
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export function createLibreChat(baseUrl: string, apiKey: string) {
  const endpoint = new URL("/api/agents/v1/chat/completions", baseUrl);

  return async function* stream(
    model: string,
    runId: string,
    messages: AgentMessage[],
    signal: AbortSignal,
  ): AsyncGenerator<AgentDelta> {
    const response = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      // Remote Agents 校验 conversation_id 是否已存在；无头模式由本服务保存会话。
      body: JSON.stringify({ model, parent_message_id: runId, messages, stream: true }),
      signal,
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error(`LibreChat HTTP ${response.status}`);
    }
    yield* readStream(response.body);
  };
}
