import { Uuid, type BoardConfig, type Person } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { ModuleAction, ModuleContext } from "../../framework";
import { confirmSelf, consent, expected, namesForPoster, posterChange } from "../../team/credits";
import { assertOpened } from "../../opening";
import { rejectContacts } from "../../text";
import type { BoardState } from "./index";

type Context = ModuleContext<BoardConfig, BoardState>;
type Action = ModuleAction<BoardConfig, BoardState>;
type Entry = BoardState["entries"][string];

const authorize = consent.extend({ entry_id: Uuid });
const credit = expected.extend({ entry_id: Uuid, description: z.string().trim().max(120) });

function currentEntry(context: Context, id: string, expectedId?: string, withdraw = false) {
  const entry = context.state.entries[id];
  if (!entry) throw new AppError("not_found", "作品已撤下");
  const self = confirmSelf(context, entry, expectedId);
  if (!withdraw) {
    assertOpened(context, "项目提交");
    if (context.config.closes_at && Date.parse(context.config.closes_at) <= context.now.getTime())
      throw new AppError("conflict", "已截止，只能撤回分工或授权");
    if (
      entry.team_id &&
      !context.upstream.teams?.some(
        (t) => t.id === entry.team_id && t.members.includes(self.userId),
      )
    )
      throw new AppError("forbidden", "请核对自己的队伍和署名");
  }
  return { entry, ...self };
}

function membershipOf(context: Context, entry: Entry) {
  return context.upstream.teams?.find((team) => team.id === entry.team_id)?.membership;
}

export const poster: Action = {
  roles: ["member", "organizer"],
  input: authorize,
  whenClosed: "nobody",
  afterEnd: false,
  mayWithdraw: (value) => authorize.safeParse(value).data?.consent === false,
  checkAvailability(context, input: z.infer<typeof authorize>) {
    const { entry, userId } = currentEntry(
      context,
      input.entry_id,
      input.expected_user_id,
      !input.consent,
    );
    if (input.consent && entry.team_id && !membershipOf(context, entry)?.[userId])
      throw new AppError("forbidden", "请重新入队，再确认海报署名");
  },
  apply(context, input: z.infer<typeof authorize>) {
    const { entries } = context.state;
    const entry = entries[input.entry_id]!;
    const posterAdmissions = posterChange(context, entry, input);
    const posterMemberships = { ...entry.posterMemberships };
    const id = context.actor.userId;
    const membership = membershipOf(context, entry)?.[id];
    if (input.consent && membership) posterMemberships[id] = membership;
    else delete posterMemberships[id];
    return {
      entries: { ...entries, [input.entry_id]: { ...entry, posterAdmissions, posterMemberships } },
    };
  },
};

export const contribution: Action = {
  roles: ["member", "organizer"],
  input: credit,
  whenClosed: "nobody",
  afterEnd: false,
  mayWithdraw: (value) => credit.safeParse(value).data?.description === "",
  checkAvailability(context, input: z.infer<typeof credit>) {
    currentEntry(context, input.entry_id, input.expected_user_id, !input.description);
    rejectContacts(input.description);
  },
  apply(context, { entry_id, description }: z.infer<typeof credit>) {
    const { entries } = context.state;
    const entry = entries[entry_id]!;
    const { userId, admission } = confirmSelf(context, entry);
    const contributions = { ...entry.contributions };
    if (description) contributions[userId] = { admission, description };
    else delete contributions[userId];
    return { entries: { ...entries, [entry_id]: { ...entry, contributions } } };
  },
};

// 重交只带过仍然属于本队同次入场成员的确认，编辑者不能写入他人声明。
export function retained(
  entry: Entry | undefined,
  members: string[],
  admissions: Context["admissions"],
) {
  const kept = (id: string, admission: string) =>
    members.includes(id) && admissions.get(id) === admission;
  const posterAdmissions = Object.fromEntries(
    Object.entries(entry?.posterAdmissions ?? {}).filter(([id, value]) => kept(id, value)),
  );
  const contributions = Object.fromEntries(
    Object.entries(entry?.contributions ?? {}).filter(([id, value]) => kept(id, value.admission)),
  );
  const posterMemberships = Object.fromEntries(
    Object.entries(entry?.posterMemberships ?? {}).filter(([id]) => posterAdmissions[id]),
  );
  return { posterAdmissions, posterMemberships, contributions };
}

export function authorship(context: Context, entry: Entry, people: Person[]) {
  const current = membershipOf(context, entry);
  const eligible = entry.team_id
    ? people.filter(
        ({ user_id: id }) => current?.[id] && current[id] === entry.posterMemberships?.[id],
      )
    : people;
  const reader = context.actor.userId;
  const owns = entry.team_id ? !!current?.[reader] : reader === entry.owner;
  const poster_members = context.open ? namesForPoster(context, entry, eligible, owns) : [];
  const contributions = context.actor.purpose
    ? []
    : people.flatMap(({ user_id }) => {
        const item = entry.contributions?.[user_id];
        if (!item || item.admission !== context.admissions.get(user_id)) return [];
        return [{ user_id, description: item.description }];
      });
  return { poster_members, contributions };
}
