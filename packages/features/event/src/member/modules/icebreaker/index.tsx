import { lazy } from "react";
import { slotFor } from "../../entries";
import type { MemberEntry } from "../../entries";
const Questions = lazy(async () => ({
  default: (await import("../../../icebreaker")).IcebreakerPanel,
}));
export default {
  Page: ({ onClose, instanceId, home }) => (
    <Questions
      title={instanceId && home ? slotFor(home, "icebreaker", instanceId)?.label : undefined}
      onClose={onClose}
    />
  ),
  dialog: true,
  legacy: (home) =>
    [home.main.button, ...home.main.steps].some((item) => item.target === "icebreaker"),
} satisfies MemberEntry;
