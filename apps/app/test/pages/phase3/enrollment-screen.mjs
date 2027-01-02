import assert from "node:assert/strict";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });

function measure(action) {
  const host = action.closest("dialog[open]") ?? action.closest(".en-answer");
  const page = host.querySelector(".en-walk-page");
  const bounds = host.getBoundingClientRect();
  const box = action.getBoundingClientRect();
  const center = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  const result = {
    frame: [bounds.x, bounds.y, bounds.width, bounds.height].map(Math.round),
    fits: host.scrollWidth <= host.clientWidth + 1 && host.scrollHeight <= host.clientHeight + 1,
    bottom: window.innerHeight - box.bottom,
    reachable:
      box.height >= 44 && box.left >= 0 && box.right <= innerWidth && action.contains(center),
  };
  if (page) {
    const before = page.scrollTop;
    page.scrollTop = page.scrollHeight;
    result.fits &&= page.scrollWidth <= page.clientWidth + 1 && page.clientHeight > 0;
    result.fits &&= page.getBoundingClientRect().bottom <= box.top + 1;
    result.fits &&= Math.abs(box.bottom - action.getBoundingClientRect().bottom) <= 1;
    page.scrollTop = before;
  }
  return result;
}

// 未改动时只出现“关闭”。补正旧答卷时不能把原答卷当草稿保存。
export function enrollmentSteps(page, capture) {
  return async (name, action, exit = "关闭") => {
    const host = page.locator(
      "dialog.en-dialog[open], .en-answer:has(> .en-walk):not(.en-dialog *)",
    );
    const primary = button(host, action);
    await primary.waitFor();
    const saves = host.getByRole("button", { name: /^(存草稿|保存草稿|保存并退出)$/ });
    assert.equal(await saves.count(), exit === "保存并退出" ? 1 : 0, "保存入口数量不符");
    if (exit) {
      const leave = host.locator(".en-exit:visible");
      assert.equal(await leave.count(), 1, "应只有一个退出入口");
      assert.equal(await leave.innerText(), exit);
    }
    const { width, height } = page.viewportSize();
    if (width !== 390) return;
    const { frame, fits, bottom, reachable } = await primary.evaluate(measure);
    assert.deepEqual(frame, [0, 0, width, height], action + "没有占满屏幕");
    assert(fits, action + "内容溢出或滚动时主按钮发生位移");
    assert(reachable && bottom >= 0 && bottom <= 24, action + "没有固定在屏幕底部");
    if (name) await capture(name);
  };
}

export async function fillEnrollment(dialog, step, { text, guest, verified = false }) {
  if (verified) {
    await step("01-start", "开始");
    await button(dialog, "开始").click();
    const name = dialog.getByRole("textbox", { name: text });
    assert.equal(await name.inputValue(), "");
    await button(dialog, "使用名单建议「" + guest + "」").click();
    await step("02-name", "下一步", "保存并退出");
    await button(dialog, "下一步").click();
  }
  await dialog.getByRole("radio", { name: "上午" }).check();
  await step("03-session", "下一步", "保存并退出");
  await button(dialog, "下一步").click();
  for (const name of ["地图绘制", "街区走访"])
    await dialog.getByRole("checkbox", { name, exact: true }).check();
  await step("04-skills", "下一步", "保存并退出");
  await button(dialog, "下一步").click();
  await dialog.getByText(/发送活动回执/).waitFor();
  assert.equal(await dialog.getByRole("textbox").inputValue(), "", "不得截图联系方式");
  await step("05-optional", "跳过这题");
  await button(dialog, "跳过这题").click();
  if (verified)
    await dialog
      .getByRole("checkbox", { name: "我已经核对，确认沿用名单建议", exact: true })
      .check();
  await step(null, verified ? "提交答卷并确认入场" : "提交报名");
}
