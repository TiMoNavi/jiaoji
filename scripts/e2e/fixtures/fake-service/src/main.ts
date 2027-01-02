// 只供进程测试，既不监听端口也不访问数据库。
import { ok } from "node:assert/strict";

function main(): void {
  ok(process.argv[1]?.endsWith("fake-service/src/main.ts"));
  ok(!process.argv[1].includes("\\"));
  ok(!process.env.E2E_PARENT_ONLY);
  if (process.platform === "win32") ok(process.env.SystemRoot);
  process.stdout.write("ready\n");
  setInterval(() => {}, 1000);
}

if (process.env.DATABASE_URL) {
  ok(process.env.DATABASE_URL === "test-only");
} else {
  main();
}
