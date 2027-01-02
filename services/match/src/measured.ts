import type { DiscoveryOptions } from "./discovery";
import type { Frame } from "./discovery/access";
import type { ChatFn } from "./models";

/** 每轮发给模型前重查来源，记录调用本身和用量，不保存问题或回答。 */
export function measured(
  { journal }: DiscoveryOptions,
  frame: Frame,
  ask: ChatFn,
  confirm: () => Promise<void>,
): ChatFn {
  return async (request) => {
    await confirm();
    // 复核权限期间可能已经到时，未发出的模型请求不记用量。
    request.supplementSignal?.throwIfAborted();
    request.presentationSignal?.throwIfAborted();
    let usage: Awaited<ReturnType<ChatFn>>["usage"];
    try {
      const reply = await ask(request);
      usage = reply.usage;
      return reply;
    } finally {
      await journal.recordUsage({ eventId: frame.event.id, userId: frame.actor, ...usage });
    }
  };
}
