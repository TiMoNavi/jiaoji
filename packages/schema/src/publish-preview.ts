import type { z } from "zod";
import { EventInfo, JoinPolicy } from "./event";
import { ExpectedRegistration, InitialSetup } from "./initial-setup";
import { EventTemplateId } from "./phase-guide";

/** 三屏发布前核对预览。沿用后台直接发布时无需重传。 */
export const PublishPreview = InitialSetup.extend({
  template_id: EventTemplateId,
  join_policy: JoinPolicy,
  info: EventInfo.strict(),
  registration: ExpectedRegistration,
}).refine(({ join_policy, registration }) => {
  const { form_version, roster_receipt } = registration;
  return (
    (join_policy === "roster") === Boolean(roster_receipt) &&
    (form_version === 0 || join_policy === "approval")
  );
}, "报名资料与预览不一致，请回到原活动核对");
export type PublishPreview = z.infer<typeof PublishPreview>;
