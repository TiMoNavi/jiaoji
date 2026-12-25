/** 单进程部署时，别的模块要的账号能力直接读同一个库。 */
import type { Db } from "@jiaoji/db";
import { createIdentityApi } from "@jiaoji/identity/account/public";
import { cardReader, identityDirectory } from "@jiaoji/server";

export { createIdentityApi };
export const localCards = (db: Db) => cardReader(createIdentityApi(db));
export const localDirectory = (db: Db) => identityDirectory(createIdentityApi(db));
