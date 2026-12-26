import { SseEvent, UI_TOOLS } from "@jiaoji/schema";
import { describe, expect, it } from "vitest";
import type { Redis } from "@jiaoji/agent/replay";
import { createUiTools } from "@jiaoji/agent/ui";

/** 假的 Redis：只记下 appendEvent 写进去的事件 */
function fakeRedis() {
  const written: unknown[] = [];
  const redis = {
    eval: async (_script: string, options: { arguments: string[] }) => {
      written.push(JSON.parse(options.arguments[0]!));
      return written.length;
    },
  } as unknown as Redis;
  return { redis, written };
}

const owner = { userId: "u", conversationId: "c", turn: 1 };

describe("ui.* 工具", () => {
  it("契约里的五个工具都实现了，名字转成了 MCP 工具名", () => {
    const tools = createUiTools(fakeRedis().redis);
    expect(tools.map((tool) => tool.definition.name)).toEqual(
      UI_TOOLS.map((tool) => tool.name.replace(".", "_")),
    );
    expect(new Set(tools.map((tool) => tool.namespace))).toEqual(new Set(["ui"]));
  });

  it("ask_choice 发出一条能被事件流解析的指令", async () => {
    const { redis, written } = fakeRedis();
    const ask = createUiTools(redis).find((tool) => tool.definition.name === "ui_ask_choice")!;
    const result = await ask.run(owner, {
      question: "时间定在几点？",
      options: [{ label: "下午 2 点" }, { label: "下午 3 点", description: "更从容" }],
    });
    expect(result).toMatchObject({ delivered: true });
    expect(written).toHaveLength(1);
    // 事件流读出来时会用 SseEvent 校验：写进去的必须过得了
    const parsed = SseEvent.parse({ ...(written[0] as object), id: 1 });
    expect(parsed).toMatchObject({
      type: "ui.directive",
      data: { tool: "ui.ask_choice", args: { question: "时间定在几点？", multi: false } },
    });
  });

  it("参数不合契约就拒绝，不写事件", async () => {
    const { redis, written } = fakeRedis();
    const ask = createUiTools(redis).find((tool) => tool.definition.name === "ui_ask_choice")!;
    await expect(
      ask.run(owner, { question: "只有一个选项", options: [{ label: "唯一" }] }),
    ).rejects.toThrow();
    await expect(ask.run(owner, {})).rejects.toThrow();
    expect(written).toHaveLength(0);
  });
});
