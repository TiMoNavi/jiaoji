"use strict";

{
  const app = globalThis.wireframe;
  const { stories, stepView, value, shown, row, note, pair, metric, retry, field, choice, toggle, setChoice, checkin, scanCheck, opinion } = globalThis.wireframe;

  function rosterEditor() {
    return row("名单预览 · 虚构表格", "T01　体验一班　小林　\u00a0\u00a0 T02　体验二班　小谷", "2 行有效，0 行重复。演示不读取本地文件。") +
      toggle("imported", "已告知用途，确认导入虚构名单") +
      choice("method", "核验方式", ["学号加核验码", "只填学号", "已验证邮箱", "已验证手机", "个人链接"]) +
      (value("method") === "只填学号" ? note("只登记待核对的申请，不锁住表格。核对前不提供预填内容。") :
        note("名单直接入场，不受普通报名名额和截止限制。移出和结束仍然优先。")) +
      field("question", "报名表 · 添加选填题", "需要哪种体验材料？") +
      retry("名单有重复行", "先标出重复行并退回预览，不发布。校正后重新预览和确认。");
  }

  function verifyPerson() {
    const method = value("method", "学号加核验码");
    if (method === "只填学号") {
      return choice("student", "选一位虚构申请人", ["T01", "T02"]) +
        note("已提交的人不会占用名单位置。同一行可有多份申请，管理者人工核对前均不展示预填。");
    }
    if (method !== "学号加核验码") {
      return row(method, "模拟使用已经核验的身份或个人链接。") +
        choice("matched", "模拟核验结果", ["匹配成功", "没有匹配"]);
    }
    return field("student", "学号 · 演示用 T01", "T01") + field("credential", "个人核验码 · 演示用 2468", "2468") +
      pair(setChoice("credential", "0000", "试一次错误码"), setChoice("credential", "2468", "填入示例码")) +
      note("只有正确配对才会展示资料。失败时可以重试或联系老师。");
  }

  function verifyResult() {
    const method = value("method", "学号加核验码");
    if (method === "只填学号") return;
    const valid = method === "学号加核验码"
      ? value("student") === "T01" && value("credential") === "2468"
      : value("matched") !== "没有匹配";
    if (!valid) return "未能核验。请检查示例信息或找老师，不会展示名单资料。";
  }

  function campusMember() {
    const mode = value("method", "学号加核验码");
    const student = value("student", "T01");
    return ["学号加核验码","只填学号"].includes(mode) && student === "T02"
      ? "小谷 · 体验二班" : "小林 · 体验一班";
  }

  function classPreview() {
    const isSecond = campusMember().includes("二班");
    const status = "已到　" + (value("scan") === "人工补签" ? "人工补签" : "扫码");
    const first = "T01　体验一班　" + (isSecond ? "缺席" : status);
    const second = "T02　体验二班　" + (isSecond ? status : "缺席");
    const group = value("group", "全部班级");
    if (group === "体验一班") return first;
    if (group === "体验二班") return second;
    return first + " / " + second;
  }

  stories.S = {
    type: "学院", name: "迎新体验课",
    summary: "导入名单、试一次错误码、现场补签，最后按班级对账。",
    hint: "工作人员只做现场操作。可以故意输错核验码，检查能不能看到他人资料。",
    check: "对比学号加码和单学号审批。没核验成功之前不能看预填，工作人员不能看答案。",
    steps: [
      stepView(0, "创建者", "把迎新交给同事一起办", "确认分工", "管理员负责名单，学生干部只做现场操作。", () =>
        row("学院模板 · 180 人", "日程、签到 · 仅限名单") +
        row("周老师　管理员", "导入和审批，核对报名答案。") +
        row("小池　工作人员", "显示签到码、补签，不可查看报名答案。")),
      stepView(0, "管理员", "导入名单，设置核验", "发布并预览入场", "仅名单入场。下面由新生试走。", rosterEditor,
        {validate: () => !value("imported",true) ? "仅名单需要先导入有效名单并告知用途。请确认导入。" : ""}),
      stepView(0, "新生", "先核验，再看预填", () => value("method") === "只填学号" ? "申请老师核对" : "核验示例资料",
        () => value("method") === "只填学号" ? "已登记申请。核对前无法查看个人资料。" : "核验成功，等待本人确认资料。",
        verifyPerson, {validate: verifyResult}),
      stepView(0, "管理员", "核验进度", () => value("method") === "只填学号" ? "线下核对后批准本人" : "返回新生视角",
        "核验已通过。以下预填只供新生本人核对。", () => value("method") === "只填学号"
          ? row("同一行有两份申请", "老师已当面核实第二位为本人。通过后另一份关闭，不能自动授予评委等职责。")
          : row("成功核验 1 人", "本次无需额外批准，不公开未认领人员。")),
      stepView(0, "新生", "确认本人的预填", "确认并入场", "入场成功。报名答案只交给本场管理者。", () =>
        row(campusMember(), "确认后才写入本次报名，不自动发布画像。") +
        field("answerForm",shown("question","需要哪种体验材料？") + "（选填）","纸模型",{optional:true})),
      stepView(0, "新生", "活动首页 · 迎新体验课", "先去签到", "不需要先做画像。", app.hub),
      stepView(1, "工作人员", "现场签到台", "显示本场签到码", "屏幕就绪，现场人员可处理补签。", () =>
        row("迎新体验课 · 现场码占位", "演示用虚构二维码，不能实际扫码。") +
        note("未开放报名答案、名单导出或活动编辑。")),
      stepView(1, "新生与工作人员", "扫码或找干部补签", "确认签到记录",
        () => value("scan") === "人工补签" ? "本次是人工补签，已保留来源。" : "本次已到场，不重复计数。",
        () => checkin(campusMember(), "迎新体验课"), {validate: scanCheck}),
      stepView(2, "新生", "没填画像也能参加", "先看今天的日程", "已进入环节，未公开个人需要。", () =>
        row("今天的安排", "10:00　纸模型课 · 甲教室", "直接查看日程。推荐需本人发布画像，快填仍是草稿。") +
        retry("想进管理页", "你是普通成员，请联系老师。现场干部也不能导出班级和报名答案。")),
      stepView(3, "创建者", "结束迎新体验课", "确认结束", "普通签到已截止。管理者还可以补录。", () =>
        row("将关闭新的报名和签到", "成员可以查看记录、提交反馈，不会继续收到新的介绍。")),
      stepView(3, "管理员", "按班级对账", "预览导出表", "已生成虚构导出预览，不下载实际名单。", () =>
        choice("group", "导出范围", ["全部班级", "体验一班","体验二班"]) +
        row("签到表预览", classPreview(), "不导出私密需要或联系方式。")),
      stepView(4, "新生", "给老师留个反馈", "提交反馈", "反馈已计入匿名汇总。", opinion),
      stepView(4, "管理员", "核对收尾结果", "结束复盘", "本场对账完成。", () =>
        pair(metric("签到预览样本","1 / 2"),metric("本场反馈","少于 5")) +
        note("签到明细按授权供老师对账，反馈不显示个人答案。"))
    ]
  };

  stories.C = {
    type: "学术会议", name: "田野方法会",
    summary: "两场报告同时进行。换会场后，看看通知和签到如何对应。",
    hint: "同一场活动内有两个会场。嘉宾兼参会者，签到记录按选定的环节区分。",
    check: "主办方能看分场人次。成员能在通知里找到调整后的会场，嘉宾没有管理权限。",
    steps: [
      stepView(0, "管理员", "排两场同时开始的报告", "发布分场日程", "成员可以查看日程并选择收藏。", () =>
        pair(row("甲厅 · 10:00", "田野访谈", "讲者 · 夏远"), row("乙厅 · 10:00", "样本整理", "讲者 · 言秋")) +
        note("两位讲者都已入场并标记为嘉宾。各会场单独接一个签到板块。")),
      stepView(0, "参会者", "加入并收藏一场报告", "直接加入并收藏", "已加入会议，选中环节的改动会进站内信。", () =>
        choice("talk","10:00 的两场报告",["田野访谈","样本整理"]) +
        note("两场时间重叠，可以只选择自己要去的一场。收藏不会代替签到。")),
      stepView(0, "参会者 · 林禾", "活动首页 · 田野方法会", "查看报告变更", "收藏的报告临时换厅。", app.hub),
      stepView(0, "管理员", "报告临时换厅", "保存改动并发公告", "站内消息 · 你收藏的报告换了会场。", () =>
        row(shown("talk","田野访谈"), "原定会场已不可用，时间不变。") +
        choice("room", "新地点", ["丙厅","丁厅"]) +
        note("只通知受影响的人。同一次变更重发，不重复入箱。"),
        {commit:()=>{app.state.answers.hubPhase="checkin";}}),
      stepView(1, "参会者", "从通知找新会场", "标为已读并前往签到", "打开的是新会场的签到入口。", () =>
        row("未读 · 日程变更", shown("talk","田野访谈") + "改到" + shown("room","丙厅"), "10:00 开始 · 打开最新日程") +
        retry("通知到晚了", "可从活动主页重新打开日程。页面始终读取最新地点。")),
      stepView(1, "嘉宾兼讲者", "核对会场后签到", "确认分场签到", "只记当前报告，另一会场不增加。", () =>
        choice("rightRoom","模拟扫码来源",["本场码","另一场的码"]) +
        checkin("本场讲者",shown("room","丙厅") + " · " + shown("talk","田野访谈")),
        {validate: () => value("rightRoom") === "另一场的码" ? "场次不符。请扫描对应会场的签到码。" : scanCheck()}),
      stepView(2, "管理员", "切换到茶歇", "切到茶歇", "成员收到茶歇提醒，优先推荐可以当面交流的人。", () =>
        row("10:50–11:15 · 中庭", "按交流方向找人，暂时减少环节和项目卡。"),
        {commit:()=>{app.state.answers.hubPhase="break";}}),
      stepView(2, "参会者 · 林禾", "茶歇时认识同行", () => app.available() ? "向讲者发出介绍请求" : "返回会议",
        () => app.available() ? "已提交，等对方同意。此时不展示受限渠道。" : "没有发送介绍。", null,
        app.forMainFlow("discover", () => app.card("main") + app.changingConditions() +
          row("下一场 · 11:20", "圆桌讨论 · 中庭", "组队未开启，不出队伍卡。") +
          retry("对方刚退出", "这张卡不再可用。返回普通日程看看其他报告。"))),
      stepView(3, "嘉宾兼讲者", "收藏会后资料", "收藏日程并结束参会", "会议已结束，收藏仍可查看。", () =>
        row("报告回顾",shown("talk","田野访谈") + " · " + shown("room","丙厅"),"活动结束后仍可收藏，不能新签到。"),
        {commit:()=>{app.state.answers.hubPhase="after";}}),
      stepView(4, "参会者", "本次会议体验", "提交评价", "评价已计入汇总。", opinion),
      stepView(4, "管理员", "查看分会场汇总", "完成复盘", "分会场记录已核对。", () =>
        pair(metric("报告签到合计","128 人次"),metric("全场去重","115 人")) +
        note("示例含多个时段。同一人进两场按两人次、一个人统计。活动意见只有分档总数。"))
    ]
  };
}
