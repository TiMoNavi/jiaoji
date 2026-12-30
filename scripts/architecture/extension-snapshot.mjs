/** 只读提交中的源码和扩展说明。按批次取 blob，不检出、不导入快照中的模块。 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { sources } from "./scan.mjs";
import { definitions } from "./extension-scope.mjs";

const roots = ["apps", "services", "packages"];
const declaration =
  /^(?:services\/activity\/src\/modules\/[\w-]+\/block|packages\/schema\/extensions\/[\w-]+\/(?:template|draft|poster))\.json$/;
const ignored =
  /(?:^|\/)(?:\.|node_modules\/|dist\/|changes\/|coverage\/|migrations\/|(?:__)?(?:tests?|fixtures|mocks)(?:__)?\/)|\.(?:test|spec)\.|\.d\.[cm]?ts$|\/src\/generated\/extensions\//;
const source = (file) => /\.[cm]?[jt]sx?$/.test(file) && !ignored.test(file);

function git(args, input) {
  return execFileSync("git", args, { input, windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
}

function list(revision) {
  if (!/^[a-fA-F0-9]{8,40}$/.test(revision)) throw new Error("需要 8 至 40 位提交号");
  return git(["ls-tree", "-r", "-z", revision, "--", ...roots])
    .toString()
    .split("\0")
    .map((line) => /^100\d{3} blob ([a-f0-9]+)\t(.+)$/.exec(line))
    .filter((match) => match && (source(match[2]) || declaration.test(match[2])))
    .map(([, hash, file]) => ({ hash, file }));
}

function* blobs(rows) {
  for (let index = 0; index < rows.length; index += 64) {
    const batch = rows.slice(index, index + 64);
    const bytes = git(["cat-file", "--batch"], batch.map(({ hash }) => hash + "\n").join(""));
    let offset = 0;
    for (const { hash, file } of batch) {
      const end = bytes.indexOf(10, offset);
      const [actual, kind, count] = bytes.toString("utf8", offset, end).split(" ");
      if (actual !== hash || kind !== "blob") throw new Error("缺少源码 " + file);
      offset = end + 1 + Number(count);
      yield [file, bytes.toString("utf8", end + 1, offset)];
      offset++;
    }
  }
}

function archivedCatalog(entries) {
  const blocks = [];
  const settings = { template: {}, draft: {}, poster: {} };
  for (const [file, source] of blobs(entries.filter(({ file }) => declaration.test(file)))) {
    const data = JSON.parse(source);
    const category = file.split("/").at(-1).split(".")[0];
    if (category === "block") blocks.push(data);
    else settings[category][data.id] = data;
  }
  return blocks.length && Object.keys(settings.template).length
    ? definitions(blocks, settings)
    : null;
}

function* current() {
  for (const root of roots) {
    for (const file of sources(root)) {
      if (source(file)) yield [file, readFileSync(file, "utf8")];
    }
  }
}

export function snapshot(revision) {
  const entries = revision ? list(revision) : null;
  const catalog = entries ? archivedCatalog(entries) : definitions();
  const files = entries ? blobs(entries.filter(({ file }) => source(file))) : current();
  return {
    catalog,
    visit(inspect) {
      for (const [file, body] of files) {
        const tree = ts.createSourceFile(file, body, ts.ScriptTarget.Latest, true);
        inspect(file, tree);
      }
    },
  };
}
