import { randomUUID } from "node:crypto";
import { describe, it, expect, vi } from "vitest";
import { finishRegistration, registrationInviteHeader } from "../src/registration-invite";

const id = randomUUID();
const headers = { [registrationInviteHeader]: id + ".TEST88", location: "/start" };
const join = async () => ({ state: "active" });

describe("注册后的入口接续", () => {
  it("表单注册只接续一次，再跳回原页", async () => {
    const call = vi.fn(join);
    const result = await finishRegistration(new Response(null, { headers, status: 303 }), call);
    expect(call).toHaveBeenCalledExactlyOnceWith(id, "TEST88");
    expect(result.status).toBe(303);
    expect(result.headers.get("Location")).toBe("/start");
    expect(result.headers.has(registrationInviteHeader)).toBe(false);
  });
  it("不接续失败、身份不匹配或标记不完整的注册", async () => {
    const call = vi.fn(join);
    for (const source of [
      Response.json({ id }, { status: 422, headers }),
      Response.json({ id: randomUUID() }, { status: 201, headers }),
      Response.json({ id }, { status: 201, headers: { [registrationInviteHeader]: id + ".?" } }),
      Response.json({ id }, { status: 201 }),
    ]) {
      const response = await finishRegistration(source, call);
      expect(response.headers.has(registrationInviteHeader)).toBe(false);
      expect(await response.json()).not.toHaveProperty("invite");
    }
    expect(call).not.toHaveBeenCalled();
  });
  it("活动临时不可用时仍完成注册，不把内部错误交给浏览器", async () => {
    const result = await finishRegistration(
      Response.json({ id }, { headers, status: 201 }),
      async () => {
        throw new Error("internal service details");
      },
    );
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({
      id,
      invite: { error: { code: "internal", message: "加入活动失败，请稍后在活动页重试" } },
    });
  });
});
