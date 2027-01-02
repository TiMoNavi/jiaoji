import {
  ERROR_WAIT_MS,
  failedResponse,
  LibreChatFailure,
  MAX_ERROR_BYTES,
} from "./librechat-failure";

export type AgentMessage = { role: "system" | "user" | "assistant"; content: string };
export type AgentDelta = { text?: string; finish?: "stop" | "length" };

function* parseDelta(payload: string, failed: boolean): Generator<AgentDelta> {
  const data = JSON.parse(payload) as {
    error?: unknown;
    choices?: { delta?: { content?: unknown }; finish_reason?: string; error?: unknown }[];
  };
  const choice = data?.choices?.[0];
  if (failed || !data || data.error || choice?.error || choice?.finish_reason === "error")
    throw new LibreChatFailure("对话", data);
  if (typeof choice?.delta?.content === "string" && choice.delta.content) {
    yield { text: choice.delta.content };
  }
  if (choice?.finish_reason === "stop" || choice?.finish_reason === "length") {
    yield { finish: choice.finish_reason };
  }
}

async function* streamData(body: NonNullable<Response["body"]>) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  const cancel = () => void reader.cancel().catch(() => undefined);
  let pending = "";
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let remaining = MAX_ERROR_BYTES;
  try {
    for (;;) {
      const chunk = await reader.read();
      const lines = (pending + (chunk.done ? "\n" : chunk.value)).split("\n");
      pending = lines.pop()!;
      for (const raw of lines) {
        const line = raw.trimEnd();
        if (deadline) {
          remaining -= Buffer.byteLength(raw) + 1;
          if (!line || remaining < 0) throw new LibreChatFailure("对话");
        } else if (line.startsWith("event:") && line.slice(6).trim() === "error") {
          deadline = setTimeout(cancel, ERROR_WAIT_MS);
        }
        if (line.startsWith("data:"))
          yield { payload: line.slice(5).trimStart(), failed: !!deadline };
      }
      if (deadline && Buffer.byteLength(pending) > remaining) throw new LibreChatFailure("对话");
      if (chunk.done) break;
    }
  } finally {
    clearTimeout(deadline);
    cancel();
  }
}

async function* readStream(response: Response): AsyncGenerator<AgentDelta> {
  if (
    !response.ok ||
    !response.body ||
    response.headers.get("content-type")?.includes("application/json")
  )
    throw await failedResponse("对话", response);
  let complete = false;
  for await (const { payload, failed } of streamData(response.body)) {
    if (payload === "[DONE]" && !failed) return;
    for (const delta of parseDelta(payload, failed)) {
      if (delta.finish) complete = true;
      yield delta;
    }
  }
  if (!complete) throw new LibreChatFailure("对话", "NetworkError");
}

export function createLibreChat(baseUrl: string, apiKey: string) {
  const endpoint = new URL("/api/agents/v1/chat/completions", baseUrl);

  return async function* stream(
    model: string,
    runId: string,
    messages: AgentMessage[],
    signal: AbortSignal,
  ): AsyncGenerator<AgentDelta> {
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        // Remote Agents 校验 conversation_id 是否已存在；无头模式由本服务保存会话。
        body: JSON.stringify({ model, parent_message_id: runId, messages, stream: true }),
        signal,
      });
      yield* readStream(response);
    } catch (error) {
      if (error instanceof LibreChatFailure) throw error;
      throw new LibreChatFailure("对话", signal.aborted ? signal.reason : error);
    }
  };
}
