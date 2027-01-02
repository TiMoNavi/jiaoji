import { Uuid, type TeamConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { z } from "zod";
import type { ModuleAction } from "../../framework";
import { confirmSelf, consent, posterChange } from "../../team/credits";
import { ended, get, put, type State } from "../../team/state";

const input = consent.extend({ team_id: Uuid });
export const poster: ModuleAction<TeamConfig, State> = {
  input,
  roles: ["organizer", "member"],
  whenClosed: "nobody",
  afterEnd: false,
  mayWithdraw: (value) => input.safeParse(value).data?.consent === false,
  checkAvailability(context, request: z.infer<typeof input>) {
    const team = get(context.state, request.team_id);
    confirmSelf(context, team, request.expected_user_id);
    if (request.consent && ended(context))
      throw new AppError("conflict", "组队已经截止，只能撤回海报授权");
  },
  apply(context, request: z.infer<typeof input>) {
    const team = get(context.state, request.team_id);
    const posterAdmissions = posterChange(context, team, request);
    return put(context.state, request.team_id, { ...team, posterAdmissions });
  },
};
