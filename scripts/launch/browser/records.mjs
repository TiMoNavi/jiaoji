import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { names } from "../people.mjs";
import { insist, outputFile, siteUrl } from "./settings.mjs";

function replace(path, content) {
  const next = path + "." + process.pid + ".tmp";
  writeFileSync(next, content, { flag: "wx", mode: 0o600 });
  renameSync(next, path);
}

function readIndex(path) {
  if (!existsSync(path)) replace(path, "");
  const index = new Map();
  for (const line of readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean)) {
    const item = JSON.parse(line);
    insist(!index.has(item.id), "截图索引中已有重复编号，请核对演练目录");
    index.set(item.id, item);
  }
  return index;
}

const validId = (id) => /^0[1-8](?:-[a-z0-9]+)+$/.test(id);

function recorder(config, indexPath) {
  const index = readIndex(indexPath);
  const written = new Set();
  return async function record(step, role, id, caption, page, fullPage = false) {
    const url = siteUrl(config, page.url());
    insist(!url.pathname.startsWith("/api/"), "请在网页上截图");
    insist(validId(id) && !written.has(id), "请核对截图编号是否有效且唯一");
    const { width, height } = page.viewportSize();
    const prior = index.get(id);
    insist(
      !prior ||
        (prior.role === role &&
          prior.width === width &&
          (prior.step === step || prior.caption === caption)),
      "这个编号已被其他角色、步骤或屏幕宽度使用",
    );
    const path = "shots/" + id + ".png";
    const target = outputFile(join(config.folder, "shots"), id + ".png");
    written.add(id);
    const bytes = await page.screenshot({ fullPage, animations: "disabled", timeout: 30_000 });
    replace(target, bytes);
    // 失败后重开同一步时更新原位置，不在图集里追加同名截图。
    index.set(id, { id, role, name: names[role], caption, step, width, height, fullPage, path });
    replace(indexPath, Array.from(index.values(), (item) => JSON.stringify(item) + "\n").join(""));
  };
}

export function records(config) {
  const path = outputFile(config.folder, "state.json");
  const issues = outputFile(config.folder, "issues.jsonl");
  if (!existsSync(issues)) replace(issues, "");
  const state = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  // 人工核准只在本次进程有效，不能被上次中断留下的状态继承。
  Object.defineProperty(state, "silenceReady", {
    writable: true,
    value: config.silenceReady,
    enumerable: false,
  });
  const save = async () => replace(path, JSON.stringify(state, null, 2) + "\n");
  const file = (name) => outputFile(join(config.folder, "downloads"), name);
  const issue = async ({ id, prompt, reply, note, ms }) => {
    insist(validId(id), "问题记录需要对应截图的编号");
    const row = JSON.stringify({ id, prompt, reply, note, ms });
    appendFileSync(issues, row + "\n", { mode: 0o600 });
  };
  return {
    state,
    save,
    file,
    issue,
    record: recorder(config, outputFile(config.folder, "shots.jsonl")),
  };
}

export async function failureImage(config, page, step) {
  if (!page || page.isClosed()) return;
  const url = new URL(page.url());
  if (url.origin !== config.origin || /^\/(api|login|register)(\/|$)/.test(url.pathname)) return;
  const target = outputFile(config.folder, "failure-" + step + ".png");
  const bytes = await page.screenshot({ timeout: 5_000 });
  replace(target, bytes);
}
