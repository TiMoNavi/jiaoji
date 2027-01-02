import { z } from "zod";
import { Uuid } from "../../common";
import { opening } from "../../opening-window";
export const CheckinConfig = z.object({
  opens_at: opening,
  /** 分场签到时指向接入的日程里的一个环节 */
  item_id: Uuid.nullable(),
});
export type CheckinConfig = z.infer<typeof CheckinConfig>;

/** 旧补签没有记录职责，按 manual 处理，不推断操作者身份。 */
export type CheckinSource = "scan" | "owner" | "admin" | "staff" | "manual";

export interface CheckinData {
  /** 只向本人显示的本次入场核对号，不能用于校验身份或代替现场签到码。 */
  checkin_ref?: string;
  /** 本人有权看到的签到范围，不含日程资料或讲者信息。 */
  session_label?: string;
  /** 无法归入本次入场的历史记录，不计入有效签到。 */
  historical?: boolean;
  /** 本人签到时间 */
  checked_in_at: string | null;
  /** 本人的签到来源，不包含补签人资料 */
  source?: CheckinSource | null;
  /** 管理者和现场工作人员可见，by 保留扫码与补签的既有分类 */
  present?: {
    user_id: string;
    at: string;
    by: "scan" | "organizer";
    source?: CheckinSource;
    historical?: boolean;
    /** 改期后仅管理者可见，用于区分撤销原记录的对象。 */
    checkin_ref?: string;
  }[];
  expected?: number;
}

export interface CheckinCode {
  token: string;
  /** 多少秒后换一个新的 */
  refresh_in: number;
}
