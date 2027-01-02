/** 两端都在本机双账号流程中停在同意之前，不保存任何联系方式。 */
import { join } from "node:path";
import { outputFolder, viewports } from "../capture.mjs";
import { captureDrawer } from "./dual.mjs";
import { checkFrame } from "./pair-film.mjs";
import { withPair } from "./pair-stage.mjs";

const folder = await outputFolder(process.argv[2]);
for (const viewport of viewports) {
  try {
    await withPair(viewport.width, async (host, seeker, guest) => {
      for (const { page } of [seeker, guest]) {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ reducedMotion: "reduce" });
      }
      await captureDrawer(host, seeker, guest, async (page, step) => {
        await page.mouse.move(1, 1);
        await page.evaluate(() => document.fonts.ready.then(() => true));
        await checkFrame(page, [host, seeker, guest]);
        const path = join(folder, "drawer-" + step + "-" + viewport.width + ".png");
        await page.screenshot({ path, animations: "disabled" });
      });
    });
    console.info("侧栏通过", viewport.width, "已收到、已暂放、撤回前确认");
  } catch (error) {
    const site = error.stack?.match(/(?:pair-[a-z]+|dual|sandbox)\.mjs:\d+:\d+/)?.[0];
    console.error("本机侧栏检查中断", viewport.width, error.name, site ?? "");
    process.exitCode = 1;
    break;
  }
}
