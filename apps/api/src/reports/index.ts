/** 主办方的匿名复盘和按权限导出。详细记录不随复盘页返回。 */
import { type ApiModule, httpGuards, uuidParam } from "@jiaoji/server";
import type { Context, Hono } from "hono";
import { authorized, type ReportSources } from "./access";
import { summary } from "./summary";
import { exportTable } from "./tables";
import { toCsv } from "./csv";

export type { ReportSources };
export { toCsv };

export function createReports(
  authenticate: (request: Request) => Promise<string | null>,
  origin: string,
  sources: ReportSources,
) {
  const { signedIn } = httpGuards(authenticate, origin);
  const manager = async (c: Context) => {
    c.header("Cache-Control", "no-store");
    const user_id = await signedIn(c);
    return { event_id: uuidParam(c, "id").toLowerCase(), user_id: user_id.toLowerCase() };
  };
  const register: ApiModule = (api: Hono) => {
    api.get("/reports/events/:id", async (c) => {
      const actor = await manager(c);
      return c.json(await authorized(sources, actor, () => summary(sources, actor)));
    });
    api.get("/reports/events/:id/export", async (c) => {
      const actor = await manager(c);
      const name = c.req.query("table") ?? "";
      const table = await authorized(sources, actor, () => exportTable(sources, actor, name));
      c.header("Content-Type", "text/csv; charset=utf-8");
      c.header("X-Content-Type-Options", "nosniff");
      c.header(
        "Content-Disposition",
        "attachment; filename*=UTF-8''" + encodeURIComponent(table.name + ".csv"),
      );
      return c.body(toCsv(table));
    });
  };
  return { register };
}
