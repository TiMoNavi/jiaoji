import { z } from "zod";
import { Uuid } from "./common";

/** 三屏只给自己的新草稿第一次写报名资料。账号和请求号还要在锁内与原场核对。 */
export const InitialSetup = z.strictObject({ expected_user_id: Uuid, request_id: Uuid });
export type InitialSetup = z.infer<typeof InitialSetup>;

/** 名单回执只核对本次写入，不用于认领或入场。无名单和无问卷也要明确检查。 */
export const ExpectedRegistration = z.strictObject({
  form_version: z.int32().nonnegative(),
  roster_receipt: Uuid.nullable(),
});
export type ExpectedRegistration = z.infer<typeof ExpectedRegistration>;
