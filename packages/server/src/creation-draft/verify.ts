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
const professional =
  /(?:\p{L}(?:工程师|设计师|摄影师|教练|顾问)|\p{L}师(?:的|教|讲|说|谈|聊|带|分享|示范|解读|课堂|课程)|\p{L}教(?:你|您|大家))/u;
const speaker =
  /(?:主讲|领讲|开讲|讲者|讲解[者员]|(?:宣讲|演讲|发言|主理|发起|策划)(?:人|者|员)|分享者|主持|领衔|嘉宾|特邀|受邀|亲授|亲临|坐镇)/u;
const institution = /(?:大学(?!生)|学院|研究院|研究所|基金会|协会|委员会|出版社|公司|集团)/u;
const endorsement =
  /(?:主办|承办|协办|联办|赞助|冠名|出品|背书|联名|鸣谢|认证|授权|官方|合作伙伴|支持(?:单位|机构|方)|(?:独家|特别|技术|学术|战略|友情|工作室|实验室|\p{L}力|全程|倾情)支持|\p{L}{3}支持(?=[、，,。!！]|$))/u;
const collaboration =
  /(?:联合|共同|携手)(?:发起|举办|制作|呈现|推出|打造|策划|筹办|筹备|组织|创办|创作|研发|开发|设计|支持)/u;
const englishAttribution =
  /\b(?:dr|prof|professor|phd|speaker|keynote|university|institute|foundation|(?:hosted|presented|supported|powered)\s+by)\b/iu;

const chineseWords = new Intl.Segmenter("zh", { granularity: "word" });
const speakerRole = /(?:分[\s·—-]*享|讲[\s·—-]*解)[\s·—-]*人/gu;
function namesSpeaker(text: string) {
  return text.split(/[、,]/u).some((term) => {
    for (const match of term.matchAll(speakerRole)) {
      const end = match.index + match[0].length;
      // 先认“分享人 + 分隔符”和“主题 + 分享人”，避免分词把角色末字和姓氏合成一个词。
      if (/[\s·—-]/u.test(term[end] ?? "")) return true;
      if (!/^(?:一起|一同|共同)?$/u.test(term.slice(0, match.index).trim())) return true;
      // 动词开头才需要区分“分享人”和“分享 人像摄影”。只看首词，部分词典会拆开“人机”。
      const subject = term.slice(end - 1, end + 7);
      if (subject.startsWith("人机")) continue;
      if (chineseWords.segment(subject).containing(0)?.segment === "人") return true;
    }
    return false;
  });
}

// 只有名称、短标签可用名词短语；一句话、正文等不能凭字段长度或开头一个动词放行。
const predicate =
  /(?:正在|目前|已经|遍布|投入|使用|覆盖|入驻|签约|销售|销量|用户量|客户|合作方|研发了|做出|拥有|来自|坐落|位于|取得|验证|得到|达到|超过|拿下|售罄|配套|包食|包住|成果|承办|授课|讲授|指导|限时|仅限|全国|全球|他人|团队成员|了|在用|active|currently|customers?|inuse)/iu;
const phrase = /^[\p{L}·—-]{1,24}$/u;
const invitation =
  /^(?:(?:欢迎|邀请|期待)(?:大家|你|您)?(?:前来|来|一起|一同|共同)?(?:参加|参与|交流|讨论|体验|分享|加入|见面|来玩)|(?:一起|一同|共同)?(?:交流|体验|探索|分享|讲解(?=人)|讨论|学习)[\p{L}]{1,10})(?:吧|呀)?[。！!]?$/u;
const intention =
  /^用(?!户|量|于|过)[\p{L}]{1,6}(?:提示|探索|表达|描绘|讲述|呈现)[\p{L}]{1,6}[。！!]?$/u;

function supportedCopy(field: DraftFieldSpec, value: string) {
  const normalized = value.normalize("NFKC").replace(/\p{Cf}/gu, "");
  const compact = normalized.replace(/\s+/gu, "");
  // 名称中的连接号不能隔开头衔，仍保留标签之间的分隔符，避免跨词误判。
  const words = compact.replace(/[·—-]/gu, "");
  if (
    [personalTitle, professional, speaker, institution, endorsement, collaboration].some((test) =>
      test.test(words),
    ) ||
    namesSpeaker(normalized) ||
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

const conditional = /(?:如果|假如|倘若|要是|除非|只有|若能|若是|若有)/u;
const unresolved =
  /(?:不|未|没|是否|能否|可否|会否|拒绝|禁止|取消|暂停|暂缓|撤销|排除|放弃|无法|别用|别叫|别写|别提|暂定|再定|再说|备选|候选|可能|也许|或许|考虑|(?:待|需要?)(?:议|定|确认|确定|敲定|决定|商量|讨论|核实|审批))/u;
const pendingAction =
  /^(?:还|尚|暂时?|仍|有|先|目前|已经?)*(?:(?:待|需要?|没(?:有)?|未|不)(?:议|定|确认|确定|决定|敲定|商量|讨论|核实|审批|想好)|暂定|再定|再说|取消|暂停|暂缓|撤销|放弃|(?:只是?|是)?(?:备选|候选))了?$/u;

// “名称待定”修饰相邻的候选名。“讲者名字未定”有自己的主语，不能一并否定。
function pendingClause(clause: string) {
  const subject =
    /^(?:这|那|该)?(?:个|份)?(?:(?:活动|项目|团队|队伍?)?(?:名[字称]?|标题|题目|主题|叫法|说法|标签|关键词)|活动|项目|团队|队伍)(?:我们?)?/u;
  const action = clause.replace(subject, "");
  // 只接受独立的撤回动作，不能带上另一件事的主语或宾语。
  const withdrawn =
    /^(?:请|先|暂时?|目前|已经?|仍|还|尚|决定)*(?:不(?:要|能|再|可|可以|允许|考虑|打算|想|准)?|未|没(?:有)?|无法|禁止|拒绝|别|勿)(?:再)?(?:用|使用|采用|叫|写|提|办|举办|采纳|选定|确定)了?$/u;
  return pendingAction.test(action) || withdrawn.test(action);
}

// 名称和标签允许借用口述里的主题词。只检查这些词所在的分句及相连的条件，
// 以免“想办纸桥工坊，还没确认讲者”把已经确定的名称一并挡掉。
function lostQualification(source: string, terms: string[]) {
  const sentences = source.normalize("NFKC").match(/[^。!?;]+[。!?;]?/gu) ?? [];
  return sentences.some((sentence) => {
    const clauses = sentence.split(",").map(comparison);
    return clauses.some((clause, index) =>
      terms.some((term) => {
        const start = clause.indexOf(term);
        if (start < 0) return false;
        const context = [clause.slice(0, start), clause.slice(start + term.length)];
        const previous = clauses[index - 1] ?? "";
        return (
          context.some((part) => unresolved.test(part) || conditional.test(part)) ||
          conditional.test(previous) ||
          pendingClause(previous) ||
          pendingClause(clauses[index + 1] ?? "") ||
          (index === clauses.length - 1 && sentence.endsWith("?"))
        );
      }),
    );
  });
}

export function privateStatement(source: string) {
  return privateText.test(comparison(source));
}

/** 结构化表单只接受原话中的确定陈述。复用文案核对的条件、撤回和隐私判断。 */
export function confirmedStatement(source: string, value: string) {
  const term = comparison(value);
  const sentences = source.split(/[。；;！!\r\n]+/u).map(comparison);
  return (
    Boolean(term) &&
    source.includes(value) &&
    !privateStatement(source) &&
    !conditional.test(comparison(source)) &&
    !unresolved.test(term) &&
    !sentences.some((line, i) => line.endsWith(term) && pendingClause(sentences[i + 1] ?? "")) &&
    !lostQualification(source, [term])
  );
}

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
  if (field.control === "tags" || (field.required && field.control === "line")) {
    const terms = field.control === "tags" ? value.split(/[、，,]/u).map(comparison) : [candidate];
    return lostQualification(source, terms);
  }
  return !field.required && original.includes(candidate);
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
  if (policy === "manual" || policy === "select") return;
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
