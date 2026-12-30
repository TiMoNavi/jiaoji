import { lazy } from "react";
import type { MemberEntry } from "../../entries";
const Questions = lazy(async () => ({
  default: (await import("../../../icebreaker")).IcebreakerPanel,
}));
export default {
  Page: ({ onClose }) => <Questions onClose={onClose} />,
  dialog: true,
  legacy: (home) =>
    [home.main.button, ...home.main.steps].some((item) => item.target === "icebreaker"),
} satisfies MemberEntry;
