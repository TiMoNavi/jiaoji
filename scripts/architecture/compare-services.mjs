/** git show 限于已跟踪的业务源码。用提交号锁定两个可复算的断面。 */
import { execFileSync } from "node:child_process";
import { graphStats } from "./service-graph.mjs";
import { inspect } from "./inspect-services.mjs";
import { hostEdges } from "./services.mjs";
import { SERVICE_GROUPS, SERVICE_HOSTS } from "../service-hosts.mjs";
const business = Object.values(SERVICE_GROUPS).flat();
const git = (args, options = {}) =>
  execFileSync("git", args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...options });
const files = (ref) =>
  git(["ls-tree", "-r", ref, "--", "services"])
    .toString()
    .trim()
    .split("\n")
    .map((line) => line.match(/^100\d{3} blob ([0-9a-f]+)\t(services\/([\w-]+)\/src\/.+\.ts)$/))
    .filter(
      (m) =>
        m &&
        !/(?:\/(?:test|tests|fixtures|mocks|__tests__|__fixtures__|testing)\/|\/testing\.ts$|\.(?:spec|test)\.ts$)/.test(
          m[2],
        ),
    );

function snapshot(ref) {
  if (!/^[0-9a-f]{8,40}$/.test(ref)) throw new Error("请给出至少八位的提交号");
  const rows = files(ref);
  const bodies = git(["cat-file", "--batch"], { input: rows.map((m) => m[1] + "\n").join("") });
  let offset = 0;
  return rows.map(([, sha, file, module]) => {
    const end = bodies.indexOf(10, offset);
    const [id, type, bytes] = bodies.subarray(offset, end).toString().split(" ");
    if (sha !== id || type !== "blob") throw new Error("不是业务文件 " + file);
    const body = bodies.subarray(end + 1, end + 1 + Number(bytes)).toString();
    offset = end + Number(bytes) + 2;
    return { file, module, body };
  });
}

function details(ref, old) {
  const lines = Object.fromEntries(business.map((name) => [name, 0]));
  const files = snapshot(ref);
  const calls = {};
  const processes = [];
  for (const { file, module, body } of files) {
    lines[module] += body.trimEnd().split("\n").length;
    if (file === "services/" + module + "/src/main.ts") processes.push(module);
    const links = old
      ? [...body.matchAll(/\b([A-Z]+)_SERVICE_URL\b/g)].map((m) => m[1].toLowerCase())
      : inspect(file, body).calls;
    for (const other of links) (calls[module] ??= new Set()).add(other);
  }
  const edges = old
    ? Object.entries(calls).flatMap(([src, dest]) => [...dest].map((d) => [src, d]))
    : hostEdges(calls);
  const counts = graphStats(processes, edges);
  const rows = Object.values(lines).reduce((a, b) => a + b, 0);
  console.info(ref, { ...counts, files: files.length, lines: rows });
  return lines;
}
const before = details(process.argv[2] ?? "00331532", true);
const after = details(process.argv[3] ?? "2593801e", false);
for (const host of SERVICE_HOSTS) {
  const total = (data) => SERVICE_GROUPS[host].reduce((n, m) => n + data[m], 0);
  console.info(host, total(before), total(after), total(after) - total(before));
}
