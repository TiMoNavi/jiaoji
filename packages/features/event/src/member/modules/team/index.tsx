import type { MemberEntry } from "../../entries";
export default {
  poster: true,
  exitAfterClosure: true,
  report: { kind: "team", label: "队伍招募" },
  recommendation: ["帮队伍找缺的人", "找队友"],
  notice: {
    param: "target",
    hints: { team_request: "去队伍查看入队申请", team_result: "去组队查看申请结果" },
  },
} satisfies MemberEntry;
