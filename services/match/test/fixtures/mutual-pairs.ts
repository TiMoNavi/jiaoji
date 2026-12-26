/** docs/product/pairs.md 的人工答案。评分时只把 pairInput 构造出的双方资料传给被测方。 */
import type { MemberNeed, ProfileCandidate, ResourceKind } from "@jiaoji/schema";

export type ExpectedMatch = "mutual" | "help" | "unmatched" | "ineligible";
export interface FixturePerson {
  name: string;
  fact: string;
  need?: string;
  role?: ProfileCandidate["rank"][number]["role"];
  category?: ResourceKind;
  privateNeed?: boolean;
  unavailable?: "draft" | "withdrawn" | "removed";
  previousNeed?: MemberNeed["text"];
}

export interface PairCase {
  number: number;
  viewer: FixturePerson;
  candidate: FixturePerson;
  expected: ExpectedMatch;
  why: string;
  /** 原始披露中足以支持判断的片段，和模型引用分开核验。 */
  proof?: { candidate: string; viewer?: string };
}

export const mutualPairs: readonly PairCase[] = [
  {
    number: 1,
    viewer: { name: "林禾", fact: "为校园导览绘制过分层路线图", need: "校准室内定位" },
    candidate: {
      name: "乔木",
      fact: "在《拐角导航》中调试过室内定位漂移",
      need: "把误差记录画成路线图",
    },
    expected: "mutual",
    why: "定位调试和路线绘制分别有实作记录。",
    proof: { candidate: "室内定位", viewer: "路线图" },
  },
  {
    number: 2,
    viewer: { name: "周行", fact: "做过产品演示", need: "离线缓存方案" },
    candidate: { name: "陆寻", fact: "实现过断网续传和本地缓存恢复" },
    expected: "help",
    why: "恢复步骤可以参考，不能推断对方也需要讲解。",
    proof: { candidate: "断网续传" },
  },
  {
    number: 3,
    viewer: { name: "简乐", fact: "制作过移动端动画", need: "硬件调试" },
    candidate: {
      name: "孟青",
      fact: "做过舞台声音设计",
      need: "找场地支持",
      category: "equipment",
    },
    expected: "unmatched",
    why: "双方技能不同，均未提供另一方要的帮助。",
  },
  {
    number: 4,
    viewer: { name: "方晴", fact: "提交过作品", need: "网页开发", unavailable: "draft" },
    candidate: { name: "杜原", fact: "开发过网页项目", need: "作品演示" },
    expected: "ineligible",
    why: "快填和交作品不能代替发布。",
  },
  {
    number: 5,
    viewer: { name: "贺雨", fact: "校对过字幕时间轴", need: "剪短迎新片" },
    candidate: { name: "白露", fact: "剪辑过社团短片", need: "找字幕校对" },
    expected: "mutual",
    why: "剪辑样片和校对稿分别支持两个方向。",
    proof: { candidate: "剪辑", viewer: "字幕" },
  },
  {
    number: 6,
    viewer: {
      name: "宋南",
      fact: "能用纸模型制作立体教具",
      role: "offer",
      need: "体验课需要讲解台词",
    },
    candidate: { name: "栗子", fact: "写过科普讲稿", need: "体验课缺立体教具" },
    expected: "mutual",
    why: "体验课可以同时用到纸教具和讲稿。",
    proof: { candidate: "讲稿", viewer: "纸模型" },
  },
  {
    number: 7,
    viewer: {
      name: "祝杉",
      fact: "喜欢摄影",
      role: "interest",
      need: "借一台相机拍合照",
      category: "equipment",
    },
    candidate: {
      name: "关谷",
      fact: "摄影是我的爱好",
      role: "interest",
      need: "想借相机",
      category: "equipment",
    },
    expected: "unmatched",
    why: "两人都想借相机，摄影兴趣不能证明有设备可借。",
  },
  {
    number: 8,
    viewer: { name: "小溪", fact: "第一次参加答辩", need: "模拟答辩排练" },
    candidate: { name: "阿满", fact: "做过模拟答辩", unavailable: "withdrawn" },
    expected: "ineligible",
    why: "对方已撤回发布版。",
  },
  {
    number: 9,
    viewer: { name: "钱朔", fact: "整理过口述史录音的转写规范", need: "想设计访谈提纲" },
    candidate: { name: "夏远", fact: "为田野访谈写过提纲", need: "校对录音转写规范" },
    expected: "mutual",
    why: "访谈提纲和转写规范各自有明确成果。",
    proof: { candidate: "田野访谈", viewer: "转写规范" },
  },
  {
    number: 10,
    viewer: { name: "闻予", fact: "整理过实验记录流程", need: "可复现的图表脚本" },
    candidate: {
      name: "许舟",
      fact: "公开过一套制图脚本，包含坐标和图例",
      need: "寻找实验记录流程的建议",
      privateNeed: true,
    },
    expected: "help",
    why: "制图脚本已公开，反向需要不允许提及。",
    proof: { candidate: "制图脚本" },
  },
  {
    number: 11,
    viewer: { name: "宁恬", fact: "整理过会议日程", need: "上午核对同传" },
    candidate: { name: "安宁", fact: "做过同传，今天只有下午有空" },
    expected: "unmatched",
    why: "有经验但本人明示的时间与需要冲突。",
  },
  {
    number: 12,
    viewer: { name: "柳清", fact: "做过资料归档", need: "学海报排版" },
    candidate: { name: "徐川", fact: "制作过学术海报的版式样张", previousNeed: "找资料归档助手" },
    expected: "help",
    why: "过往活动的需要不带入本场。",
    proof: { candidate: "学术海报" },
  },
  {
    number: 13,
    viewer: { name: "江宁", fact: "开发过供应链对账工具", need: "想学批次追溯" },
    candidate: { name: "余星", fact: "做过循环包装追溯案例", need: "需要对账模板" },
    expected: "mutual",
    why: "两人的本场需要均主动公开，有追溯案例和对账工具。",
    proof: { candidate: "追溯", viewer: "对账" },
  },
  {
    number: 14,
    viewer: { name: "何意", fact: "做过车间排产", need: "了解打样方法" },
    candidate: {
      name: "闵舟",
      fact: "做过三种纸样的小批量打样试制",
      need: "找排产经验",
      privateNeed: true,
    },
    expected: "help",
    why: "有打样记录，不能暗示对方有另一项私密需要。",
    proof: { candidate: "打样" },
  },
  {
    number: 15,
    viewer: { name: "徐泽", fact: "做过行业访谈", need: "安排工厂参观", category: "equipment" },
    candidate: { name: "乔岚", fact: "曾参加过一次工厂参观" },
    expected: "unmatched",
    why: "到访过不能证明有权替人安排参观。",
  },
  {
    number: 16,
    viewer: { name: "沈唯", fact: "制作过展会图册", need: "找展台搭建伙伴" },
    candidate: { name: "叶安", fact: "完成过展台搭建项目", unavailable: "removed" },
    expected: "ineligible",
    why: "对方已移出当前活动。",
  },
  {
    number: 17,
    viewer: { name: "小圆", fact: "能教大家折承重桥面", role: "offer", need: "想拍慢动作" },
    candidate: { name: "阿棠", fact: "会拍慢动作视频", role: "offer", need: "学折承重桥面" },
    expected: "mutual",
    why: "有实际教学和拍摄能力，能分别满足本场任务。",
    proof: { candidate: "慢动作", viewer: "承重桥面" },
  },
  {
    number: 18,
    viewer: { name: "海果", fact: "示范过海报拼贴", need: "找人带热身游戏" },
    candidate: { name: "晴空", fact: "带过五分钟的热身游戏", need: "学用旧海报做拼贴" },
    expected: "mutual",
    why: "带队记录和拼贴示范分别对应破冰任务。",
    proof: { candidate: "热身", viewer: "拼贴" },
  },
  {
    number: 19,
    viewer: { name: "豆芽", fact: "能教基础伴奏和弦", role: "offer", need: "学习桌面收音" },
    candidate: { name: "长风", fact: "录制过播客，示范过桌面收音的麦克风摆法", need: "学伴奏入门" },
    expected: "mutual",
    why: "教学与录音样例都能核对。",
    proof: { candidate: "桌面收音", viewer: "伴奏" },
  },
  {
    number: 20,
    viewer: { name: "安可", fact: "第一次主持桌游", need: "学习发言计时" },
    candidate: { name: "周乔", fact: "主持过限时桌游，做过分轮发言计时" },
    expected: "help",
    why: "主持经验能支持请教计时，没有本场反向需要。",
    proof: { candidate: "发言计时" },
  },
];
