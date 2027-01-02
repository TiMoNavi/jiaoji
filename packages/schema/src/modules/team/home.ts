import { z } from "zod";
const count = z.int().nonnegative();
export default {
  joined: z.boolean().optional(),
  /** 仅代表本队招募条件。点开时仍需复核入场、画像与招募。 */
  can_find_teammates: z.boolean().optional(),
  applied: count.optional(),
  remaining: count.optional(),
};
