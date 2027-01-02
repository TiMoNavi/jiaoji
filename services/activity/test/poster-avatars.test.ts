import { randomUUID } from "node:crypto";
import { createTestDb } from "@jiaoji/db/testing";
import type { Db } from "@jiaoji/db";
import type { CardReader, UserCard } from "@jiaoji/server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createActivityService } from "../src/service";
import {
  artist,
  assembleTeam,
  base,
  coder,
  host,
  outsider,
  projectFixture,
} from "./fixtures/project-samples";

let memory: Awaited<ReturnType<typeof createTestDb>>;
let db: Db;
beforeAll(async () => {
  memory = await createTestDb();
  db = memory.db as unknown as Db;
}, 60_000);
afterAll(async () => memory?.pg.close());

const member: UserCard = {
  id: coder,
  handle: "maple-worker",
  avatarUpdatedAt: new Date(base),
  status: "active",
  displayName: "木叶",
};

async function workshop() {
  const site = await projectFixture(db, true);
  const { event, signups, perform, teams, board } = site;
  const team_id = await assembleTeam(site);
  const entry_id = (await site.submit()).entries[0]!.id;
  const person = { ...member };
  const cards: CardReader = async (ids) =>
    new Map(
      ids.map((id) => [
        id,
        id === coder ? person : { ...member, id, handle: "private-maker", displayName: "折纸" },
      ]),
    );
  const service = createActivityService(db, () => new Date(base), cards, signups, {
    gates: async () => ({ events: [event] }),
  });
  const read = async (id: string = artist, purpose?: "assistant") => {
    const { items } = await service.list(id, event.id, purpose);
    const group = items.find((item) => item.kind === "team");
    const project = items.find((item) => item.kind === "board");
    if (group?.kind !== "team" || project?.kind !== "board") throw Error("缺少队伍或项目");
    return {
      team: group.data.teams[0]?.poster_members,
      project: project.data.entries[0]?.poster_members,
      raw: JSON.stringify(items),
    };
  };
  const group = (consent: boolean) => perform(teams!.id, coder, "poster", { team_id, consent });
  const project = (consent: boolean) => perform(board.id, coder, "poster", { entry_id, consent });
  return { read, group, project, person, site, team_id };
}

const name = { user_id: coder, display_name: member.displayName };
const signed = { ...name, avatar_url: "/api/avatars/maple-worker?v=" + base };

it("团队和作品各自核对同意，不给普通名单、旁观者、管理者或助手额外头像资料", async () => {
  const { read, group, project } = await workshop();
  expect((await read()).raw).not.toMatch(/maple-worker|private-maker|avatar/);
  await group(true);
  expect((await read()).team).toEqual([signed]);
  expect((await read()).project).toEqual([]);
  await project(true);
  const self = await read(coder);
  expect(self.project).toEqual([signed]);
  expect(self.raw.match(/maple-worker/g)).toHaveLength(2);
  expect(self.raw).not.toMatch(/private-maker|avatarUpdatedAt|handle/);
  for (const id of [outsider, host])
    expect((await read(id)).raw).not.toMatch(/maple-worker|avatar/);
  const assistant = await read(artist, "assistant");
  expect(assistant).toMatchObject({ team: [], project: [] });
  expect(assistant.raw).not.toMatch(/maple-worker|private-maker|avatar/);
  await group(false);
  expect((await read()).team).toEqual([]);
  expect((await read()).project).toEqual([signed]);
  await project(false);
  expect((await read()).raw).not.toContain("maple-worker");
});

it("团队和作品只取当前有效账号，改图换版本，无账号图仍能核对独立头像，注销或离场后整条撤下", async () => {
  const { group, project, read, person, site } = await workshop();
  await group(true);
  await project(true);
  person.avatarUpdatedAt = new Date(base + 500);
  expect((await read()).project?.[0]?.avatar_url).toBe(
    "/api/avatars/maple-worker?v=" + (base + 500),
  );
  person.handle = "other/path";
  expect((await read()).team).toEqual([name]);
  person.handle = member.handle;
  person.avatarUpdatedAt = null;
  expect((await read()).project).toEqual([{ ...name, avatar_url: "/api/avatars/maple-worker" }]);
  person.handle = null;
  expect((await read()).project).toEqual([name]);
  for (const change of [
    { status: "deleting" },
    { status: "deleted" },
    { displayName: "mail@local.invalid" },
  ]) {
    Object.assign(person, member, change);
    expect(await read()).toMatchObject({ team: [], project: [] });
  }
  Object.assign(person, member);
  site.members.set(coder, randomUUID());
  expect((await read()).raw).not.toMatch(/maple-worker|avatar/);
});

it("离队的作品原作者不能再取得当前队员的头像", async () => {
  const { group, project, read, site, team_id } = await workshop();
  await group(true);
  await project(true);
  expect((await read()).project).toEqual([signed]);
  await site.perform(site.teams!.id, artist, "leave", { team_id });
  expect((await read()).raw).not.toContain("maple-worker");
});
