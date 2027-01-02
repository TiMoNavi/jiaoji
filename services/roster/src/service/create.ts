import { createRosterRuntime, type RosterRuntime } from "./runtime";
import { bindFormRoutes } from "../forms/routes";
import { configure } from "./settings";
import { importRoster, preview } from "./importing";
import { overview } from "./overview";
import { approve, reject } from "./applications";
import { credentials, destroy } from "./credentials";
import { claim, confirm, lookup, mine, sweep } from "./claim";
import type { Db } from "@jiaoji/db";
import type { RosterDeps } from "./types";

function expose(runtime: RosterRuntime) {
  return {
    registerForms: bindFormRoutes(runtime),
    configure: configure.bind(null, runtime),
    overview: overview.bind(null, runtime),
    preview: preview.bind(null, runtime),
    import: importRoster.bind(null, runtime),
    credentials: credentials.bind(null, runtime),
    approve: approve.bind(null, runtime),
    reject: reject.bind(null, runtime),
    destroy: destroy.bind(null, runtime),
    lookup: lookup.bind(null, runtime),
    claim: claim.bind(null, runtime),
    mine: mine.bind(null, runtime),
    confirm: confirm.bind(null, runtime),
    sweep: sweep.bind(null, runtime),
  };
}

export type RosterService = ReturnType<typeof createRosterService>;

export function createRosterService(
  db: Db,
  { events, signups, identity, onboarding, attempts, clock = () => new Date() }: RosterDeps,
) {
  return expose(
    createRosterRuntime(db, { events, signups, identity, onboarding, attempts, clock }),
  );
}
