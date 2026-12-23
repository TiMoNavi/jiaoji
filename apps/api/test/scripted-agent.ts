/**
 * 内存数据库模式下的“演员版 AI”：没有 LibreChat 和模型，也能把画像对话的实时流和卡片走一遍。
 * 每一轮按轮次放一组固定的事件（工具调用、文字、选项卡、确认卡、预览卡、上传卡、联系方式卡），
 * 选项卡和确认卡都是调用真的 profile 工具生成的，所以点选、确认、发布走的是真实的服务端逻辑。
 * 只用来测界面，不是 AI 写的内容。
 */
import { randomUUID } from "node:crypto";
import { conversations, messages } from "@jiaoji/agent/db";
import type { Db } from "@jiaoji/db";
import { encodeSse } from "@jiaoji/schema";
import { eq } from "drizzle-orm";
import type { ApiModule } from "@jiaoji/server";
import { type AgentTool } from "@jiaoji/server";

type Emit = (type: string, data: Record<string, unknown>) => Promise<void>;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createScriptedAgent(
  db: Db,
  authenticate: (request: Request) => Promise<string | null>,
  tools: AgentTool[],
): ApiModule {
  const tool = (name: string) => tools.find((entry) => entry.definition.name === name)!;
  return (api) => {
    api.post("/conversations/:id/turns", async (c) => {
      const userId = await authenticate(c.req.raw);
      if (!userId) return c.json({ error: { code: "unauthorized", message: "请先登录" } }, 401);
      const id = c.req.param("id");
      const { text } = (await c.req.json()) as { text: string };
      const [existing] = await db.select().from(conversations).where(eq(conversations.id, id));
      if (!existing) await db.insert(conversations).values({ id, userId, module: "profile" });
      const rows = await db.select().from(messages).where(eq(messages.conversationId, id));
      const round = rows.filter((row) => row.role === "user").length + 1;
      await db
        .insert(messages)
        .values({ conversationId: id, seq: rows.length + 1, role: "user", content: text });

      let seq = 0;
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const encoder = new TextEncoder();
          const emit: Emit = async (type, data) => {
            controller.enqueue(encoder.encode(encodeSse({ id: ++seq, type, data } as never)));
            await sleep(350);
          };
          const messageId = randomUUID();
          const say = async (line: string) => {
            for (let i = 0; i < line.length; i += 6)
              await emit("message.delta", { message_id: messageId, delta: line.slice(i, i + 6) });
          };
          const run = async (name: string, label: string, input: unknown) => {
            if (!tools.some((entry) => entry.definition.name === name)) return undefined; // 内存模式没有材料工具
            const call_id = randomUUID();
            await emit("tool.started", { call_id, tool: name.replace("_", "."), summary: label });
            const ctx = {
              emitUi: async (directive: { tool: string; args: unknown }) => (
                await emit("ui.directive", directive as never),
                randomUUID()
              ),
            };
            let out: unknown;
            try {
              out = await tool(name).run(
                { userId, conversationId: id, turn: round },
                input,
                ctx as never,
              );
            } catch (error) {
              await emit("tool.finished", {
                call_id,
                tool: name.replace("_", "."),
                ok: false,
                summary: String(error).slice(0, 100),
              });
              return undefined;
            }
            await emit("tool.finished", {
              call_id,
              tool: name.replace("_", "."),
              ok: (out as { ok?: boolean } | undefined)?.ok !== false,
              summary: label,
            });
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            return out as Record<string, any>;
          };
          try {
            await emit("message.started", { message_id: messageId, role: "assistant" });
            if (round === 1) {
              await run("profile_get_context", "读活动和你的资料", {});
              await say("嗨，先聊一个轻松的：你现在最想让别人记住你的是哪一面？");
              await run("profile_propose", "写进画像", {
                ops: [
                  {
                    op: "add",
                    block: "cover",
                    value: { headline: "做像素风解谜游戏的独立关卡策划" },
                    text: "做像素风解谜游戏的独立关卡策划",
                    origin: "inferred",
                  },
                ],
              });
              await run("ui_ask", "给你几个选项", {
                questions: [
                  {
                    question: "更像哪一句？",
                    multi: false,
                    options: [
                      {
                        label: "关卡策划",
                        description: "把节奏和难度调到刚刚好",
                        writes: {
                          block: "about",
                          value: {
                            kind: "bio",
                            text: "我是做关卡策划的，擅长把节奏和难度调到刚刚好。",
                          },
                          text: "我是做关卡策划的",
                        },
                      },
                      { label: "独立开发者", description: "一个人把游戏做完" },
                      { label: "解谜爱好者" },
                    ],
                  },
                ],
              });
            } else if (round === 2) {
              await say("好，我记下了。再确认两件事，顺便问你想怎么合作。");
              const added = await run("profile_propose", "写进画像", {
                ops: [
                  {
                    op: "add",
                    block: "offers",
                    value: { title: "关卡节奏梳理" },
                    text: "关卡节奏梳理",
                    origin: "inferred",
                  },
                  {
                    op: "add",
                    block: "offers",
                    value: { title: "新手引导设计" },
                    text: "新手引导设计",
                    origin: "inferred",
                  },
                ],
              });
              const ids = (added?.applied ?? [])
                .map((entry: { fact_id?: string; id?: string }) => entry.fact_id ?? entry.id)
                .filter(Boolean);
              if (ids.length)
                await run("ui_confirm_facts", "请你确认", { facts: ids, prompt: "我这样记对吗？" });
              await run("ui_ask", "给你几个选项", {
                questions: [
                  {
                    question: "平时怎么找灵感？",
                    multi: true,
                    options: [
                      { label: "爬山" },
                      { label: "玩别人的游戏" },
                      { label: "纸上画草图" },
                    ],
                  },
                  {
                    question: "想找什么样的人？",
                    multi: false,
                    options: [{ label: "像素美术" }, { label: "音乐音效" }],
                  },
                ],
              });
            } else if (round === 3) {
              await run("material_list", "看你给了哪些资料", {});
              await say("你有简历或作品链接的话，可以直接发给我，我会照着补进画像。");
              await emit("ui.directive", {
                tool: "ui.request_upload",
                args: { kinds: ["file", "link", "photo"], hint: "简历、作品链接或项目截图都行" },
              });
            } else if (round === 4) {
              await say("够写出一页了。先看看现在的样子。");
              await emit("ui.directive", {
                tool: "ui.show_preview",
                args: { variant: "page", caption: "整页初稿", items: [] },
              });
              await emit("ui.directive", {
                tool: "ui.open_contact_settings",
                args: { reason: "想让别人联系到你，要自己在联系方式里填" },
              });
            } else {
              await say("收到。想改哪里直接说，没问题就点右边的发布。");
            }
            await emit("message.done", { message_id: messageId, finish_reason: "stop" });
          } catch (error) {
            await emit("run.error", { code: "scripted", message: String(error), retryable: true });
          } finally {
            controller.close();
          }
        },
      });
      return new Response(stream, {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
      });
    });
  };
}
