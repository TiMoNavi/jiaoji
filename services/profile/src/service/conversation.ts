import { requireProfileBlock, checkTextEdit } from "./editor-policy";
import type { ProfileRuntime } from "./runtime";
import { validateItem } from "./facts";
import { OpError } from "./types";

/** 本人在这场对话里发过的话（已去掉联系方式）和最近一次发话时间，核对 quote 和确认用 */
export function conversationReader(runtime: ProfileRuntime, conversationId: string) {
  const { options } = runtime;

  const chats = options.conversations;
  return {
    userTexts: () => chats.userTexts(conversationId),
    latestUserAt: () => chats.latestUserAt(conversationId),
    eventId: () => chats.eventId(conversationId),
  };
}

/** 发卡之前先确认每个选项的 writes 写得进页面，免得本人点了才发现写不进去 */
export function validateWrites(
  questions: Array<{
    options: Array<{
      label: string;
      writes?: { block: string; value: Record<string, unknown>; text: string };
    }>;
  }>,
) {
  for (const question of questions) {
    for (const option of question.options) {
      if (!option.writes) continue;
      try {
        requireProfileBlock(option.writes.block);
        checkTextEdit(option.writes.value);
        validateItem(option.writes.block, option.writes.value, option.writes.text);
      } catch (error) {
        if (error instanceof OpError)
          throw new Error(`选项「${option.label}」的 writes 写不进页面：${error.message}`);
        throw error;
      }
    }
  }
}
