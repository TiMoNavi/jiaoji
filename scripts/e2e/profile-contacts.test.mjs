import assert from "node:assert/strict";
import test from "node:test";
import { offline } from "./discovery-offline.mjs";
import { runProfileContacts } from "./profile-contacts.mjs";

test("仅增加一条种类说明，个人主页和活动画像均可管理、交换和收回新增二维码", async (t) => {
  // 仅在本测试文件的独立进程里、服务加载前增加说明。库表和路由使用原本的实现。
  const extra = { kind: "team_chat", name: "群二维码", format: "qr" };
  async function declareMethod() {
    const { CONTACT_METHODS } = await import("../../packages/schema/src/contact-methods.ts");
    const index = CONTACT_METHODS.push(extra) - 1;
    t.after(() => CONTACT_METHODS.splice(index, 1));
  }
  await offline(async (room) => {
    const kinds = await runProfileContacts(room);
    assert.ok(kinds.includes(extra.kind), "状态接口没有提供新增的二维码种类");
  }, declareMethod);
});
