import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readSettings, settingsRoot } from "./catalog.mjs";

function isolatedSettings(t, id, name) {
  const root = mkdtempSync(join(tmpdir(), "jiaoji-catalog-"));
  t.after(() => rmdirSync(root));
  let parent = root;
  for (const child of [...settingsRoot.split("/"), id]) {
    const dir = join(parent, child);
    mkdirSync(dir);
    parent = dir;
  }
  const file = join(parent, name + ".json");
  return {
    write: (value) => writeFileSync(file, JSON.stringify(value)),
    read: () => readSettings(root)[name][id],
    dispose() {
      try {
        unlinkSync(file);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      for (let dir = parent; dir !== root; dir = join(dir, "..")) rmdirSync(dir);
    },
  };
}

test("逐个核对新目录里的海报说明，映射到私密资料时停止装配", (t) => {
  const id = "lecture_feature";
  const preview = { ...readSettings().poster.event, id };
  const sample = isolatedSettings(t, id, "poster");
  try {
    sample.write(preview);
    assert.deepEqual(sample.read(), preview);
    sample.write({ ...preview, fields: { ...preview.fields, title: "contact" } });
    assert.throws(sample.read, /授权范围/);
    sample.write({ ...preview, id: "unrelated" });
    assert.throws(sample.read, /与目录名相同/);
  } finally {
    sample.dispose();
  }
});
