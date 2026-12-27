import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const email = "river@example.test";
const input = (page) => page.getByPlaceholder("填写邮箱");

export async function fillRegistrationContact(page, pause) {
  const next = button(page, "下一步");
  const choices = page.getByRole("group", { name: "联系方式类型" });
  await choices.waitFor();
  assert(await next.isDisabled());
  assert.equal(await choices.getByRole("button").count(), 3);
  await button(choices, "邮箱").click();
  const field = input(page);
  // 录屏时在输入前遮住虚构地址。只操作这一个输入框，不改变产品字段类型或校验。
  await field.evaluate((element) => {
    element.style.setProperty("-webkit-text-security", "disc", "important");
  });
  assert(
    await field.evaluate(
      (element) => getComputedStyle(element).getPropertyValue("-webkit-text-security") === "disc",
    ),
  );
  if (pause) await pause(page, 1100);
  await field.fill(email);
  if (pause) await pause(page, 900);
  await next.click();
}

export async function checkRegistrationBack(page) {
  await button(page, "上一步").click();
  await input(page).waitFor();
  assert((await input(page).inputValue()) === email);
  await button(page, "上一步").click();
  assert.equal(await page.getByPlaceholder("名字或昵称").inputValue(), "林禾");
  for (let step = 1; step <= 2; step++) {
    await page.locator(`[role="progressbar"][aria-valuenow="${step}"]`).waitFor();
    await button(page, "下一步").click();
  }
}

export function confirmContact(input, owner) {
  const { expected_user_id, ...contact } = input;
  assert(expected_user_id === owner);
  assert(contact.kind === "email" && contact.value === email && contact.label === "");
  assert(contact.audience === "connected");
  assert.equal(Object.keys(contact).length, 4);
  return { status: 201, json: { ...contact, id: "a3a05ca2-4f29-41ad-941d-c6c135b7cd34" } };
}

export async function contactFixture({ page, data }, origin, uncertain = false) {
  const previous = [];
  const calls = [];
  await page.route(origin + "/api/me/contacts", async (route) => {
    const request = route.request();
    calls.push(request.method());
    if (request.method() === "GET") return route.fulfill({ json: { items: previous } });
    assert.equal(request.method(), "POST");
    const saved = confirmContact(request.postDataJSON(), data["/account/me"].id);
    previous.push(saved.json);
    // 模拟保存成功但没有收到完整回执。重试必须先查本人记录，不应创建第二个账号或渠道。
    if (uncertain) return route.fulfill({ status: 201, json: {} });
    return route.fulfill(saved);
  });
  return calls;
}

export async function checkContactRetry(page) {
  await page.getByRole("alert").filter({ hasText: "还没确认联系方式是否保存" }).waitFor();
  assert.equal(await page.getByRole("checkbox").count(), 0);
  assert.equal(await button(page, "上一步").count(), 0);
  assert((await input(page).inputValue()) === email);
  await button(page, "重新保存").click();
}
