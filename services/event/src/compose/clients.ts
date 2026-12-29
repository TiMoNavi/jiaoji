import type { Db } from "@jiaoji/db";
import { IDENTITY_INTERNAL, ONBOARDING_INTERNAL, FILE_INTERNAL } from "@jiaoji/schema";
import { internalClient, type RateLimiter, type ServiceAuth } from "@jiaoji/service-kit";
import { cardReader, remoteSession, type ObjectStore } from "@jiaoji/server";
import type { createDrafterFromEnv } from "../index";

export interface EventServiceOptions extends ServiceAuth {
  db: Db;
  origin: string;
  identityUrl: string;
  fileUrl: string;
  objects?: ObjectStore;
  drafter?: ReturnType<typeof createDrafterFromEnv>;
  drafts?: RateLimiter;
  attempts?: RateLimiter;
  clock?: () => Date;
  introductionWindowMs?: number;
  fetch?: typeof fetch;
}

export function clients(options: EventServiceOptions) {
  const { identityUrl, token, fetch } = options;
  const at = (url: string) => ({ url, token, fetch });
  const identity = internalClient("identity", IDENTITY_INTERNAL, at(identityUrl));
  return {
    identity,
    session: remoteSession(identity),
    cards: cardReader(identity),
    onboarding: internalClient("onboarding", ONBOARDING_INTERNAL, at(identityUrl)),
    files: internalClient("file", FILE_INTERNAL, at(options.fileUrl)),
  };
}
export type Clients = ReturnType<typeof clients>;
