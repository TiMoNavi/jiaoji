/**
 * 共用的列类型与枚举。枚举取值来自 @jiaoji/schema，保证数据库与契约一致。
 */
import { AUDIENCES, CONTACT_AUDIENCES } from "@jiaoji/schema";
import { customType, pgEnum } from "drizzle-orm/pg-core";

/** 需要 citext 扩展（迁移开头创建） */
export const citext = customType<{ data: string }>({
  dataType() {
    return "citext";
  },
});

export const bytea = customType<{ data: Uint8Array; driverData: Uint8Array }>({
  dataType() {
    return "bytea";
  },
});

export const audienceEnum = pgEnum("audience", AUDIENCES);
export const contactAudienceEnum = pgEnum("contact_audience", CONTACT_AUDIENCES);
