import { z } from "zod";
const count = z.int().nonnegative();
export default {
  voted: count.optional(),
  remaining: count.optional(),
  judged: count.optional(),
  is_judge: z.boolean().optional(),
  published: z.boolean().optional(),
};
