import { createActivityRuntime, type ActivityRuntime } from "./runtime";
import {
  fileComplete,
  fileDownload,
  fileLink,
  fileList,
  fileRemove,
  fileStart,
} from "./attachments";
import { list, query, report } from "./read";
import { create, remove, update } from "./manage";
import { act } from "./action";
import type { Db } from "@jiaoji/db";
import type { CardReader } from "@jiaoji/server";
import type { ActivityEvents, ActivityFiles, ActivitySignups } from "./types";

function expose(runtime: ActivityRuntime) {
  return {
    fileList: fileList.bind(null, runtime),
    fileStart: fileStart.bind(null, runtime),
    fileComplete: fileComplete.bind(null, runtime),
    fileDownload: fileDownload.bind(null, runtime),
    fileLink: fileLink.bind(null, runtime),
    fileRemove: fileRemove.bind(null, runtime),
    list: list.bind(null, runtime),
    report: report.bind(null, runtime),
    create: create.bind(null, runtime),
    update: update.bind(null, runtime),
    remove: remove.bind(null, runtime),
    act: act.bind(null, runtime),
    query: query.bind(null, runtime),
  };
}

export function createActivityService(
  db: Db,
  clock: () => Date,
  cards: CardReader,
  signups: ActivitySignups,
  events: ActivityEvents,
  files?: ActivityFiles,
) {
  return expose(createActivityRuntime(db, clock, cards, signups, events, files));
}
