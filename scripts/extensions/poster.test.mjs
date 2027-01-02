import { test } from "node:test";
import assert from "node:assert/strict";
import { readSettings } from "./catalog.mjs";
import { inspectPoster } from "./poster.mjs";

const { poster } = readSettings();

test("三类公开字段、两种排列和新讲者说明均能装配", () => {
  for (const id of ["event", "team", "project"]) inspectPoster(poster[id]);
  inspectPoster({
    ...poster.event,
    id: "speaker",
    name: "讲者介绍",
    badge: "讲者介绍",
    art: [{ shape: "circle", cx: 100, cy: 90, r: 25, fill: "orb" }],
  });
});

test("海报说明不能选取名单、联系方式、报名答案或任意链接", () => {
  const { fields, ticket } = poster.project;
  for (const title of [
    "by",
    "members",
    "poster_members",
    "contact",
    "answers",
    "__proto__",
    "url",
  ]) {
    assert.throws(() => inspectPoster({ ...poster.project, fields: { ...fields, title } }));
    assert.throws(() => inspectPoster({ ...poster.project, ticket: { ...ticket, meta: title } }));
  }
  for (const destination of ["https://invalid.example", "invite", "javascript:.."])
    assert.throws(() => inspectPoster({ ...poster.project, ticket: { ...ticket, destination } }));
});

test("插画只能用本地几何图元，拒绝事件、脚本、外链和越界属性", () => {
  const dot = { shape: "circle", cx: 1, cy: 2, r: 4, fill: "orb" };
  for (const shape of [
    { ...dot, onLoad: "x" },
    { ...dot, style: {} },
    { ...dot, cx: Infinity },
    { ...dot, fill: "url(https://invalid.example)" },
    { shape: "image", href: "data:image/svg+xml,x" },
    { shape: "script" },
    { shape: "path", d: "<svg>" },
    { ...dot, transform: "rotate(3); url(x)" },
    { ...dot, children: [] },
  ])
    assert.throws(() => inspectPoster({ ...poster.team, art: [shape] }));
  assert.throws(() => inspectPoster({ ...poster.team, art: Array(33).fill(dot) }));
});
