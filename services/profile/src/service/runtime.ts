import type { Db } from "@jiaoji/db";
import type { ServiceOptions } from "./types";
import type { InterviewEvent } from "./event";

export function profileRuntime(db: Db, options: ServiceOptions) {
  const materials = options.materials;
  const clock = options.clock ?? (() => new Date());
  // 名片一律在事务外取：事务占着连接时不去问别的服务
  const identity = options.identity;
  return { db, options, materials, clock, identity };
}

export type ProfileRuntime = ReturnType<typeof profileRuntime> & { selection?: InterviewEvent };
