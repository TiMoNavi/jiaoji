import type { ResourceKind } from "@jiaoji/schema";
import type { EvidenceFact } from "./types";

/** 参观过、用过、申请过，均不能单独证明本人可以调动这项资源。 */
const supplies: Partial<Record<ResourceKind, RegExp>> = {
  equipment:
    /(?:可以?|能|愿意|支持).{0,8}(?:出借|借出|借给|提供|预约|安排|租|开放|共享)|可借用|可外借|供.{0,8}(?:使用|租用|借用)/u,
  funding: /(?:可(?:以)?|愿意|能|计划).{0,8}(?:赞助|资助|投资|出资|提供资金)/u,
  network: /(?:能|可以?|愿意|负责).{0,8}(?:对接|引荐|介绍|牵线|转介)/u,
  data: /(?:可(?:以)?|能|愿意|负责).{0,8}(?:共享|提供|开放|分享|分发)|已公开.{0,12}(?:数据|样本)/u,
  job: /正在招聘|开放招聘|提供岗位|提供职位|招募|可内推|招聘中|岗位空缺/u,
  time: /有空|可用时间|能到|有时间|可参加|可帮忙|可以来|能抽出/u,
};

function requiredResource(text: string, category: ResourceKind | null) {
  if (
    /借用|借给|借一|想借|求借|^借|预约|安排.{0,12}(?:参观|参访)|(?:场地|器材|设备)(?:支持|租用)/u.test(
      text,
    )
  )
    return "equipment";
  if (/求职|找.{0,8}岗位|找工作|求内推/u.test(text)) return "job";
  if (/求资助|拉赞助|找投资/u.test(text)) return "funding";
  if (/引荐|介绍认识|牵线/u.test(text)) return "network";
  return category;
}

const passive =
  /参加过|旁听过|听说过|参观过|参访过|去过|看过|看别人|听过|读过|学过|接触过|借过|用过|使用过|错过|跳过|略过|绕过|路过/u;
const tentative =
  /想学|想找|正在找|求助|想认识|感兴趣|希望有人|在找人|计划学习|初学|(?:是|纯|刚|我)新手|入门中|入门者/u;
const negative =
  /不会|不懂|不擅长|不能|无法|没做过|没学过|没有.{0,6}(?:资格|经验|能力|资源)|暂不|不再|拒绝|不提供|从未|从没|尚未|并未|未曾|不曾|并非|不负责|不参与|不愿意|(?:没(?:有)?|未|不是).{0,12}(?:过|负责|参与|提供|做的|我|本人)/u;
const restricted =
  /(?:不|禁止|谢绝|不可|不得)(?:对外|再)?(?:借|外借|出借|出租|外租|开放|共享|提供)|仅限|只限|限于|限本|(?:仅|只)(?:提供给|借给|租给|供|给|向|对|接受|允许)|如果|除非|前提|须先|需先|需经|经批准|审批后/u;
const uncertain =
  /不确定|不一定|未必|未定|待定|没定|没确定|也许|或许|可能(?:会|还|需|可|能|提供|帮|借)|在(?:协商|商量|商议|确认)|(?:协商|商量|商议|确认)中|(?:需|要|待)(?:另行|再)?(?:协商|商量|商议|确认|批准)|另谈/u;
const prerequisite =
  /(?:^|[。！；，;,\n])\s*(?:必须|务必|需(?!求)|须|得先|要先|条件是|押金|保证金|定金|租金|费用|收费)|[需须等经待得先要][^。！；，;,\n]{0,16}(?:同意|许可|审核|审批|批准|授权|签字|签收|签约|签署|押金|保证金)|(?:支付|缴纳|预付|收取|交).{0,6}(?:押金|保证金|定金|费用)/u;

/** 否定或限制可能另起一句。未能核实适用范围时不能只凭前面的肯定句判断。 */
export function constrainedClaim(text: string) {
  return (
    negative.test(text) || restricted.test(text) || uncertain.test(text) || prerequisite.test(text)
  );
}

// “过”也能表示错失、经过或省略，只认明确写出实作的动词。
const performed =
  /(?:[做写拍剪画录教带搭修讲调测建]|制作|实现|研发|搭建|主持|设计|完成|维护|组织|策划|编写|修复|开发|参与|调试|校准|排查|解决|优化|演示|示范|指导|讲解|培训|管理|负责|带领|协助|测试|验证|分析|研究|改进|改造|绘制|整理|记录|拍摄|录制|剪辑|编辑|采访|校对|翻译|公开|分享|发布|运营|策展|布置|安装|维修|加工|操作|跟进|对接|实施|主导)[过了]/u;
const action =
  /^(?:我|本人)?(?:曾任|已完成|已上线|已发布|已发表|有.{2,15}(?:案例|经验|样片|作品)|(?:曾负责|只?负责|独立|会|能|可以|擅长|提供|愿意).{2,})/u;

// 一段里的本人动作不能给另一段的转述背书。仅保留明确的自述、署名或场景前缀。
function attributable(part: string) {
  if (/负责.+的[\p{Script=Han}]{0,4}(?:是|姓|叫)/u.test(part)) return false;
  const verb = performed.exec(part);
  if (!verb) return !part.includes("负责") || action.test(part.trim());
  const before = part.slice(0, verb.index).trim();
  if (/^(?:我|本人)?(?:曾经|曾|此前|以前|独立|亲自)?$/u.test(before)) return true;
  if (!verb[0].endsWith("过")) return false;
  // 只认单个短场景。“在……看到某人在……”不能靠最后的地点证明本人参与。
  const scene =
    /^(?:我|本人)?在(?!.*在)(?:(?:\s+|\p{Script=Han}{2,4})[中里]|\p{Script=Han}{1,2}(?:项目|系统|平台|应用|网站|导航|导览|终端))$/u;
  return scene.test(before) || /^(?:我|本人)?(?:署名|为[\p{Script=Han}]{2,12})$/u.test(before);
}

export function independentAction(text: string) {
  const body = text.replace(/^(?:我|本人)/u, "");
  const verb = performed.exec(body);
  return (
    (verb?.index === 0 && body.length >= verb[0].length + 2) ||
    /^(?:曾?负责|已完成|独立完成).{2,}$/u.test(body)
  );
}

// 只认开头明确的本人署名。“看过这部作品”或“认识作者”不属于作品经历。
const authorship =
  /^(?:我是|本人是|作为)?(?:本场|本次)?(?:作品|项目)?《[^《》\n]{1,60}》的?(?:联合|共同)?作者(?:$|[，,、])/u;
const titles = /《[^》]*》/gu;

/** 仅明确的本人作品署名可以用书名匹配。看板项目由项目记录单独核对。 */
export function workText(text: string) {
  const by = authorship.exec(text)?.[0] ?? "";
  return by + text.slice(by.length).replace(titles, " ");
}

/** 仅供给栏里直接说给读者的承诺可省略“我可以”，其他栏目里的同一句可能只是转述。 */
export function addressedOffer(text: string) {
  return (
    /^(?:我)?帮(?:你|您|大家).{2,}/u.test(text.trim()) &&
    !/[?？]|是否|吗|没有空|没空|没法|不行|得先|前提|如果|想法|希望|设想|计划|打算|暂时|不一定|收费|的人|的伙伴|[谁哪].{0,3}(?:能|愿意|可以)/u.test(
      text,
    )
  );
}

/** 事实角色、行为和履约条件分别核验，词面接近不能绕过这些条件。 */
export function supports(
  need: string,
  category: ResourceKind | null,
  quote: string,
  offer?: ResourceKind,
  direct = false,
) {
  if (offer && category && offer !== category) return false;
  if (constrainedClaim(quote) || tentative.test(quote) || passive.test(quote)) return false;
  const work = quote.replace(titles, " ");
  if (!work.split(/[，,]/u).every(attributable)) return false;
  if (
    /导师|教练|师傅|讲师|授课|培训师|教我/u.test(need) &&
    !/教过|指导过|授课|带过|能教|可教|可以教|可以带|带教|教练|讲师/u.test(work)
  )
    return false;
  const resource = requiredResource(need, category);
  if (offer && resource && offer !== resource) return false;
  const requires = resource && supplies[resource];
  if (requires) return requires.test(work);
  return (
    performed.test(work) ||
    action.test(work) ||
    authorship.test(quote) ||
    (direct && addressedOffer(quote))
  );
}

const clockTimes = /上午|下午|中午|晚上|凌晨|早上|早晨|晚间|夜间|午后|清晨|傍晚/gu;
const weekDays = /周[一二三四五六日天]/gu;

function hourWindow(_value: string, hourText: string) {
  const hour = Number(hourText);
  if (hour < 5) return "凌晨";
  if (hour < 12) return "上午";
  if (hour < 14) return "中午";
  if (hour < 18) return "下午";
  return "晚上";
}

function windows(text: string, pattern: RegExp): string[] {
  const normalized = text
    .replace(/(?<!\d)([01]?\d|2[0-3])[:：][0-5]\d/gu, hourWindow)
    .replace(/早上|早晨|清晨/gu, "上午")
    .replace(/午后/gu, "下午")
    .replace(/晚间|夜间|傍晚/gu, "晚上")
    .replace(/星期|礼拜/gu, "周")
    .replace(/周天/gu, "周日")
    .replace(/周末/gu, "周六周日")
    .replace(/工作日/gu, "周一周二周三周四周五");
  return normalized.match(pattern) ?? [];
}

function conflicts(need: string, statement: string, pattern: RegExp) {
  const requested = windows(need, pattern);
  const available = windows(statement, pattern);
  if (!requested.length || !available.length) return false;
  const overlaps = requested.some((time) => available.includes(time));
  if (/没空|无空|不方便|不在|不能来|没时间|无法到场/u.test(statement)) return overlaps;
  return !overlaps && /仅|只有|只在|只限|有空|有时间|可以来|方便|能来|能到|可参加/u.test(statement);
}

export function incompatible(need: string, facts: readonly EvidenceFact[]) {
  if (!windows(need, clockTimes).length && !windows(need, weekDays).length) return false;
  return facts.some(({ text }) =>
    text
      .split(/[。；;\n，,]/u)
      .some((line) => conflicts(need, line, weekDays) || conflicts(need, line, clockTimes)),
  );
}
