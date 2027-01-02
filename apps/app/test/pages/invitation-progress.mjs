// 申请成功关窗会 replace 到同一网址。先确认新文档已接手，再改夹具或点报名进度。
export async function closeSubmitted(page) {
  const dialog = page.getByRole("dialog", { name: "申请已提交" });
  const arrived = page.waitForEvent("framenavigated", (frame) => frame === page.mainFrame());
  await dialog.getByRole("button", { name: "关闭", exact: true }).click();
  await arrived;
  await page.getByRole("button", { name: "待审核 · 查看申请", exact: true }).waitFor();
}
