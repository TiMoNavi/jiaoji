"use strict";

{
  const app = globalThis.wireframe;
  const { stories, stepView, value, shown, row, note, lead, details, retry, field, choice, toggle, setChoice, invite, checkin, scanCheck, connectionReport } = globalThis.wireframe;

  function timeSettings() {
    return choice("startSlot", "2027-01-16 · 组队开始时间", ["09:00", "09:30", "11:30"]) +
      note("开发从 11:00 开始，路演从 16:30 开始。时段按活动所在地时间排布。");
  }

  function checkSchedule() {
    if (value("startSlot") === "11:30") return "组队不能晚于开发。请把组队时间调到 11:00 前。";
  }

  function teamCards() {
    const firstCard = { "组队":"队伍", "恢复自动":"队伍", "开发":"人", "路演":"项目" }[value("phase","组队")];
    const current = value("card", firstCard);
    const copy = {
      人: app.card("main"),
      队伍: row("折线队 · 还差 1 人", "想把定位误差画成地图，需要一位信息设计伙伴。", "已开启组队 · 4 / 5 人"),
      项目: row("拐角导航", "把平面图和定位轨迹叠在一起。", "项目作者 · 乔木与队友共同完成"),
      环节: row("路演答疑 · 一楼展厅", "16:30 开始，欢迎带原型来试。", "剩余 20 分钟")
    };
    return choice("card", "本场发现 · 按卡片看", Object.keys(copy), firstCard) + copy[current] +
      (current==="人" ? app.changingConditions() : "") + choice("interest", "这张卡怎么样？", ["感兴趣", "先跳过", "已认识"]) +
      field("recruit", "想找的队友特长（仅本次搜索）", "室内定位与路线校准") +
      note(value("interest", "感兴趣") === "感兴趣"
        ? "换个方向会带着缺口进入对话。此页不会逐次调用模型。"
        : "已跳过这条介绍，可直接申请入队。");
  }

  function canIntroduce() {
    return app.available() && value("interest","感兴趣")==="感兴趣";
  }

  function contestDecision() {
    const entry = value("target", "纸上车站");
    return choice("target", "选择要评的项目", ["纸上车站", "我参与的项目"]) +
      (entry === "纸上车站" ? choice("score", "可用性 · 满分 10 分", ["8 分", "9 分", "10 分"]) :
        note("你参与了这件作品，请改评另一队。")) +
      details("为什么有评委标识却不能打分？", lead("管理员还要把你指定为这场比赛的评委。"));
  }

  function connectionCard() {
    if (!value("sent",false) || !app.state.person.live) return note("没有发出介绍，也可以直接申请加入队伍。");
    if (!value("responded",false) || value("responded") === "忽略") {
      return row("仍可看公开资料", "对方还没有开放联系方式。", "不会重复催促，也不会通知具体原因。");
    }
    return row("双方已同意", "乔木 · 现场见面点为一楼导览台",
      value("channel") === "暂不留" ? "本次只有对方提供了示例渠道。你暂未留下联系方式。" :
        "允许交换的渠道 · 虚构联络卡片（没有真实号码）");
  }

  stories.H = {
    type: "黑客松", name: "河岸创作夜",
    summary: "办活动、找队友、交作品，最后看介绍有没有帮上忙。",
    hint: "先看每个身份能看到什么。换到对方的视角时，留意私密需要和联系方式。",
    check: "试着把需要改为只用于推荐，或选择忽略介绍。受限渠道和私密原文都应隐藏。",
    steps: [
      stepView(0, "创建者", "建一场黑客松", "预览活动", "草稿已带出常用板块，尚未对外开放。", () =>
        field("title", "活动名", "河岸创作夜") +
        field("venue", "地点", "创作工坊 · 一楼") +
        row("09:00 开场 · 18:00 结束", "120 人 · 提交报名后等审批") + timeSettings() +
        toggle("contest", "开启比赛，并接收项目看板的作品") +
        toggle("games", "本场加开打卡和抽奖，按完成打卡的记录抽奖") +
        details("看一句话起草示例", lead("“周六办一场路线设计比赛。”助手只建议草稿，发布时间和名额由你确认。")), {validate: checkSchedule}),
      stepView(0, "创建者", "发布前再检查一遍", "确认发布", "活动已发布。下一步由本人取邀请海报。", () =>
        row(shown("title", "河岸创作夜"), shown("venue", "创作工坊 · 一楼"), "2027-01-16　09:00–18:00") +
        row("现场板块", value("contest", true) ? "日程、签到、组队 → 项目看板 → 比赛" : "日程、签到、组队 → 项目看板",
          value("contest", true) ? "已指定顾言为评委 · 总分 10 分" : "已关比赛，后面只复盘作品") +
        row("可选玩法",value("games",true) ? "打卡 6 项 · 17:45 抽奖" : "打卡与抽奖未开启") +
        row("时段", "报名通过后入场　"+shown("startSlot","09:00") + " 组队　11:00 开发　16:30 路演　18:00 回顾", "自动切换，现场可以手动调整") +
        note("普通报名须审批。发布后可以结束，不能当作草稿删除。")),
      stepView(0, "创建者", "把邀请交给参加者", "打开邀请，切换到访客", "正在演示访客打开邀请后的页面。", () =>
        invite(shown("title", "河岸创作夜"), shown("venue", "创作工坊 · 一楼"), "需审批 · 120 人") +
        choice("share", "选择分享内容", ["邀请海报", "活动链接", "邀请码"]) +
        note("已选择「" + shown("share", "邀请海报") + "」。实际发送须由主办方在正式页面亲自完成。")),
      stepView(0, "未登录访客", "扫码后注册或登录并报名", () =>
        value("signIn")==="已有账号" ? "登录并提交申请" : "同意示例条款并提交申请", "已提交，等待管理员确认。此时还不能看场内资料。", () =>
        app.invitationCover() +
        row(shown("title", "河岸创作夜"), "120 人 · 需要管理员审批") +
        choice("signIn","使用示例身份",["新用户注册","已有账号"]) +
        field("nickname", value("signIn")==="已有账号" ? "已登录 · 核对昵称" : "模拟注册 · 昵称", "林禾") +
        choice("track", "报名问题 · 想参加哪个方向？", ["路线设计", "室内定位"]) +
        note("这里只模拟注册确认。报名答案只供管理者核对，不能用于推荐。") +
        retry("已满或暂停", "保留你填的内容，提示稍后重试或联系主办方，不重复占位。")),
      stepView(0, "申请人", "等候审批", "切到管理员处理", "未通过前不开放场内入口。", () =>
        row("已提交 · 正在等审核","可以看邀请和自己的报名结果。通过后回到这场活动，无需先做画像。") +
        retry("未通过怎么办？","按提示补充，再次报名。")),
      stepView(0, "管理员", "处理报名申请", "批准并发送站内通知", "审批通过。点进站内通知，回到刚报名的活动。", () =>
        row(shown("nickname", "林禾") + " · 待审批", "方向 · " + shown("track", "路线设计"), "普通名额剩 16 个") +
        note("只显示本场报名题。个人需要和联系方式不会出现在审批清单。")),
      stepView(0, "参赛成员", "活动首页 · 河岸创作夜", "先看今天的安排", "直接进入日程，画像可随时再做。", app.hub),
      stepView(0, "参赛成员", "今天的安排", "前往签到台", "签到不要求画像。", () =>
        row(shown("startSlot","09:00")+"　组队交流","11:00　开发与试走","16:30　路演") +
        app.jump("activity","查看普通组队","组队") + app.jump("team","从队伍找人"), {allowStudio:true}),
      stepView(1, "工作人员", "开放现场签到", "展示签到码", "大屏已打开，请切换到参加者视角。", () =>
        row(shown("title","河岸创作夜") + " · 签到大屏", "动态二维码占位", "每人只记一次，现场可人工补签。") +
        note("工作人员可以开大屏，不能更改报名规则。")),
      stepView(1, "参赛成员", "扫现场码签到", "确认到场", "已到场。重复操作只记一次。", () =>
        checkin(shown("nickname","林禾"), shown("venue", "创作工坊 · 一楼")), {validate: scanCheck}),
      stepView(2, "创建者", "现在适合认识谁？", "应用时段并通知成员", "站内消息 · 时段已变，打开本场发现。", () =>
        choice("phase", "手动选择，或恢复自动", ["组队", "开发", "路演", "恢复自动"]) +
        row("推荐优先级", {"组队":"缺人的队伍","开发":"能帮忙的人","路演":"作品和展区","恢复自动":"按当前时间 · 组队"}[value("phase", "组队")]) +
        note("手动选择优先。恢复自动后按主办方填写的时间表切换。"),
        {commit:()=>{
          const selected = app.templates.H.find(p=>p.label===value("phase","组队"));
          app.state.answers.hubPhase = selected?.id || "team";
        }}),
      stepView(2, "参赛成员", "看看本场发现", () => canIntroduce() ? "从缺口换到对话找人" : "直接申请入队",
        () => canIntroduce() ? "带入当前招募方向。" : "未发送介绍。", null, {
          ...app.forMainFlow("discover",teamCards), skipTo:14, skipLabel:"不做画像，继续组队",
          next:() => canIntroduce() ? 12 : 14, commit:() => {app.state.answers.sent = false;}
        }),
      stepView(2, "参赛成员", "帮队伍找定位伙伴", () => canIntroduce() ? "本人点想认识" : "继续组队",
        () => canIntroduce() ? "模拟本人发出介绍，未开放受限渠道。" : "未发出介绍。", null, {
          ...app.forMainFlow("team",() =>
            row("按队伍缺口查找",shown("recruit","室内定位与路线校准")) +
            choice("pool","查找范围",["已签到","还没队伍","全场"]) +
            app.card("main") + app.changingConditions() +
            (canIntroduce() ? row("待发送的介绍","想一起试试路线图吗？","助手不会替你发。") +
              choice("channel","我的联系方式",["双方同意后可见","暂不留"]) : "") +
            retry("模型暂不可用","回到已授权事实，保留条件，稍后再试。")),
          next:() => canIntroduce() ? 13 : 14, skipTo:14,
          commit:() => {app.state.answers.sent = canIntroduce(); app.state.answers.responded = false;}
        }),
      stepView(2, "收到介绍的成员", "有人想认识你", () => value("sent",false) ? value("answer","同意交换") : "回到队伍",
        "未主动同意时不会开放联系方式。",() =>
          !value("sent",false) || !app.state.person.live ? note("暂无待处理介绍。可在发布画像后，从上一步亲自发起。") :
          row(app.escapeValue(app.state.person.live.name)+" · 想一起试试路线图吗？",app.escapeValue(app.state.person.live.offer)) +
          app.memberNeed() + choice("answer", "你的选择", ["同意交换", "忽略"]) +
          note("只有点同意，双方才看到获准的联系渠道。忽略不会发送拒绝原因。"),
        {commit:() => {if (value("sent") && app.state.person.live) app.state.answers.responded = value("answer");}}),
      stepView(2, "参赛成员", "查看结果，申请入队", "申请加入折线队", "折线队收到入队申请。", () =>
        connectionCard() + row("折线队 · 4 / 5 人", "队伍招募和私人介绍互相独立。", "缺口 · 路线设计")),
      stepView(2, "队长", "最后一个名额", "同意入队", "队伍已满，停止招募。现在可以按队提交作品。", () =>
        row("入队申请 · " + shown("nickname","林禾"), "愿意负责导览地图设计。") +
        retry("另一个人先入队", "提交时重新核对人数。满员就停止本次操作，提醒申请者另选队伍。")),
      stepView(2, "队员", "交一份团队作品", "提交作品", "作品已交，回到项目看板。", () =>
        field("project", "作品名称", "折线地图") + field("gap", "还需要什么帮助？", "希望找两位试走者") +
        choice("file", "原型附件 · 模拟上传", ["检查通过", "上传失败", "暂不上传"]) +
        (value("file") === "上传失败" ? setChoice("file","检查通过","保留文字并重新上传") :
          note("同队成员共同维护一份作品。只有检查通过的附件能展示。")),
        {validate: () => value("file") === "上传失败" ? "附件未完成，请重试或先不上传。" : ""}),
      stepView(3, "普通成员", "项目路演", () => value("contest",true) ? "投给纸上车站" : "查看作品反馈",
        () => value("contest",true) ? "已投 1 票，剩余 2 票。" : "本场没有开启比赛。", () =>
        row(shown("project","折线地图"), shown("gap","希望找两位试走者"), value("file") === "暂不上传" ? "未上传附件 · 本队不能自投" : "原型附件可见 · 本队不能自投") +
        row("纸上车站", "其他队伍 · 纸质公交地图", value("contest",true) ? "可投票" : "仅展示")),
      stepView(3, "评委兼成员", "评审其他队伍的作品", () => value("contest",true) ? "提交评分" : "返回主办方",
        () => value("contest",true) ? "评委已提交。结果还未公开。" : "没有评分记录。", () =>
        value("contest",true) ? contestDecision() : note("比赛已关，只能浏览作品。"),
        {validate: () => value("contest",true) && value("target") === "我参与的项目" ? "不能给自己的项目打分，请选其他项目。" : ""}),
      stepView(3, "创建者", "收尾与公布", () => value("contest",true) ? "确认公布名次并结束" : "结束活动",
        () => value("contest",true) ? "名次已公布。活动结束后保留结果。" : "活动已结束，没有赛事结果。", () =>
        value("contest",true) ? row("公布前预览 · 虚构名次", "第 1 名　纸上车站", "顾言的评分 · " + shown("score","8 分") + "，最终名次为示例") :
          row("作品回顾", shown("project","折线地图"),"无比赛")),
      stepView(4, "参赛成员", "后来聊上了吗？", () => value("sent") ? "保存我的反馈" : "查看本场汇总", "反馈只计本人。", () =>
        !value("sent",false) ? note("这次没有发出介绍，不计为失败。仍然可以参加活动与查看成果。") :
        choice("met", "这次介绍的结果", ["聊了有帮助", "聊了没帮助", "没聊", "暂不回答"], "暂不回答") +
        note("接受介绍不会自动标成聊过。你的答案不展示给对方。")),
      stepView(4, "创建者", "看连接效果", "完成复盘", "已查看匿名连接汇总。", () =>
        connectionReport() + row("反馈口径", "去重统计确认聊过且有帮助的人。未答的记为未知。"))
    ]
  };
}
