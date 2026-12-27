import type { Job, MaterialIdentity } from "./types";
import type { Db } from "@jiaoji/db";
import type { MaterialStorage } from "../files";
import type { DescribePhoto, MaterialParser } from "../parser";
import type { createLinkReader } from "../links";

export type MaterialDependencies = {
  identity: MaterialIdentity;
  db: Db;
  storage: MaterialStorage;
  enqueue: (job: Job) => Promise<unknown>;
  parser?: MaterialParser;
  describePhoto?: DescribePhoto;
  /** 仅独立审核器支持，普通读图服务不能作放行依据。 */
  reviewPhoto?: DescribePhoto;
  readLink?: ReturnType<typeof createLinkReader>;
  redactionKey?: Buffer;
  profileURL?: string;
  githubIdentity?: (userId: string) => Promise<string | null>;
};

export function createMaterialRuntime(deps: MaterialDependencies) {
  const { db, storage } = deps;
  const identity = deps.identity;
  return { deps, db, storage, identity };
}

export type MaterialRuntime = ReturnType<typeof createMaterialRuntime>;
