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

/** 不从客户端接入场号或队伍编号。取材的版本仅用于发给模型前后比对。 */
export function creationSource(
  db: Db,
  signups: ActivitySignups,
  events: ActivityEvents,
  clock = () => new Date(),
) {
  return async (input: CreationSourceInput): Promise<CreationSource> => {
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
    const brief = "brief" in allowed ? visibleBrief(await events.draftBrief?.(eventId)) : undefined;
    const binding = [
      eventId,
      row.id,
      row.version,
      snapshot.actor,
      snapshot.admission,
      team?.binding,
      team?.source,
      brief,
    ];
    return {
      revision: createHash("sha256").update(JSON.stringify(binding)).digest("hex"),
      ...(brief ? { event_brief: brief } : {}),
      ...(team?.source ? { linked_team: team.source } : {}),
    };
  };
}
