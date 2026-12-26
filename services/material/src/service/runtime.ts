import type { Job, MaterialIdentity } from "./types";
import type { Db } from "@jiaoji/db";
import type { MaterialStorage } from "../files";
import type { DescribePhoto, MaterialParser } from "../parser";
import type { createLinkReader } from "../links";

export function createMaterialRuntime(deps: {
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
  const { db, storage } = deps;
  const identity = deps.identity;
  return { deps, db, storage, identity };
}

export type MaterialRuntime = ReturnType<typeof createMaterialRuntime>;
