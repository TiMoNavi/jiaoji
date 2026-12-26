import { randomUUID } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { ActivityView, EventGate, EventRole, StoredFile } from "@jiaoji/schema";
import type { CardReader } from "@jiaoji/server";
import { vi } from "vitest";
import { createActivityService, type ActivityFiles, type ActivitySignups } from "../../src/service";

export const host = randomUUID();
export const artist = randomUUID();
export const coder = randomUUID();
export const outsider = randomUUID();
export const base = Date.parse("2027-05-01T07:00:00Z");
export const closesAt = new Date(base + 60000).toISOString();
export const project = {
  title: "河岸水位尺",
  summary: "用废木料和开源传感器标水位",
  url: "",
  gaps: [" 海报排版 ", "电路焊接", "海报排版"],
};
export const fileInput = { name: "原型记录.txt", size: 6 };

function guests() {
  const guests: string[] = [host, artist, coder, outsider];
  const members = new Map<string, string>(guests.map((id) => [id, randomUUID()]));
  const role = (id: string): EventRole => (id === host ? "organizer" : "member");
  const signups: ActivitySignups = {
    async standing({ user_id: id }) {
      const standing = members.has(id)
        ? { role: role(id), participant: id !== host, onsite: id === host }
        : null;
      return { standing };
    },
    async roster() {
      return {
        members: [...members].map(([id, admission_id]) => ({ id, role: role(id), admission_id })),
      };
    },
  };
  const cards: CardReader = async (ids) =>
    new Map(
      ids.map((id) => [
        id,
        {
          id,
          displayName: ["主办枫", "美术杏", "开发楠", "观众乔"][guests.indexOf(id)]!,
          handle: null,
          status: "active",
          avatarUpdatedAt: null,
        },
      ]),
    );
  return { members, signups, cards };
}

function eventGate(): EventGate {
  return {
    id: randomUUID(),
    title: "河岸微创赛",
    created_at: new Date(base).toISOString(),
    status: "published",
    ends_at: null,
    capacity: null,
    join_policy: "open",
    join_deadline: null,
    people_visibility: "members",
    registration_paused: false,
    invite_code: null,
  };
}

export function uploadDoubles() {
  const id = randomUUID();
  let file: StoredFile;
  let admissionId: string | null = null;
  const reserve = vi.fn<ActivityFiles["reserve"]>(async (input) => {
    file = {
      id,
      slot: input.slot,
      uploader_id: input.uploader_id,
      team_name: input.team_name,
      name: input.name,
      size: input.size,
      created_at: new Date(base).toISOString(),
      superseded: false,
    };
    admissionId = input.admission_id ?? null;
    return { id, url: "https://upload.invalid", fields: {} };
  });
  const upload = vi.fn(async () => ({ file, admission_id: admissionId, ready: false }));
  const inspect = vi.fn(async () => ({}));
  const complete = vi.fn(async () => file);
  const link = vi.fn(async () => ({ url: "https://store.invalid/private" }));
  const remove = vi.fn(async () => ({}));
  const files = {
    reserve,
    upload,
    inspect,
    cancel: vi.fn(async () => ({})),
    complete,
    link,
    remove,
    removeScope: async () => ({}),
    list: async () => ({ files: file ? [file] : [] }),
  };
  return files;
}

export function boardData(view: ActivityView) {
  if (view.kind !== "board") throw Error("测试需要项目看板");
  return view.data;
}

function projectContext(db: Db) {
  let time = base;
  const clock = () => new Date(time);
  const { members, signups, cards } = guests();
  const event = eventGate();
  const files = uploadDoubles();
  const service = createActivityService(
    db,
    clock,
    cards,
    signups,
    { gates: async () => ({ events: [event] }) },
    files,
  );
  const setTime = (value: number) => {
    time = value;
  };
  return { event, files, signups, service, members, setTime };
}

export async function projectFixture(db: Db, byTeam = false) {
  const context = projectContext(db);
  const { service, event } = context;
  const teams = byTeam ? await service.create(host, event.id, { kind: "team" }) : null;
  const board = await service.create(host, event.id, {
    kind: "board",
    config: { closes_at: closesAt },
    ...(teams ? { links: { teams: teams.id } } : {}),
  });
  const perform = (
    id: string,
    user: string,
    action: string,
    input: unknown,
    request_id: string = randomUUID(),
  ) => service.act(user, event.id, id, { action, input, request_id });
  const submit = async (user: string = artist, input: unknown = project, requestId?: string) =>
    boardData(await perform(board.id, user, "submit", input, requestId));
  const close = () =>
    service.update(host, event.id, board.id, { version: board.version, open: false });
  const start = (entry: string, user: string = artist) =>
    service.fileStart(user, event.id, board.id, entry, fileInput);
  const complete = (id: string, user: string = artist) =>
    service.fileComplete(user, event.id, board.id, id);
  const list = (user: string = outsider) => service.fileList(user, event.id, board.id);
  const link = (id: string, user: string = outsider) =>
    service.fileLink(user, event.id, board.id, id);
  return {
    ...context,
    teams,
    board,
    submit,
    perform,
    close,
    start,
    complete,
    list,
    link,
  };
}

export async function assembleTeam(fixture: Awaited<ReturnType<typeof projectFixture>>) {
  const { perform, teams } = fixture;
  const row = await perform(teams!.id, artist, "create", {
    name: "水纹队",
    recruiting: "做水位尺",
  });
  if (row.kind !== "team") throw Error("缺少组队板块");
  const team_id = row.data.my_team_id!;
  await perform(teams!.id, coder, "apply", { team_id, note: "可以写代码" });
  await perform(teams!.id, artist, "accept", { team_id, user_id: coder });
  return team_id;
}
