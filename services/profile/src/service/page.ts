import { AppError, type UserCard } from "@jiaoji/server";
import { API_PREFIX, ProfileData, getBlock, type Fact, type LensConfig } from "@jiaoji/schema";
import type { ProfileRuntime } from "./runtime";
import type { Draft } from "./types";
import { toFact } from "../model";

export function ownerOf(user: UserCard | null, profileName?: string) {
  if (!user) throw new AppError("not_found", "找不到这位用户");
  const displayName = profileName ?? user.displayName;
  const avatar = user.avatarUpdatedAt ? { at: user.avatarUpdatedAt } : undefined;
  return {
    handle: user.handle ?? undefined,
    displayName,
    avatar:
      avatar && user.handle
        ? {
            src: `${API_PREFIX}/avatars/${user.handle}?v=${avatar.at.getTime()}`,
            alt: displayName,
          }
        : undefined,
  };
}

/** 把草稿拼成 profileData（本人视图，草稿也在里面）。写不进积木 schema 的旧数据跳过，不让整页挂掉 */
export function assemble(
  runtime: ProfileRuntime,
  owner: Awaited<ReturnType<typeof ownerOf>>,
  draft: Draft,
  lens: LensConfig,
  extra: { publishedNo?: number } = {},
) {
  const { clock } = runtime;

  const items: Fact[] = [];
  for (const row of draft.rows.values()) {
    const fact = toFact(row);
    const definition = getBlock(fact.block);
    if (definition?.item?.safeParse(fact.data).success) items.push(fact);
  }
  const ids = new Set(items.map((f) => f.id));
  const blocks = draft.nodes.map((n) => ({
    ...n,
    factIds: n.factIds.filter((id) => ids.has(id)),
  }));
  return ProfileData.parse({
    schemaVersion: 2,
    owner,
    scope: "global",
    lens: lens.lens,
    layout: { template: draft.template, theme: draft.theme, blocks },
    facts: items,
    meta: {
      draftVersion: draft.rev,
      publishedNo: extra.publishedNo,
      updatedAt: clock().toISOString(),
      view: "owner",
    },
  });
}
