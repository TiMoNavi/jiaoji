import type { ProfileData } from "@jiaoji/schema";
import { UNNAMED_OWNER } from "../context";
import { buildPageModel, type PageModel } from "../model";
import type { AmberData } from "./types";
import {
  DEFAULT_AMBER_OPTIONS,
  type AdapterContext,
  type AdapterState,
  type AmberOptions,
} from "./adapter/shared";
import { addIntroduction } from "./adapter/introduction";
import { addTopics } from "./adapter/topics";
import { addWorkHistory, addFeaturedProject } from "./adapter/work";
import { addSmallLists, addOffers } from "./adapter/lists";
import { addFurtherDetails } from "./adapter/details";
import { markDrafts } from "./adapter/drafts";

export {
  DEFAULT_AMBER_OPTIONS,
  amberIcon,
  type AdapterContext,
  type AmberOptions,
} from "./adapter/shared";

export function toAmberData(
  profile: ProfileData,
  ctx: AdapterContext,
  options: Partial<AmberOptions> = {},
  model: PageModel = buildPageModel(profile),
): AmberData {
  const resolvedOptions: AmberOptions = {
    ...DEFAULT_AMBER_OPTIONS,
    ...options,
    titles: { ...DEFAULT_AMBER_OPTIONS.titles, ...options.titles },
  };
  const name = profile.owner.displayName === UNNAMED_OWNER ? "" : profile.owner.displayName;
  const data: AmberData = { name, avatarUrls: resolvedOptions.avatarUrls };
  const state: AdapterState = {
    profile,
    context: ctx,
    model,
    options: resolvedOptions,
    data,
    lists: [],
  };
  addIntroduction(state);
  addTopics(state);
  addWorkHistory(state);
  addSmallLists(state);
  addFeaturedProject(state);
  addOffers(state);
  if (state.lists.length) data.lists = state.lists;
  addFurtherDetails(state);
  if (model.ownerView) markDrafts(model, data);
  return data;
}
