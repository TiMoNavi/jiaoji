const findResponses = {
  clarify: "你想解决什么问题，或者想认识哪一类人？",
  unavailable: "这次没能核对本场人选，请稍后重新找人。",
  none: "当前范围里还没有可见且同意被推荐的画像，可以稍后再找。",
  empty: "这次没有找到合适的人选，可以换个说法，或者放宽一点条件。",
};

export type MissingPeople = keyof typeof findResponses;

// 保留缺少人选的原因，不记录上游返回的自由文本或成员资料。
export function missingPeople(
  name: string,
  output?: { ok: boolean; text: string },
): MissingPeople | undefined {
  if (name !== "match.find") return;
  if (!output?.ok) return "unavailable";
  const result = JSON.parse(output.text);
  if (result?.status === "clarify") return "clarify";
  if (result?.status === "empty") {
    if (result.matchable_profile_count === 0) return "none";
    const retry =
      typeof result.empty_reason === "string" && result.empty_reason.includes("暂时无法核对");
    return retry ? "unavailable" : "empty";
  }
  if (!result?.conclusion) return "unavailable";
}

export function noPeople(reason: MissingPeople) {
  return findResponses[reason] ?? findResponses.unavailable;
}

// 没拿到本轮图表时只放行单纯的拒绝或澄清，不能凭“无法”“请问”等词放行整段断言。
export function plainChartMessage(text: string) {
  return (
    /^(?:本场|这次|现在|我)?(?:暂时|目前|尚)?(?:暂未|未|还没|无法|不能|没有权限)(?:为你)?(?:开放|展示|生成|查看|绘制|提供)?(?:个人|全场|双方)?(?:能力|技能|对照)?图表?(?:，请稍后重试)?[。！]?$/u.test(
      text,
    ) ||
    /^(?:我已展示[一二两三四五六]位候选，)?(?:请问)?(?:你)?(?:需要我为你|想|要)?(?:查看|生成|看|展示)?哪(?:一)?(?:位|种)(?:的)?(?:个人|全场|双方)?(?:图表|图|能力图|技能图|对照图)[？?]$/u.test(
      text,
    )
  );
}

export function unverifiedCount(text: string) {
  return /[0-9零〇一二两三四五六七八九十百千]+\s*(?:人|位(?:成员|朋友|参与者)?)\s*(?:写[过了]|提[到过]|做[过了]|会|擅长|掌握|熟悉|能帮)|(?:依据|自述|做过的事|实作经历)\s*(?:有|共)?\s*[0-9零〇一二两三四五六七八九十百千]+\s*条/u.test(
    text.normalize("NFKC"),
  );
}
