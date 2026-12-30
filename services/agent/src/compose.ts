import { createAssistantService } from "@jiaoji/assistant";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  EVENT_CHAT_INTERNAL,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  TOOL_INTERNAL,
  contractToolName,
  eventGetDraft,
  eventPropose,
  profileGetContext,
  profileGetDraft,
  profilePropose,
  uiAsk,
  uiConfirmFacts,
  uiOpenContactSettings,
  uiSetStage,
  uiShowPreview,
} from "@jiaoji/schema";
import { AppError, remoteTools, type AgentTool } from "@jiaoji/server";
import { internalClient } from "@jiaoji/service-kit";
import type { EventChatApi } from "./event-chat";
import { toolConversation, type CheckedContext, type ToolAccess } from "./tool-conversation";

export interface DialogueOptions {
  db: Db;
  eventUrl: string;
  matchUrl?: string;
  profileUrl?: string;
  toolUrls: string[];
  token: string;
  fetch?: typeof fetch;
}

function readAccess(name: string | undefined): ToolAccess | undefined {
  if (name === eventGetDraft.name || name === eventPropose.name) {
    return { module: "event", evidence: name === eventPropose.name ? "history" : "none" };
  }
  if (name === profilePropose.name) return { module: "profile", evidence: "history" };
  if (name === uiAsk.name || name === uiConfirmFacts.name)
    return { module: "profile", evidence: "count" };
  const withoutHistory = [
    profileGetContext,
    profileGetDraft,
    uiOpenContactSettings,
    uiSetStage,
    uiShowPreview,
  ];
  if (withoutHistory.some((item) => item.name === name))
    return { module: "profile", evidence: "none" };
}

function bind(
  tool: AgentTool,
  access: ToolAccess,
  options: DialogueOptions,
  events: EventChatApi,
): AgentTool {
  return {
    ...tool,
    async run(owner, input, ctx?: CheckedContext) {
      if (!ctx?.turn) throw new AppError("forbidden", "请从本人对话打开");
      const conversation = await toolConversation(options.db, events, {
        owner,
        turn: ctx.turn,
        access,
      });
      const { userId, conversationId, turn } = owner;
      return tool.run({ userId, conversationId, turn, conversation }, input, ctx);
    },
  };
}

// 只在核对真实目的地址和工具契约后才准备对话内容。不能用提供方自报的审计名判断权限。
function source(options: DialogueOptions, events: EventChatApi, url: string) {
  const send = options.fetch ?? fetch;
  const api = internalClient("tools", TOOL_INTERNAL, {
    url,
    token: options.token,
    fetch: (input, init) => send(input, { ...init, redirect: "error" }),
  });
  const load = remoteTools([api]);
  const origin = new URL(url).origin;
  return async () => {
    const tools = await load();
    return tools.flatMap((tool) => {
      if (tool.namespace === "activity" && origin !== new URL(options.eventUrl).origin) return [];
      const access = readAccess(contractToolName(tool.namespace, tool.definition.name));
      if (!access) return [tool];
      const trusted = access.module === "profile" ? options.profileUrl : options.eventUrl;
      if (!trusted || origin !== new URL(trusted).origin) return [];
      return [bind(tool, access, options, events)];
    });
  };
}

/** 正式网关和联调用同一份授权实现与工具清单。活动、画像和匹配仍只经各自的内部接口。 */
export function createDialogueServices(options: DialogueOptions) {
  const { db, eventUrl, profileUrl, matchUrl, token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const profiles = profileUrl
    ? internalClient("profile", PROFILE_INTERNAL, at(profileUrl))
    : undefined;
  const matches = matchUrl ? internalClient("match", MATCH_INTERNAL, at(matchUrl)) : undefined;
  const events = internalClient("event", EVENT_CHAT_INTERNAL, at(eventUrl));
  const sources = options.toolUrls.map((url) => source(options, events, url));
  const tools = async () => (await Promise.all(sources.map((load) => load()))).flat();
  const signups = internalClient("signup", SIGNUP_INTERNAL, at(eventUrl));
  const activities = internalClient("activity", ACTIVITY_INTERNAL, at(eventUrl));
  const assistant = createAssistantService(db, {
    signups,
    activities,
    profiles: profiles ?? {
      async publishedUserIds() {
        throw new AppError("unavailable", "暂时无法核对画像发布状态，请稍后重试");
      },
    },
    tools,
  });
  return { tools, assistant, profiles, matches, events, signups, activities };
}
