import {
  CreationDraft,
  EventKind,
  type CreationDraftField,
  type DraftDescription,
  type DraftFieldSpec,
} from "@jiaoji/schema";
import { draftReference, hasDraftContact } from "./privacy";

// 可能改变事实或归属的片段只能逐句照录；不能从“还没有上线”截出“上线”。
const quantity =
  /(?:\p{N}|[零〇一二三四五六七八九十百千万两]+(?:[%％]|个|人|名|天|年|月|日|时|点|次|位|组|元|万|成|层|楼|公里|周|秒|场|块|分|岁)|百分之|半数|免费|收费|费用|奖金|名额|限额)/u;
const arrangement =
  /(?:地点|地址|时间|截止|现场在|举行于|上午|下午|晚上|下周|周[一二三四五六日末]|(?:在|于).{1,25}(?:省|市|县|镇|村|区|街|馆|厅|楼|室|举办|集合|举行)|嘉宾|主办|赞助)/u;
const achievement =
  /(?:上线|发布|商用|落地|投产|完成|实现了|已|正式|成功|获[得奖]|提升|提高|降低|减少|增长|翻倍|盈利|营收|注册|用户量|准确率|实测|测试通过|独立|个人成果|我(?!们)|本人|launched|released|deployed|production|achieved|percent|users?)/iu;
const credit =
  /(?:负责|分工|主导|牵头|包办|独自|独立完成|贡献者|作者|归功|个人成果|我的成果|我做的|我完成|我开发|我设计|编写|担任|带领|执笔|操刀|撰写|设计者|制作人|[小老阿]\p{Script=Han}{1,2}(?:做|写|管|调|开发|设计|制作)|written by|authored|i built)/iu;
const commitment =
  /(?:提供|赠送|安排|补贴|配备|配有|食宿|住宿|餐食|包餐|餐饮|用餐|午餐|晚餐|报销|保证|承诺|颁发|证书|设有|设立|奖品|福利|门票|交通费|礼物|礼品|物料|赞助|包车|接送|includes?|provided|sponsor)/iu;

// 身份和背书可以照录本人原句。不能放进 credit，那会连本人原话也一并丢弃。
const personalTitle =
  /(?:教授|博士|硕士|院士|研究员|讲师|导师|老师|名师|专家|校长|院长|主任|创始人|总监|董事长|总经理|首席|先生|女士|(?:资深|高级|特级|注册)\p{L}{0,4}师)/u;
const speaker =
  /(?:主讲|领讲|开讲|讲者|讲解员|分享人(?!工|文|类|生|物)|分享者|演讲人|发言人|主理人|发起人|主持|领衔|嘉宾|特邀|受邀|亲授|亲临|坐镇)/u;
const institution = /(?:大学(?!生)|学院|研究院|研究所|基金会|协会|委员会|出版社|公司|集团)/u;
const endorsement =
  /(?:主办|承办|协办|联办|赞助|冠名|出品|背书|联名|鸣谢|认证|授权|官方|合作伙伴|联合(?:发起|举办|制作|呈现|推出|打造)|(?:独家|特别|技术|学术|战略|友情|工作室|实验室)支持|支持(?:单位|机构|方))/u;
const englishAttribution =
  /\b(?:dr|prof|professor|phd|speaker|keynote|university|institute|foundation|(?:hosted|presented|supported|powered)\s+by)\b/iu;

// 只有名称、短标签可用名词短语；一句话、正文等不能凭字段长度或开头一个动词放行。
const predicate =
  /(?:正在|目前|已经|遍布|投入|使用|覆盖|入驻|签约|销售|销量|用户量|客户|合作方|研发了|做出|拥有|来自|坐落|位于|取得|验证|得到|达到|超过|拿下|售罄|配套|包食|包住|成果|承办|授课|讲授|指导|限时|仅限|全国|全球|他人|团队成员|了|在用|active|currently|customers?|inuse)/iu;
const phrase = /^[\p{L}·—-]{1,24}$/u;
const invitation =
  /^(?:(?:欢迎|邀请|期待)(?:大家|你|您)?(?:前来|来|一起|一同|共同)?(?:参加|参与|交流|讨论|体验|分享|加入|见面|来玩)|(?:一起|一同|共同)?(?:交流|体验|探索|分享|讨论|学习)[\p{L}]{1,10})(?:吧|呀)?[。！!]?$/u;
const intention =
  /^用(?!户|量|于|过)[\p{L}]{1,6}(?:提示|探索|表达|描绘|讲述|呈现)[\p{L}]{1,6}[。！!]?$/u;

function supportedCopy(field: DraftFieldSpec, value: string) {
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  const compact = normalized.replace(/\s+/gu, "");
  // 名称中的连接号不能隔开头衔，仍保留标签之间的分隔符，避免跨词误判。
  const words = compact.replace(/[·—-]/gu, "");
  if (
    [personalTitle, speaker, institution, endorsement].some((test) => test.test(words)) ||
    englishAttribution.test(normalized)
  )
    return false;
  if (
    [credit, quantity, arrangement, achievement, commitment, predicate].some((test) =>
      test.test(compact),
    )
  )
    return false;
  if (field.control === "choice") return true;
  if (field.control === "tags") return compact.split(/[、，,]/u).every((term) => phrase.test(term));
  if (field.control === "line" && field.required) return phrase.test(compact);
  return invitation.test(value) || intention.test(value);
}

const privateText = /(?:私密|隐私|不公开|仅供|不要写|仅本人|口令|密码|证件|不外传)/u;
const terminal = (line: string) => line.replace(/。$/u, "").trim();

/** 只用宽松比较来拒绝截取，不用它证明原话成立。 */
const comparison = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\p{Cf}\p{P}\p{S}]+/gu, "");
function truncated(field: DraftFieldSpec, source: string, value: string) {
  const original = comparison(source);
  const candidate = comparison(value);
  if (!candidate) return true;
  if (
    /(?:不|未|拒绝|禁止|取消|暂停|无法).{0,8}(?:欢迎|参加|参与|加入|开放|邀请|报名|入场)/u.test(
      original,
    ) &&
    /(?:欢迎|参加|参与|加入|邀请|报名|入场)/u.test(candidate)
  )
    return true;
  return !field.required && field.control !== "tags" && original.includes(candidate);
}

function literal(field: DraftFieldSpec, source: string, value: string) {
  const lines = (source.match(/[^。！？!?]+[。！？!?]?/gu) ?? []).map((s) => s.trim());
  const matches = (s: string) => s === value || terminal(s) === value;
  const labelled = lines.flatMap((line) => {
    if (!line.startsWith(field.label)) return [];
    const tail = line.slice(field.label.length);
    return /^\s*[:：]/u.test(tail) ? [tail.replace(/^\s*[:：]\s*/u, "")] : [];
  });
  if (labelled.length === 1) {
    const original = labelled[0]!;
    if (matches(original)) return value;
    if (terminal(original) === terminal(value)) return terminal(original);
    // 明确填过的文案不允许模型替换；包括看似无害但截去了否定词的邀请。
    if (field.policy === "suggest" && value)
      return field.control === "text" ? original : terminal(original);
    // 已识别到截取的成分时宁可略过，不能从条件或否定句中挑出一截。
    if (value && truncated(field, original, value)) return false;
    if (field.control === "text" && (value || field.policy === "verbatim")) return original;
  }
  if (labelled.length) return false;
  if (!value) return;
  const plain = [source, ...lines].filter((s) => !/[\p{Script=Han}]{1,24}\s*[:：]/u.test(s));
  if (plain.some(matches)) return value;
  if (plain.some((s) => terminal(s) === terminal(value))) return terminal(value);
  if (truncated(field, source, value)) return false;
}

function rawText(value: unknown, field: DraftFieldSpec) {
  if (typeof value === "string") return value.trim();
  if (field.control !== "tags" || !Array.isArray(value) || value.some((v) => typeof v !== "string"))
    return "";
  return value
    .map((v: string) => v.trim())
    .filter(Boolean)
    .join("、");
}

function checked(
  field: DraftFieldSpec,
  raw: unknown,
  source: string,
): CreationDraftField | undefined {
  const { key, policy, length, control } = field;
  if (policy === "manual") return;
  const value = rawText(raw, field);
  if (control === "choice" && !EventKind.safeParse(value).success) return;
  const original = literal(field, source, value);
  if (original === false || original === "") return;
  if (original !== undefined) {
    if (
      original.length <= length &&
      draftReference(original) &&
      !credit.test(original) &&
      !privateText.test(original)
    )
      return { key, value: original, origin: "said", quote: original };
    return;
  }
  if (!value || !draftReference(value) || credit.test(value) || privateText.test(value)) return;
  if (policy === "verbatim" || value.length > length) return;
  if (!supportedCopy(field, value)) return;
  return { key, value, origin: "ai" };
}

/** 不接受模型声明的来源、原话或未注册字段。只有完整保留本人原话才标为本人说的。 */
export function verifyCreation(
  spec: DraftDescription,
  source: string,
  candidate: unknown,
  requireText: readonly string[] = [],
) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return;
  const values = candidate as Record<string, unknown>;
  if (
    requireText.some((key) => {
      const text = values[key];
      return typeof text !== "string" || !text.trim();
    })
  )
    return;
  const fields: CreationDraftField[] = [];
  for (const field of spec.fields) {
    const result = checked(field, values[field.key], source);
    if (result) fields.push(result);
    else if (field.required && field.policy === "suggest") return;
  }
  if (!fields.length || hasDraftContact(fields.map((f) => f.value).join("\n"))) return;
  return CreationDraft.parse({ id: spec.id, fields });
}
