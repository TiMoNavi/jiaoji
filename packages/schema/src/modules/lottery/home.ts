import { z } from "zod";
export default {
  eligible: z.boolean().optional(),
  won: z.boolean().optional(),
  reasons: z.array(z.string()).optional(),
};
