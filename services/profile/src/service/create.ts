import type { Db } from "@jiaoji/db";
import type { ServiceOptions } from "./types";
import { saveRegistration } from "./registration";
import { readFirstStep } from "./first-step/read";
import { saveFirstStep } from "./first-step/write";
import { profileRuntime, type ProfileRuntime } from "./runtime";
import { selectRuntime } from "./lens";
import { propose } from "./proposals/apply";
import { confirm, pick, reject, userEdit } from "./owner-actions";
import { addCard, bindEvent, factsDigest, markContactOpened } from "./session";
import { setStage } from "./interview";
import { context, digest } from "./interview-query";
import { view } from "./draft-view";
import { publish } from "./publish";
import { published } from "./publication-read";
import { conversationReader, validateWrites } from "./conversation";
import { stageIndex } from "../model";

function operations(runtime: ProfileRuntime) {
  return {
    saveRegistration: saveRegistration.bind(null, runtime),
    readFirstStep: readFirstStep.bind(null, runtime),
    saveFirstStep: saveFirstStep.bind(null, runtime),
    propose: propose.bind(null, runtime),
    pick: pick.bind(null, runtime),
    confirm: confirm.bind(null, runtime),
    reject: reject.bind(null, runtime),
    userEdit: userEdit.bind(null, runtime),
    addCard: addCard.bind(null, runtime),
    factsDigest: factsDigest.bind(null, runtime),
    setStage: setStage.bind(null, runtime),
    markContactOpened: markContactOpened.bind(null, runtime),
    context: context.bind(null, runtime),
    digest: digest.bind(null, runtime),
    view: view.bind(null, runtime),
    publish: publish.bind(null, runtime),
    published: published.bind(null, runtime),
    bindEvent: bindEvent.bind(null, runtime),
    validateWrites,
    conversationReader: conversationReader.bind(null, runtime),
    stageIndex,
  };
}

export function createProfileService(db: Db, options: ServiceOptions) {
  const runtime = profileRuntime(db, options);
  return {
    ...operations(runtime),
    forEvent: async (userId: string, eventId?: string) =>
      operations(await selectRuntime(runtime, userId, eventId)),
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
