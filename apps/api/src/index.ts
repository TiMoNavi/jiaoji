import { createDb, users } from "@jiaoji/db";
import { serve } from "@hono/node-server";
import { AgeBand, MATERIAL_TOOLS, toJsonSchema, toMcpToolName } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import { createApp } from "./app";
import { createAgentRuntime } from "./agent";
import { createIdentityModuleFromEnv } from "./auth";
import { createDrafterFromEnv, createEventModule } from "./events";
import { createMaterialModule, createMaterialRuntime, createMaterialTools } from "./materials";
import type { AgentTool } from "./mcp/gateway";

const port = Number(process.env.API_PORT ?? 4000);
const db = process.env.DATABASE_URL ? createDb().db : undefined;
const identity = createIdentityModuleFromEnv();
const materials = db && process.env.MATERIAL_PARSER_URL ? createMaterialRuntime(db) : undefined;
const materialHandlers = materials ? createMaterialTools(materials.service) : undefined;

async function materialOwner(userId: string) {
  const [row] = db
    ? await db.select({ ageBand: users.ageBand }).from(users).where(eq(users.id, userId))
    : [];
  const ageBand = AgeBand.safeParse(row?.ageBand);
  return { userId, ageBand: ageBand.success ? ageBand.data : undefined };
}

const tools: AgentTool[] = [];
if (materialHandlers) {
  for (const contract of MATERIAL_TOOLS) {
    const handler = materialHandlers[contract.name as keyof typeof materialHandlers];
    if (!handler) continue;
    tools.push({
      namespace: contract.namespace,
      auditName: contract.name,
      definition: {
        name: toMcpToolName(contract.name),
        description: contract.description,
        inputSchema: { ...toJsonSchema(contract.input, "input"), type: "object" },
      },
      run: async ({ userId }, input) => handler(await materialOwner(userId), input),
    });
  }
}
const events =
  db && identity && process.env.AUTH_PUBLIC_ORIGIN
    ? createEventModule(db, identity.authenticate, new URL(process.env.AUTH_PUBLIC_ORIGIN).origin, {
        drafter: createDrafterFromEnv(),
      })
    : undefined;
if (events) tools.push(...events.tools);
const agent = db
  ? await createAgentRuntime(db, identity?.authenticate, process.env, tools)
  : undefined;
const { app } = createApp([
  ...(identity ? [identity.register] : []),
  ...(events ? [events.register] : []),
  ...(agent ? [agent.register] : []),
  ...(materials && identity
    ? [
        createMaterialModule(materials.service, async (request) => {
          const userId = await identity.authenticate(request);
          return userId ? materialOwner(userId) : null;
        }),
      ]
    : []),
]);
if (agent) app.route("/mcp", agent.gateway);
serve({ fetch: app.fetch, port, hostname: process.env.API_HOST ?? "127.0.0.1" }, (info) => {
  console.info(`api 已启动：http://localhost:${info.port}`);
});
