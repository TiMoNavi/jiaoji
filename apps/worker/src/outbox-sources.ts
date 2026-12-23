/**
 * 投递器要读哪些发件箱。各服务共用一个库时只有一份，叫 core；某个服务分出独立的库后，
 * 在 OUTBOX_DATABASES 里列出全部的库：`core=postgres://…,identity=postgres://…`。
 * 名字会拼进事件编号（`identity:42`），消费者靠它去重，所以定下来就不要改。
 */
export interface OutboxSource {
  source: string;
  url: string;
}

export function outboxSources(env: Record<string, string | undefined>): OutboxSource[] {
  const list = (env.OUTBOX_DATABASES ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (!list.length) {
    if (!env.DATABASE_URL) throw new Error("缺少 DATABASE_URL");
    return [{ source: "core", url: env.DATABASE_URL }];
  }
  const sources = list.map((item) => {
    const [, source, url] = item.match(/^([a-z][a-z0-9-]*)=(.+)$/) ?? [];
    if (!source || !url) throw new Error("OUTBOX_DATABASES 的每一项要写成 名字=连接串");
    return { source, url };
  });
  if (new Set(sources.map((item) => item.source)).size !== sources.length) {
    throw new Error("OUTBOX_DATABASES 里的名字不能重复");
  }
  return sources;
}
