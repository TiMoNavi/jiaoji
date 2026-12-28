import { expect, it } from "vitest";
import { judgePair, recheckPair, snapshotFor, type PairInput } from "../src/evidence";
import { fact, needs, pairInput, pairOf } from "./fixtures/evidence-input";
import { mutualPairs } from "./fixtures/mutual-pairs";

function reason(pair: PairInput) {
  const { card } = judgePair(pair);
  expect(card).not.toBeNull();
  expect(card!.reason.length).toBeLessThanOrEqual(30);
  expect(card!.reason).not.toMatch(/\.\.\.|…|对方写道|就这件事/u);
  expect(recheckPair(pair, snapshotFor(pair))).toEqual(card);
  return card!.reason;
}

it.each(mutualPairs.filter((sample) => sample.proof))(
  "第 $number 对交换观看方向仍是整句短理由",
  (sample) => {
    const pair = pairInput(sample);
    expect(reason(pair)).toContain(sample.proof!.candidate);
    if (sample.expected === "mutual") {
      expect(reason(pair)).toContain(sample.proof!.viewer);
      const reverse = { ...pair, viewer: pair.candidate, candidate: pair.viewer };
      expect(reason(reverse)).toContain(sample.proof!.viewer);
    }
  },
);

it("从多个需要中只选当前匹配成功的可见一条，撤回授权后旧卡不能继续交付", () => {
  const pair = pairOf("想找水彩同好", "修复过走廊导航的定位偏差");
  const request = needs("想排查定位偏差").rank[0]!;
  const items = [...pair.viewer.needs!.rank, request];
  pair.viewer.needs = { rank: items, cite: items, hasPrivate: false };
  expect(reason(pair)).toBe("你想排查定位偏差，TA修复过走廊导航的定位偏差");
  const prior = snapshotFor(pair);
  pair.viewer.needs = { rank: items, cite: [items[0]!], hasPrivate: true };
  expect(recheckPair(pair, prior)).toBeNull();
  expect(reason(pair)).not.toMatch(/排查|水彩/u);
});

it("私人需要、用途不一致、重复编号和过期版本只用于排序，不改写为可见目标", () => {
  const pair = pairOf("想偷练陶艺拉坯", "示范过陶艺拉坯");
  const { rank } = pair.viewer.needs!;
  const item = rank[0]!;
  for (const cite of [[], [{ ...item, version: 2 }], [{ ...item, text: "做陶艺" }], [item, item]]) {
    pair.viewer.needs = { rank, cite, hasPrivate: false };
    expect(reason(pair)).not.toMatch(/偷练|私密|反向|也需要/u);
  }
});

it.each(["team", "dialogue"] as const)("不复述搜索原话或队伍缺口，仍有具体经历 · %s", (surface) => {
  const pair = pairOf("另外一个方向", "调试过蓝牙信标");
  const line = reason({ ...pair, surface, intent: "保密原型要调试蓝牙信标" });
  expect(line).toContain("调试过蓝牙信标");
  expect(line).not.toMatch(/另外一个|保密|原型/u);
  if (surface === "team") expect(line).toContain("队里");
});

it.each([
  "从未负责过动画渲染",
  "没有做过动画渲染",
  "我不负责动画渲染",
  "团队做过动画渲染，我负责现场调度",
  "我负责现场调度，动画渲染由同事完成",
  "我负责动画渲染吗？",
])("不能把否定、疑问或别人的分工说成本人会做 · %s", (text) => {
  expect(judgePair(pairOf("想找动画渲染", text)).card).toBeNull();
});

it("混合署名仅引用本人明确负责的部分，不抹掉限制", () => {
  const pair = pairOf("找现场调度", "团队做过动画渲染，我只负责现场调度");
  const text = reason(pair);
  expect(text).toContain("只负责现场调度");
  expect(text).not.toContain("动画渲染");
});

it.each([
  "听说小王讲了灯光编程",
  "看小王做了灯光编程",
  "老师教了灯光编程",
  "老师教过灯光编程",
  "负责灯光编程的是小王",
  "负责灯光编程的老师姓王",
  "负责灯光编程的同学叫小林",
  "负责灯光编程的是小王，我负责整理剪辑字幕，制作过演出当晚的流程手册",
  "我负责整理剪辑字幕，老师教了灯光编程",
  "我负责整理剪辑字幕，小王负责灯光编程",
  "小王做了灯光编程，我负责整理剪辑字幕",
])("动词前有其他主语或分工倒装时，不记作本人经历 · %s", (text) => {
  expect(judgePair(pairOf("想学灯光编程", text)).card).toBeNull();
});

it.each([
  "做了灯光编程",
  "我教了灯光编程",
  "本人讲了灯光编程",
  "我负责的是灯光编程",
  "在演出中做过灯光编程",
])("句首动作或明确说本人做的经历仍可核实 · %s", (text) => {
  expect(reason(pairOf("想学灯光编程", text))).toContain(text);
});

it.each(["押金两千元", "保证金 500 元", "押金另付", "费用另计", "收费按天算"])(
  "另起一句的费用不能省略 · %s",
  (condition) => {
    const offer = "我可以提供拍摄设备。" + condition + "。";
    expect(judgePair(pairOf("想借拍摄设备", offer, "offer")).card).toBeNull();
  },
);

it.each(["在巷口导航", "在展厅终端", "在校园地图中"])(
  "项目场景可以直接接实作动词 · %s",
  (scene) => {
    const text = scene + "调试过室内定位漂移";
    expect(reason(pairOf("校准室内定位", text, "offer"))).toBe("你想校准室内定位，TA" + text);
  },
);

it.each([
  "在巷口导航看小王",
  "在展厅终端老师",
  "在校园地图中同学",
  "在展厅看到小王在现场",
  "在展厅听小王说他在现场",
  "在展厅听说小王在导览项目中",
])("项目后又出现第三方主语，不当成本人做过 · %s", (scene) => {
  expect(judgePair(pairOf("校准室内定位", scene + "调试过室内定位漂移", "offer")).card).toBeNull();
});

it.each([
  "同事负责交通，我可以提供拍摄设备，但不外借",
  "同事负责交通，我可以提供拍摄设备，仅限本组",
  "我可以提供拍摄设备，但不外借，同事负责交通",
  "我可以提供拍摄设备，仅限本组，同事负责交通",
  "同事负责交通，如果场馆批准，我可以提供拍摄设备",
  "同事负责交通，我可以提供拍摄设备，具体范围还在协商",
  "同事负责交通，我可以提供拍摄设备。具体范围还在协商。",
  "同事负责交通；我可以提供拍摄设备；借用条件另谈。",
  "具体范围还在协商，我可以提供拍摄设备，同事负责交通",
  "同事负责交通，我可以提供拍摄设备，我还在确认交接方式",
  "同事负责交通，我可以提供拍摄设备。我只借给本组。",
  "同事负责交通，我可以提供拍摄设备；但不外借。",
  "仅限本组，我可以提供拍摄设备",
  "我可以提供拍摄设备，但不外借",
  "我可以提供拍摄设备。仅限本组。",
  "同事可以提供拍摄设备，我负责交通",
  "我的同事可以提供拍摄设备",
  "我负责交通，同事可以提供拍摄设备",
])("不拆开条件或把别人的设备说成自己能借 · %s", (offer) => {
  expect(judgePair(pairOf("想借拍摄设备", offer, "offer")).card).toBeNull();
});

it.each([
  "同事负责交通，我可以提供拍摄设备",
  "我可以提供拍摄设备，同事负责交通",
  "我可以提供拍摄设备。同事负责交通。",
  "我可以提供拍摄设备",
])("明确的本人供给在前在后都可单独核对 · %s", (offer) => {
  const text = reason(pairOf("想借拍摄设备", offer, "offer"));
  expect(text).toContain("我可以提供拍摄设备");
  expect(text).not.toContain("交通");
});

it("共同兴趣指向双方写过的事，不扩写为教学、组队或帮助承诺", () => {
  const pair = pairOf("找观鸟同好", "喜欢观鸟", "interest");
  expect(reason(pair)).toBe("你想找观鸟同好，TA喜欢观鸟");
  const own = fact("我喜欢观鸟", "interest");
  pair.viewer.needs = undefined;
  pair.viewer.profile!.rank = [own];
  pair.viewer.profile!.cite = [own];
  expect(reason(pair)).toBe("你们都对「观鸟」感兴趣");
  expect(judgePair({ ...pair, intent: "想找观鸟教练" }).card).toBeNull();
});

it("超过画布空间时整句略去，不能拆掉原本的条件，也不露出排序专用事实", () => {
  const pair = pairOf("想先学手绘地图", "制作过手绘地图，" + "细节要看现场安排和工具".repeat(11));
  pair.candidate.profile!.rank.unshift(fact("开发过手绘地图内部课程"));
  expect(reason(pair)).not.toMatch(/细节要|内部课程|制作过/u);
});

const routeExperience =
  "在《拐角导航》中调试过室内定位漂移，负责对照步行轨迹和蓝牙信号，逐段校准转角位置。";
const driftGoal = "调试室内定位漂移";

it.each([
  [driftGoal, "为展厅调试过室内定位漂移", "用可通行路线约束位置，改善走廊转弯时穿墙的问题"],
  [driftGoal, "做过室内定位漂移的回放调试", "记录游客转弯时的错误提示，整理出复现路径"],
  ["调试舞台音轨", "修复过舞台音轨", "采集多个位置的噪声样本，归纳出录音设备的检测方案"],
])("长经历保留能独立核实的本人动作原句 · %s · %s", (request, work, detail) => {
  const pair = pairOf(request, work + "，" + detail);
  expect(reason(pair)).toBe("你想" + request + "，TA" + work);
  pair.viewer.needs = needs(request, true);
  expect(reason(pair)).not.toMatch(/你想|你关注|也提到/u);
});

it.each([
  "记录了到场情况后才有资格，整理出复现路径",
  "记录现场显示的错误提示，仍未解决转弯的问题",
  "记录失败的尝试过程，整理出复现路径",
])("有资格限制或尝试失败时只说双方提到的话题 · %s", (detail) => {
  const pair = pairOf(driftGoal, "做过室内定位漂移的回放调试，" + detail);
  expect(reason(pair)).toBe("你想调试室内定位漂移，TA的资料也提到「室内定位漂移」");
});

it("调试被拆成两个单字时，话题不能从半个动词起头", () => {
  const pair = pairOf("调试室内定位漂移", "可以一起调试室内定位漂移，实地复测信号", "offer");
  expect(reason(pair)).toBe("你关注室内定位，TA可以一起调试室内定位漂移，实地复测信号");
});

it.each([
  ["调试室内定位漂移", "室内定位漂移"],
  ["室内定位", "室内定位"],
  ["定位漂移", "定位漂移"],
])("完整供给和话题放不下时，保留共同原词与独立的协作说明 · %s", (request, topic) => {
  const offer = "可以一起调试室内定位漂移";
  for (const detail of [
    "核对方向和步长",
    "复测场馆里各楼层入口处的蓝牙信号，记录转弯前后的坐标差异",
  ]) {
    expect(reason(pairOf(request, offer + "，" + detail, "offer"))).toBe(
      "你关注" + topic + "，TA" + offer,
    );
  }
});

it("协作说明不去掉限制、借用其他分句的话题或复述私密目标", () => {
  for (const limit of ["要看场地安排和现场设备情况", "安排在工作日的下午两点以后"]) {
    const offer = "可以一起调试室内定位漂移，核对方向和步长" + limit;
    expect(reason(pairOf("室内定位", offer, "offer"))).not.toContain("TA可以一起");
  }
  const other = "可以一起整理历史资料，核对场馆里十处室内定位设备的采购记录和出入库流程";
  expect(reason(pairOf("室内定位", other, "offer"))).not.toContain("TA可以一起");
  const pair = pairOf("室内定位", "可以一起调试室内定位漂移，核对方向和步长", "offer");
  pair.viewer.needs = needs("私下排查室内定位漂移", true);
  expect(reason(pair)).not.toMatch(/私下|你关注|你想/u);
});

it.each(["核对身份后方可进入现场", "核对通行证方可领取工具", "检查证件通过方可入场"])(
  "不能把准入条件当成可略去的并列操作 · %s",
  (condition) => {
    const offer = "可以一起调试室内定位漂移，" + condition;
    const line = reason(pairOf("调试室内定位漂移", offer, "offer"));
    expect(line).toContain(offer);
  },
);

it("双方的长事实放不下时，优先连起公开目标和 TA 在项目里做过的事", () => {
  const pair = pairOf("调试室内定位漂移", routeExperience);
  const offer = fact("帮你看路径草图，找出容易走错的路口", "offer");
  pair.viewer.profile!.rank = [offer];
  pair.viewer.profile!.cite = [offer];
  pair.candidate.needs = needs("帮忙看路径草图，找出容易走错的路口");
  expect(judgePair(pair).card?.kind).toBe("mutual");
  expect(reason(pair)).toBe("你想调试室内定位漂移，TA在《拐角导航》中调试过室内定位漂移");
  pair.candidate.needs = needs("帮忙看路径草图，找出容易走错的路口", true);
  expect(reason(pair)).toBe("你想调试室内定位漂移，TA在《拐角导航》中调试过室内定位漂移");
  pair.viewer.needs = needs("保密试验想调试室内定位漂移", true);
  expect(reason(pair)).not.toMatch(/保密试验|你想|路径草图|你关注/u);
});

it("从并列的实作里选出能独立支持需要的原句，空间足够时仍写出双方经历", () => {
  const pair = pairOf(
    "想做天文观测",
    "制作过校庆活动海报，记录过天文观测数据，负责归档历年的夜间值守日志",
  );
  pair.candidate.needs = needs("天文观测记录");
  expect(reason(pair)).toBe("你想做天文观测，TA记录过天文观测数据，你维护过天文观测记录");
});

it("公开目标整句太长时，双方原句的共同词仍能接到完整项目经历", () => {
  const pair = pairOf(
    "想给来参观的同学做一套导览工具，弄清楚室内定位漂移出现在哪个走廊",
    routeExperience,
  );
  expect(reason(pair)).toBe("你关注室内定位漂移，TA在《拐角导航》中调试过室内定位漂移");
  pair.viewer.needs = needs("私下排查室内定位漂移出现在哪个走廊", true);
  expect(reason(pair)).not.toMatch(/你关注|你想|私下|走廊/u);
});

it("带有后续依赖的分句不能用作独立经历", () => {
  const pair = pairOf(
    "想学整理口述史",
    "整理过口述史之后，负责审校社区博物馆周年展览的路线说明和图文，制作过来宾纪念册",
  );
  expect(reason(pair)).not.toContain("整理过口述史之后");
});

it("同一方向要有独立的行为依据，不能将沿途看到的话题接到另一件实作上", () => {
  const pair = pairOf("想学灯光编程", "录制过多期舞台剧的幕后花絮，现场有灯光编程和音响调试的演示");
  expect(reason(pair)).not.toMatch(/录制过|TA现场有|TA做过|TA负责/u);
});

it.each(["在《蓝牙信号》中绘制过插图", "绘制过《蓝牙信号》的插图", "绘制过插图《蓝牙信号》"])(
  "只在书名里命中时，短句、长句都不把其他分工当成对应经验 · %s",
  (part) => {
    for (const tail of ["", "，负责配套资料的版式整理，制作过面向观众的演示海报"]) {
      expect(judgePair(pairOf("想了解蓝牙信号", part + tail)).card).toBeNull();
    }
  },
);

it("同时有书名和实际经历时，选与需求直接相关的完整行为", () => {
  const pair = pairOf(
    "想了解蓝牙信号",
    "绘制过《蓝牙信号》的插图，负责蓝牙信号采集，制作过面向观众的演示海报",
  );
  expect(reason(pair)).toBe("你想了解蓝牙信号，TA负责蓝牙信号采集");
});

it("第一本书有署名不能给第二本背书，书名中的授课和出借也不能作为承诺", () => {
  const text = "我是《画册》的作者，绘制过《蓝牙信号》的插图";
  expect(judgePair(pairOf("想了解蓝牙信号", text)).card).toBeNull();
  expect(judgePair(pairOf("想借拍摄设备", "我是《可以提供拍摄设备》的作者")).card).toBeNull();
  expect(judgePair(pairOf("找陶艺教练", "我是《陶艺教练》的作者")).card).toBeNull();
});

it("个人明确署名和看板项目仍能证明作品归属，团队项目不写成独立完成", () => {
  const pair = pairOf("想了解河岸地图", "我是《河岸地图》的作者");
  expect(reason(pair)).toContain("《河岸地图》的作者");
  const record = {
    ...fact("在本场活动提交的项目《河岸地图》（团队作品）：标注渡口"),
    id: "p_river",
    block: "本场项目",
    project: { title: "河岸地图", by: "（团队作品）", summary: "标注渡口" },
  };
  pair.candidate.profile!.rank = [record];
  pair.candidate.profile!.cite = [record];
  expect(reason(pair)).toContain("TA参与了《河岸地图》（团队作品）");
  expect(reason({ ...pair, intent: "想了解渡口" })).toContain("《河岸地图》（团队作品）");
  expect(judgePair({ ...pair, intent: "找河岸地图导师" }).card).toBeNull();
});

it.each(["错过", "跳过", "略过", "路过", "绕过"])(
  "不能仅凭“过”字或另一个分工推断有实际经历 · %s",
  (verb) => {
    const first = verb + "灯光编程培训";
    for (const tail of ["", "，负责从演出录像中整理字幕和海报，制作过演出当晚的流程手册"]) {
      expect(judgePair(pairOf("想学灯光编程", first + tail)).card).toBeNull();
    }
  },
);

it.each(["需要支付押金并当面签收", "等负责人同意", "须签署借用协议", "需场馆批准", "要先交保证金"])(
  "跨句的交付条件不能从供给中剥离 · %s",
  (condition) => {
    for (const offer of [
      "我可以提供拍摄设备。" + condition + "。",
      condition + "；我可以提供拍摄设备",
    ]) {
      expect(judgePair(pairOf("想借拍摄设备", offer, "offer")).card).toBeNull();
    }
  },
);

it("供给本身仍不确定时，不能只认后面“可以提供”的半句话", () => {
  expect(judgePair(pairOf("想借拍摄设备", "我可能可以提供拍摄设备", "offer")).card).toBeNull();
});

it.each(["具体范围尚在协商", "是否能借还不确定", "细节仍需确认", "可借日期待定"])(
  "限制不因逗号或换句丢失 · %s",
  (limit) => {
    for (const mark of ["，", "。"]) {
      expect(
        judgePair(pairOf("想借拍摄设备", "我可以提供拍摄设备" + mark + limit, "offer")).card,
      ).toBeNull();
    }
  },
);

it("两条长兴趣只取双方都写过的完整词组，不从兴趣推导分工", () => {
  const pair = pairOf(
    "找手绘地图同好",
    "喜欢沿河散步和手绘地图，记录不同桥洞在雨季的水位变化",
    "interest",
  );
  expect(reason(pair)).toContain("手绘地图");
  const mine = fact("我也常沿河散步，平时用手绘地图标记轮椅通行点", "interest");
  pair.viewer.needs = undefined;
  pair.viewer.profile!.rank = [mine];
  pair.viewer.profile!.cite = [mine];
  const line = reason(pair);
  expect(line).toContain("手绘地图");
  expect(line).toContain("沿河散步");
  expect(line).not.toMatch(/玩法|教|轮椅|水位|分工/u);
  pair.viewer.profile!.cite = [];
  expect(judgePair(pair).card).toBeNull();
});

it("长兴趣不能用私人目标或只有排序授权的文字凑共同词", () => {
  const pair = pairOf(
    "找观星同好",
    "周末喜欢在远郊观星，偶尔还会带着望远镜寻找星云和星团",
    "interest",
  );
  pair.viewer.needs = needs("私下学习观星想找观星同好", true);
  pair.viewer.profile!.rank.push(fact("只在内部分享的观星经验", "interest"));
  expect(reason(pair)).not.toMatch(/私下|内部|你们都|同好/u);
});
