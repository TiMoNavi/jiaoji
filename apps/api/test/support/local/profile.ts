/**
 * 单进程部署时的画像模块装配：没传的依赖用同一个库里的实现。
 * 独立部署的画像服务（services/profile）没有这些默认值。
 */
import { createConversations } from "@jiaoji/agent/public";
import { createAgentStore } from "@jiaoji/agent/store";
import { AppError, redactContacts, type AgentTool } from "@jiaoji/server";
import { createConnectionReader } from "@jiaoji/contact/public";
import type { Db } from "@jiaoji/db";
import { localSignups } from "./events";
import { createMaterialApi } from "@jiaoji/material/public";
import { createProfileModule as createModule } from "@jiaoji/profile";
import {
  createProfileApi as createApi,
  createPublishedPageReader as createPageReader,
} from "@jiaoji/profile/public";
import { createProfileService as createService } from "@jiaoji/profile/service";
import { createProfileTools as createTools } from "@jiaoji/profile/tools";
import { createIdentityApi, localDirectory } from "./identity";

type ServiceOptions = Parameters<typeof createService>[1];
type Local = "identity" | "materials";
export type LocalServiceOptions = Omit<ServiceOptions, Local> &
  Partial<Pick<ServiceOptions, Local>>;

const filled = (db: Db, options: LocalServiceOptions): ServiceOptions => ({
  ...options,
  identity: options.identity ?? localDirectory(db),
  materials: options.materials ?? createMaterialApi(db),
});

export function createProfileService(db: Db, options: LocalServiceOptions = {}) {
  return createService(db, filled(db, options));
}

// 旧样例可在还没有第一条发言时打开问题卡。始终从本机测试库读取，不能沿用调用者传来的原话。
function localTools(db: Db, tools: AgentTool[]): AgentTool[] {
  const store = createAgentStore(db);
  const chats = createConversations(db);
  return tools.map((tool) => ({
    ...tool,
    async run(owner, input, ctx) {
      const link = await store.profileScope(owner.conversationId, owner.userId);
      if (!link) throw new AppError("forbidden", "这不是做画像的对话");
      const propose = tool.auditName === "profile.propose";
      const review =
        propose || tool.auditName === "ui.ask" || tool.auditName === "ui.confirm_facts";
      const texts = review ? await chats.userTexts(owner.conversationId) : [];
      const latest = propose ? await chats.latestUserAt(owner.conversationId) : null;
      const conversation = {
        module: "profile" as const,
        ...link,
        userTextCount: texts.length,
        userTexts: propose ? texts.map((line) => redactContacts(line).text) : [],
        latestUserAt: latest?.toISOString() ?? null,
      };
      return tool.run({ ...owner, conversation }, input, ctx);
    },
  }));
}

export function createProfileTools(db: Db, service: Parameters<typeof createTools>[0]) {
  return localTools(db, createTools(service));
}

type ModuleOptions = Parameters<typeof createModule>[3];
type Remote = Local | "contacts" | "signups";

export function createProfileModule(
  db: Db,
  authenticate: Parameters<typeof createModule>[1],
  origin: string,
  options: Omit<ModuleOptions, Remote> & Partial<Pick<ModuleOptions, Remote>> = {},
) {
  const connections = createConnectionReader(db);
  const module = createModule(db, authenticate, origin, {
    ...options,
    ...filled(db, options),
    contacts: options.contacts ?? {
      connected: async ({ a, b }) => ({ connected: await connections.connected(a, b) }),
    },
    signups: options.signups ?? localSignups(db, options.clock),
  });
  return { ...module, tools: localTools(db, module.tools) };
}

export function createPublishedPageReader(db: Db) {
  return createPageReader(db, filled(db, {}));
}

export function createProfileApi(db: Db, options: Partial<Parameters<typeof createApi>[1]> = {}) {
  return createApi(db, {
    page: createPublishedPageReader(db),
    identity: createIdentityApi(db),
    signups: localSignups(db, options.clock),
    ...options,
  });
}
