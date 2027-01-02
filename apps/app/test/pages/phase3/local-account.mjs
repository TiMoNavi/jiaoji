import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { origin } from "./backend.mjs";
import { fillRegistrationContact } from "../registration.mjs";

const button = (target, name) => target.getByRole("button", { name, exact: true });

export async function register(page, nickname) {
  assert.equal(origin, "http://127.0.0.1:14772");
  await page.goto(origin + "/api/auth/login?return_to=/events");
  await page.waitForURL(origin + "/api/dev/login");
  await page.getByPlaceholder("例如：主办方小李").fill("手填-" + randomUUID().slice(0, 10));
  await button(page, "登录").click();
  await page.getByPlaceholder("名字或昵称").fill(nickname);
  await button(page, "下一步").click();
  await fillRegistrationContact(page);
  const agreements = page.locator('input[type="checkbox"]');
  await agreements.nth(1).waitFor({ state: "attached" });
  assert.equal(await agreements.count(), 2);
  for (const consent of await agreements.all()) await consent.check();
  await button(page, "完成注册").click();
  await page.waitForURL(origin + "/events");
}
