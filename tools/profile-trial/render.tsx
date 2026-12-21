/**
 * 把试跑取回的画像渲染成静态页面（给人看），并生成一个总览页。
 *   node --import tsx tools/profile-trial/render.tsx
 * 输入 .local/out/*.json，输出 .local/site/（含 avatars/，用 python3 -m http.server 打开）。
 * 每个人两版：published（陌生访客看到的已发布版本）和 draft（本人视图，含没确认的草稿）。
 */
import React from "react";
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfilePage } from "../../packages/blocks/src";
import { ProfileData } from "../../packages/schema/src";

const root = new URL("./.local/", import.meta.url).pathname;
const repo = new URL("../../", import.meta.url).pathname;
const site = `${root}${process.env.TRIAL_SITE ?? "site"}/`;
await mkdir(`${site}avatars`, { recursive: true });
for (const f of await readdir(`${repo}apps/web/public/avatars`))
  await copyFile(`${repo}apps/web/public/avatars/${f}`, `${site}avatars/${f}`);
const css = (
  await Promise.all(
    [
      "packages/motion/src/styles.css",
      "packages/blocks/src/styles.css",
      "packages/blocks/src/amber/amber.css",
      "packages/blocks/src/amber/extra.css",
    ].map((f) => readFile(`${repo}${f}`, "utf8").catch(() => "")),
  )
).join("\n");
await writeFile(`${site}app.css`, css);
const shell = (title: string, body: string) =>
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="stylesheet" href="app.css?v=${Date.now()}"><body>${body}</body></html>`;

const files = (await readdir(`${root}${process.env.TRIAL_OUT ?? "out"}`))
  .filter((f) => /^[ps]\d+\.json$/.test(f))
  .sort();
const rows: string[] = [];
for (const f of files) {
  const r = JSON.parse(await readFile(`${root}${process.env.TRIAL_OUT ?? "out"}/${f}`, "utf8"));
  const id = r.persona.id as string;
  const published =
    r.views?.anyone && !r.views.anyone.error
      ? ProfileData.parse(r.views.anyone)
      : r.page?.profile
        ? ProfileData.parse(r.page.profile)
        : null;
  const member = r.views?.event && !r.views.event.error ? ProfileData.parse(r.views.event) : null;
  if (member)
    await writeFile(
      `${site}${id}-event.html`,
      shell(
        `${r.persona.name} · 同场参与者看到的`,
        renderToStaticMarkup(<ProfilePage profile={member} />),
      ),
    );
  const draft = ProfileData.parse(r.draft.profile);
  if (published)
    await writeFile(
      `${site}${id}-published.html`,
      shell(
        `${r.persona.name} · 已发布`,
        renderToStaticMarkup(<ProfilePage profile={published} />),
      ),
    );
  await writeFile(
    `${site}${id}-draft.html`,
    shell(
      `${r.persona.name} · 草稿（本人视图）`,
      renderToStaticMarkup(<ProfilePage profile={draft} />),
    ),
  );
  const confirmed = draft.facts.filter((x) => x.status === "confirmed").length;
  rows.push(
    `<tr><td>${id}</td><td>${r.persona.name}</td><td>${r.persona.event}</td><td>${r.turns}</td><td>${confirmed}/${draft.facts.length}</td><td>${r.draft.checklist.done}/${r.draft.checklist.total}</td><td>${member ? `<a href="${id}-event.html">同场看到的</a> · ` : ""}${published ? `<a href="${id}-published.html">陌生访客看到的</a>` : "未发布"} · <a href="${id}-draft.html">本人草稿</a></td></tr>`,
  );
}
await writeFile(
  `${site}index.html`,
  shell(
    "试跑总览",
    `<table border=1 cellpadding=6><tr><th>#</th><th>姓名</th><th>活动</th><th>轮数</th><th>已确认/事实</th><th>清单</th><th>页面</th></tr>${rows.join("")}</table>`,
  ),
);
console.info(`渲染 ${files.length} 个 → ${site}`);
