import assert from "node:assert/strict";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const wizard = (page) => page.locator(".ce-flow");
export const option = (form, name) => form.getByRole("button", { name: new RegExp("^" + name) });
export const field = (form, name) => form.getByLabel(name, { exact: true });

export async function step(page, index) {
  const form = wizard(page);
  const progress = form.getByRole("progressbar", { name: "办活动的步骤" });
  await progress.and(form.locator('[aria-valuenow="' + index + '"]')).waitFor();
  assert.equal(await progress.getAttribute("aria-valuemax"), "3");
  assert.equal(await button(form, "保存草稿").count(), 0);
  return form;
}

export async function choose(form, name, admission) {
  const type = option(form.locator(".ce-types"), name);
  await type.click();
  assert.equal(await type.getAttribute("aria-pressed"), "true");
  const group = form.getByRole("group", { name: "谁能来" });
  assert.deepEqual(await group.locator("b").allTextContents(), [
    "谁都能来",
    "我来审核",
    "只限名单",
  ]);
  assert.equal(await group.locator('[aria-pressed="true"] b').innerText(), admission);
}

export async function schedule(form, day, start, end) {
  await button(form, "选日期").click();
  await field(form, "开始日期").fill(day);
  await field(form, "结束日期").fill(day);
  await field(form, "开始时间").fill(start);
  await field(form, "结束时间").fill(end);
}

export async function preview(page, title, action) {
  await button(wizard(page), "看看效果").click();
  const form = await step(page, 3);
  assert.equal(await form.locator(".ce-cover h3").innerText(), title);
  assert.equal(await form.locator(".ce-join b").innerText(), action);
}

export async function invitationReady(page, path, event, action) {
  const form = wizard(page);
  await form.getByRole("heading", { name: "发布好了" }).waitFor();
  const url = new URL(page.url());
  assert.equal(url.pathname, path);
  const message = await form.locator(".ce-message p").innerText();
  assert(message.includes(event.info.title) && message.includes(event.info.location));
  assert(message.includes("点这里" + action + "：" + url.origin + "/e/" + event.code));
  for (const name of ["二维码海报", "保存海报", "复制链接", "复制这段话"]) {
    await button(form, name).waitFor();
  }
  const manage = form.getByRole("link", { name: "进后台" });
  assert.equal(await manage.getAttribute("href"), "/organizer/" + event.id);
  return manage;
}
