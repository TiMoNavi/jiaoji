import { z } from "zod";
const count = z.int().nonnegative();
export default { done: count.optional(), total: count.optional() };
