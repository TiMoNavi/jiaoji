import { z } from "zod";
const count = z.int().nonnegative();
export default {
  favorites: count.optional(),
  total: count.optional(),
  conflicts: count.optional(),
};
