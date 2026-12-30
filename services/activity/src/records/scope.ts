import { createHash } from "node:crypto";
import { Uuid } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import { z } from "zod";
import type { Context } from "./model";

export const scopeFields = {
  version: z.int().nonnegative(),
  expected_user_id: Uuid,
  commit_scope: z.string().regex(/^[a-f0-9]{64}$/),
};

// 只标识表单来源，不作为登录或入场凭证。不同实例无法用这个值关联同一人。
export function commitScope(instance: string, user: string, admission: string) {
  return createHash("sha256")
    .update(JSON.stringify([instance, user, admission]))
    .digest("hex");
}

export function checkScope(
  { actor, admissions, activityId }: Context,
  request: { expected_user_id: string; commit_scope: string },
) {
  const user = actor.userId;
  const admission = admissions.get(user);
  if (
    !admission ||
    request.expected_user_id.toLowerCase() !== user ||
    request.commit_scope !== commitScope(activityId, user, admission)
  )
    throw new AppError("forbidden", "登录账号或入场记录已变化，请刷新后重新填写");
}
