// node --import tsx apps/app/test/pages/phase3/admin-boards.mjs <仓库外目录> [390|1440|both]
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ACTIVITY_KINDS } from "@jiaoji/schema";
import { chromium } from "playwright";
import { openFixtures } from "./backend.mjs";
import { outputFolder, viewports } from "./capture.mjs";
import { film } from "./scenes/browser.mjs";
import { adminCase, root, sampleKinds } from "./admin-fixtures.mjs";
import { actor } from "./admin-interactions.mjs";
import { settings } from "./admin-settings.mjs";
import { awards } from "./admin-awards.mjs";
import { onsite } from "./admin-onsite.mjs";

function verify(state, images) {
  const { changes, calls, rejections, gate } = state;
  const updates = changes.filter((row) => row.role === "host" && row.change === "update");
  assert.deepEqual(new Set(updates.map((row) => row.kind)), new Set(sampleKinds));
  assert.equal(new Set(images).size, images.length);
  assert.equal(changes.filter((row) => row.change === "scan").length, 2);
  const writes = calls.filter((row) => row.method !== "GET");
  assert.equal(writes.length, changes.length + 1, "只有一次扫码因过期被拒绝");
  assert.deepEqual(
    rejections.map(({ status, path, role }) => [role, status, path]),
    [
      ["member", 422, root + "/" + gate.id + "/actions"],
      ["leader", 403, root + "/" + gate.id + "/people"],
    ],
  );
}

export async function reviewAdminBoards(browser, fixtures, viewport, folder) {
  const state = await adminCase();
  const images = [];
  const scope = { browser, fixtures, viewport, folder, state };
  await film(scope, {
    name: "admin-boards",
    async play({ open }) {
      const session = { state, open, folder, images };
      const host = await actor(session, "host");
      await settings(host);
      await awards(host);
      await onsite(session, host);
    },
  });
  verify(state, images);
  return {
    source: "本机产品页面，虚构角色和模拟接口。二维码取自签到投影，提交、评分与中奖结果预置。",
    viewport,
    boards: sampleKinds,
    availableKinds: ACTIVITY_KINDS,
    changes: state.changes,
    expectedRejections: state.rejections.map(({ status, role }) => ({ status, role })),
    images,
  };
}

async function run() {
  const [directory, width = "both"] = process.argv.slice(2);
  assert(["390", "1440", "both"].includes(width));
  const folder = await outputFolder(directory);
  const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || "chrome" });
  try {
    const fixtures = await openFixtures(browser);
    try {
      for (const viewport of viewports) {
        if (width !== "both" && String(viewport.width) !== width) continue;
        const result = await reviewAdminBoards(browser, fixtures, viewport, folder);
        await writeFile(
          join(folder, "admin-boards-" + viewport.width + ".json"),
          JSON.stringify(result, null, 2) + "\n",
        );
        console.info("现场板块走查完成", viewport.width, result.images.length);
      }
    } finally {
      fixtures.close();
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await run();
