import { createAssistantService } from "@jiaoji/assistant";
import type { Db } from "@jiaoji/db";
import {
  ACTIVITY_INTERNAL,
  MATCH_INTERNAL,
  PROFILE_INTERNAL,
  SIGNUP_INTERNAL,
  TOOL_INTERNAL,
} from "@jiaoji/schema";
import { AppError, remoteTools } from "@jiaoji/server";
import { internalClient } from "@jiaoji/service-kit";

export interface DialogueOptions {
  db: Db;
  eventUrl: string;
  matchUrl?: string;
  profileUrl?: string;
  toolUrls: string[];
  token: string;
  fetch?: typeof fetch;
}

/** 正式网关和联调用同一份授权实现与工具清单。活动、画像和匹配仍只经各自的内部接口。 */
export function createDialogueServices(options: DialogueOptions) {
  const { db, eventUrl, profileUrl, matchUrl, toolUrls, token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const profiles = profileUrl
    ? internalClient("profile", PROFILE_INTERNAL, at(profileUrl))
    : undefined;
  const matches = matchUrl ? internalClient("match", MATCH_INTERNAL, at(matchUrl)) : undefined;
  const tools = remoteTools(toolUrls.map((url) => internalClient("tools", TOOL_INTERNAL, at(url))));
  const assistant = createAssistantService(db, {
    signups: internalClient("signup", SIGNUP_INTERNAL, at(eventUrl)),
    activities: internalClient("activity", ACTIVITY_INTERNAL, at(eventUrl)),
    profiles: profiles ?? {
      async publishedUserIds() {
        throw new AppError("unavailable", "暂时无法核对画像发布状态，请稍后重试");
      },
    },
    tools,
  });
  return { tools, assistant, profiles, matches };
}
