/** 初步资料（onboarding）的内部接口。 */
import { z } from "zod";
import { Uuid } from "../common";
import { method, query } from "./common";

const Onboarding = z.object({
  name: z.string(),
  role: z.string(),
  skills: z.array(z.string()),
  interests: z.array(z.string()),
  material: z.string(),
});

const StoredOnboarding = z.object({ profile: z.unknown(), updated_at: z.string().nullable() });

export const ONBOARDING_INTERNAL = {
  onboarding: query(z.object({ user_id: Uuid }), StoredOnboarding),
  saveOnboarding: method(z.object({ user_id: Uuid, data: Onboarding }), StoredOnboarding),
};
