/**
 * 本地联调用的匹配数据：从一个 JSON 文件读成员的匹配卡和简卡信息。
 * 线上换成 21 的 ProfileRead + policy 实现同一个 `MatchData` 接口；这里不做任何权限判断，
 * 所以只能用于本机和测试，文件里的事实视为已按读者裁剪、允许引用。
 *
 * 文件格式：{ "people": [{ "id", "name", "handle?", "tagline?", "tags?", "facts": [{ "id", "role", "block", "text" }] }] }
 */
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { Uuid, FactRole } from "@jiaoji/schema";
import type { MatchData } from "./service";
import type { MatchCard } from "./types";

const SeedFile = z.object({
  people: z.array(
    z.object({
      id: Uuid,
      name: z.string(),
      handle: z.string().optional(),
      tagline: z.string().optional(),
      tags: z.array(z.string()).optional(),
      facts: z.array(
        z.object({ id: z.string(), role: FactRole, block: z.string(), text: z.string() }),
      ),
    }),
  ),
});

export function createSeedMatchData(file: z.infer<typeof SeedFile>, eventId = "seed"): MatchData {
  const people = SeedFile.parse(file).people;
  const cardOf = (p: (typeof people)[number]): MatchCard => ({
    userId: p.id,
    eventId,
    facts: p.facts,
  });
  const find = (id: string) => people.find((p) => p.id === id);
  return {
    async members(_event, viewerId) {
      return people.filter((p) => p.id !== viewerId).map(cardOf);
    },
    async card(_event, _viewer, userId) {
      const p = find(userId);
      return p ? cardOf(p) : null;
    },
    async ownCard(_event, viewerId) {
      const p = find(viewerId);
      return p ? cardOf(p) : null;
    },
    /** 联调数据里没有签到和组队 */
    async pool() {
      return null;
    },
    async profile(_event, _viewer, userId) {
      const p = find(userId);
      return p
        ? {
            id: p.id,
            name: p.name,
            ...(p.handle ? { handle: p.handle } : {}),
            ...(p.tagline ? { tagline: p.tagline } : {}),
            ...(p.tags ? { tags: p.tags } : {}),
          }
        : null;
    },
  };
}

export async function loadSeedMatchData(path: string, eventId?: string) {
  return createSeedMatchData(SeedFile.parse(JSON.parse(await readFile(path, "utf8"))), eventId);
}
