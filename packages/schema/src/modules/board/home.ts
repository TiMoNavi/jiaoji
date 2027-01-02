import { Uuid } from "../../common";
import { z } from "zod";
export default {
  team_activity_id: Uuid.optional(),
  submitted: z.boolean().optional(),
  by_team: z.boolean().optional(),
};
