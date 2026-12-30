import { blockDefinition } from "@jiaoji/schema";
import type { HomeEntry } from "../../entry";
export default {
  fallback(slots) {
    const linked = blockDefinition("album").integration?.dependsOn;
    if (linked && slots.some(({ value }) => value.kind === linked && value.status === "available"))
      return { label: "看总结", target: linked };
  },
} satisfies HomeEntry;
