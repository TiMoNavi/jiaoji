import { createHash } from "node:crypto";
import type { Db } from "@jiaoji/db";
import type { CreationSource, CreationSourceInput } from "@jiaoji/schema";
import { draftReference } from "@jiaoji/server";
import { submitProjectDraft } from "./modules/board/creation-source";
import { createTeamDraft, ownTeamText } from "./modules/team/creation-source";
import { notFound, permits } from "./service/permissions";
import { membersOf, moduleOf } from "./service/states";
import { find } from "./service/store";
import type { ActivityEvents, ActivitySignups } from "./service/types";

const operations = { create_team: createTeamDraft, submit_project: submitProjectDraft };

async function identity(signups: ActivitySignups, event_id: string, user_id: string) {
  const { standing } = await signups.standing({ event_id, user_id, verify_event: true });
  const active = standing?.event;
  if (!active || active.id !== event_id || active.ended || !active.admission_id) throw notFound();
  const members = await membersOf({ signups }, event_id);
  if (members.admissions.get(user_id) !== active.admission_id) throw notFound();
  const actor = {
    userId: user_id,
    role: standing.role,
    participant: standing.participant,
    onsite: standing.onsite,
  };
  return { actor, members, admission: active.admission_id };
}

function visibleBrief(text?: string) {
  return text && draftReference(text) ? text.trim().slice(0, 1000) : undefined;
}

async function checkSource(
  db: Db,
  signups: ActivitySignups,
  input: CreationSourceInput,
  clock: () => Date,
) {
  const eventId = input.event_id.toLowerCase();
  const snapshot = await identity(signups, eventId, input.user_id.toLowerCase());
  const row = await find(db, eventId, input.activity_id);
  const operation = operations[input.operation];
  if (!operation || row.kind !== operation.kind || !row.open) throw notFound();
  const action = moduleOf(row.kind).actions[operation.action];
  if (!action || !permits(action, snapshot.actor)) throw notFound();
  const allowed = operation.read(row, snapshot, clock());
  const team =
    "group" in allowed && allowed.group
      ? ownTeamText(await find(db, eventId, allowed.group), snapshot)
      : undefined;
  const binding = JSON.stringify([
    eventId,
    row.id,
    row.version,
    snapshot.actor,
    snapshot.admission,
    team?.binding,
    team?.source,
  ]);
  return { binding, team, brief: "brief" in allowed, eventId };
}

/** 先核对再取材。读取期间如果换了入场轮次、队伍或权限，整份作废。 */
export function creationSource(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  clock = () => new Date(),
) {
  return async (input: CreationSourceInput): Promise<CreationSource> => {
    const start = await checkSource(db, signups, input, clock);
    const brief = start.brief ? visibleBrief(await events.draftBrief?.(start.eventId)) : undefined;
    const { binding, team } = await checkSource(db, signups, input, clock);
    if (start.binding !== binding) throw notFound();
    return {
      revision: createHash("sha256")
        .update(binding)
        .update(brief ?? "")
        .digest("hex"),
      ...(brief ? { event_brief: brief } : {}),
      ...(team?.source ? { linked_team: team.source } : {}),
    };
  };
}
