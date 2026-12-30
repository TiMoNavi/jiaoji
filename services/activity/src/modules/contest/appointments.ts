import type { ContestConfig } from "@jiaoji/schema";
import { AppError } from "@jiaoji/server";
import type { ContestState } from "./results";
import type { Row } from "../../service/types";

type Admissions = ReadonlyMap<string, string>;

export function appointed(
  id: string,
  state: Pick<ContestState, "judgeAdmissions"> | undefined,
  admissions: Admissions,
) {
  const assigned = state?.judgeAdmissions?.[id];
  return assigned !== undefined && assigned === admissions.get(id);
}

/** 旧比赛没有入场标识，或成员重新入场时，必须由管理者重新指定。 */
export function currentAppointments(row: Row, admissions: Admissions): Row {
  const config = row.config as ContestConfig;
  const judges = config.judges.filter((id) => appointed(id, row.state as ContestState, admissions));
  const expired = config.judges.length - judges.length;
  if (!expired) return row;
  // 离场会改变可见名单。旧表单不能在改标题时顺带重新任命已失效的评委。
  return { ...row, config: { ...config, judges }, version: row.version + expired };
}

/** 入场标识只从本场的报名服务读取，永不接收客户端传入的标识。 */
export function bindState(state: ContestState, config: ContestConfig, admissions: Admissions) {
  const judgeAdmissions: Record<string, string> = {};
  const scores: ContestState["scores"] = {};
  for (const id of config.judges) {
    const admission = admissions.get(id);
    if (!admission) {
      throw new AppError("validation_failed", "只能指定已入场的评委，请刷新成员名单后重试");
    }
    judgeAdmissions[id] = admission;
    if (state.judgeAdmissions?.[id] === admission && state.scores[id]) {
      scores[id] = state.scores[id];
    }
  }
  // 新一轮任命不继承原有分数，但首次评分后仍然锁定评分项。
  const criteriaLocked = state.criteriaLocked || Object.keys(state.scores).length > 0;
  return { ...state, judgeAdmissions, scores, criteriaLocked };
}
