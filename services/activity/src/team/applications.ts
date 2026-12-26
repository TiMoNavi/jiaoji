import { randomUUID } from "node:crypto";
import { AppError } from "@jiaoji/server";
import type { ActionNotice } from "../framework";
import { cancel, remember, type Context, type State, type Team } from "./state";

interface Decision {
  team_id: string;
  user_id: string;
  application_id?: string;
}

export function submit(team: Team, context: Context, note: string): Team {
  const userId = context.actor.userId;
  const previous = team.applications?.[userId];
  const pending =
    previous?.status === "pending"
      ? previous
      : {
          id: randomUUID(),
          status: "pending" as const,
          repeated: Object.hasOwn(team.applications ?? {}, userId),
        };
  const applicants = { ...team.applicants, [userId]: note };
  const applications = { ...team.applications, [userId]: pending };
  return remember({ ...team, applicants, applications }, userId, context);
}

/** 旧客户端可以处理历史或首次申请。本人重新申请后，必须携带当前编号。 */
export function pendingId(team: Team, { user_id, application_id }: Decision) {
  if (!Object.hasOwn(team.applicants, user_id)) {
    throw new AppError("conflict", "这条申请已经失效了");
  }
  const current = team.applications?.[user_id];
  if ((current?.repeated || application_id !== undefined) && application_id !== current?.id) {
    throw new AppError("conflict", "申请已更新，请刷新队伍并打开最新申请后再处理");
  }
  return current?.id ?? randomUUID();
}

export function processed(
  team: Team,
  context: Context,
  userId: string,
  id: string,
  status: "accepted" | "rejected",
) {
  const updated = cancel(team, userId);
  const applications = { ...updated.applications, [userId]: { id, status } };
  return remember({ ...updated, applications }, userId, context);
}

export function requestNotice(
  context: Context,
  next: State,
  { team_id }: { team_id: string },
): ActionNotice | null {
  const userId = context.actor.userId;
  const team = next.teams[team_id]!;
  const id = team.applications?.[userId]?.id;
  if (!id || id === context.state.teams[team_id]?.applications?.[userId]?.id) return null;
  return { kind: "team_request", target_id: id, version: 1, recipient_id: team.leader };
}

export function resultNotice(
  _context: Context,
  next: State,
  { team_id, user_id }: Decision,
): ActionNotice | null {
  const id = next.teams[team_id]?.applications?.[user_id]?.id;
  return id ? { kind: "team_result", target_id: id, version: 2, recipient_id: user_id } : null;
}
