import { createMaterialRuntime, type MaterialRuntime } from "./runtime";
import { avatarImage, describe, list, read } from "./read";
import { completeUpload, createUpload } from "./upload";
import { fetchLink, submitLink, verifyLink } from "./link";
import { withdraw } from "./records";
import { processMaterial } from "./processing";
import type { Job, MaterialIdentity } from "./types";
import type { Db } from "@jiaoji/db";
import type { MaterialStorage } from "../files";
import type { DescribePhoto, MaterialParser } from "../parser";
import type { createLinkReader } from "../links";

function expose(runtime: MaterialRuntime) {
  return {
    list: list.bind(null, runtime),
    read: read.bind(null, runtime),
    describe: describe.bind(null, runtime),
    avatarImage: avatarImage.bind(null, runtime),
    createUpload: createUpload.bind(null, runtime),
    completeUpload: completeUpload.bind(null, runtime),
    submitLink: submitLink.bind(null, runtime),
    fetchLink: fetchLink.bind(null, runtime),
    verifyLink: verifyLink.bind(null, runtime),
    withdraw: withdraw.bind(null, runtime),
    process: processMaterial.bind(null, runtime),
  };
}

export type MaterialService = ReturnType<typeof createMaterialService>;

export function createMaterialService(deps: {
  identity: MaterialIdentity;
  db: Db;
  storage: MaterialStorage;
  enqueue: (job: Job) => Promise<unknown>;
  parser?: MaterialParser;
  describePhoto?: DescribePhoto;
  readLink?: ReturnType<typeof createLinkReader>;
  redactionKey?: Buffer;
  profileURL?: string;
  githubIdentity?: (userId: string) => Promise<string | null>;
}) {
  return expose(createMaterialRuntime(deps));
}
