import { statfs } from "node:fs/promises";
import { delimiter, isAbsolute } from "node:path";
import { notify } from "./alerts.mjs";
import {
  integer,
  loopback,
  readState,
  repeat,
  requireThat,
  setting,
  writeState,
} from "./local.mjs";
import { activeRouter, probe } from "./proxy.mjs";

async function diskIssues(home) {
  const minimumMB = integer(process.env.OPS_MIN_FREE_MB ?? 1024);
  const disks = [home, ...(process.env.OPS_DISK_PATHS?.split(delimiter) ?? [])];
  const issues = [];
  for (const [index, path] of disks.entries()) {
    let freeMB = -1;
    if (isAbsolute(path)) {
      const space = await statfs(path).catch(() => null);
      if (space) freeMB = Math.floor((space.bavail * space.bsize) / 1024 / 1024);
    }
    if (freeMB < minimumMB) {
      issues.push({ type: "disk", numbers: { disk: index + 1, freeMB, minimumMB } });
    }
  }
  return issues;
}

async function serviceIssues(home) {
  const urls = setting("OPS_HEALTH_URLS")
    .split(",")
    .map((text) => loopback(text.trim()));
  const issues = [];
  const responses = await Promise.all(urls.map((url) => probe(url)));
  responses.forEach((ok, index) => {
    if (!ok) issues.push({ type: "service", numbers: { probe: index + 1 } });
  });
  const router = await activeRouter(home).catch(() => null);
  if (!router) {
    issues.push({ type: "service", numbers: { probe: 0 } });
    return issues;
  }
  const { requests, failed } = router.readings;
  const minimum = integer(process.env.OPS_MIN_REQUESTS ?? 5);
  const threshold = integer(process.env.OPS_ERROR_PERCENT ?? 10, 100);
  if (requests >= minimum && failed * 100 >= requests * threshold) {
    const percent = Math.round((failed * 1000) / requests) / 10;
    issues.push({ type: "errors", numbers: { failed, requests, percent } });
  }
  return issues;
}

async function backupIssues(home) {
  const latest = await readState(home, "backup.json").catch(() => null);
  const skipped = await readState(home, "backup-skipped.json").catch(() => null);
  const state = skipped?.at > (latest?.at ?? 0) ? skipped : latest;
  const seconds = integer(process.env.OPS_MAX_BACKUP_SECONDS ?? 90_000);
  const age = Date.now() - state?.at;
  const limit = (state?.state === "running" ? 1800 : seconds) * 1000;
  if (["ok", "running"].includes(state?.state) && age >= 0 && age <= limit) return [];
  return [{ type: "backup", numbers: {}, sent: state?.state === "failed" && state.sent }];
}

function issueKey(issue) {
  return [issue.type, issue.numbers.probe ?? issue.numbers.disk ?? 0].join("-");
}

async function check(home, once) {
  const checks = await Promise.allSettled([
    serviceIssues(home),
    diskIssues(home),
    backupIssues(home),
  ]);
  const issues = checks.flatMap((check) => (check.status === "fulfilled" ? check.value : []));
  const prior = (await readState(home, "monitor.json")) ?? [];
  for (const issue of issues) {
    if (!issue.sent && !prior.includes(issueKey(issue)))
      await notify(home, issue.type, issue.numbers);
  }
  requireThat(
    checks.every((check) => check.status === "fulfilled"),
    "部分检查失败，请核对监测参数和目录。",
  );
  await writeState(home, "monitor.json", issues.map(issueKey));
  console.info(JSON.stringify({ healthy: !issues.length, issues: issues.map(issueKey) }));
  if (once && issues.length) process.exitCode = 1;
}

export function monitor(home, seconds) {
  return repeat(seconds, () => check(home, seconds === undefined));
}
