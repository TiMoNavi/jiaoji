"use strict";

{
  const app = globalThis.wireframe;
  const { row, state, value, note, shown, setChoice } = app;
  const locations = {
    H:"创作工坊一楼 · 入口签到台", S:"教学楼一层 · 领材料处", C:"分场签到 · 对应报告厅门口",
    F:"会议中心 · 主厅入口", P:"纸艺教室 · 长桌区"
  };
  const plaza = {
    S:["老师的课堂小结","纸模型折叠示范和课堂材料说明。仅教师发帖。"],
    H:["活动相册","折线队的试走记录和一楼展厅的演示照片。"],
    C:["田野方法会 · 桌号","中庭一号桌聊访谈，二号桌聊样本整理。"],
    F:["展位图 · 再生纸 A3","从一层南侧入口直走，第三排左侧。"],
    P:["相册 · 大家的纸桥","一页桥面、三角支架和卷纸桥墩。"],
    X:["路线图 · 广场置顶","车站北广场 → 旧街上的三处招牌 → 石桥北侧。"]
  };

  function schedule(p) {
    const times = p.agenda.map(([when,name,where])=>row(when+" · "+name,where)).join("");
    if (state.scene!=="C") return times;
    if (p.id==="break") return row("中庭交流桌","一号桌聊访谈，二号桌聊样本整理。")+times;
    const saved = value("bookmark",value("talk","田野访谈"));
    return times+row("10:00 · 收藏报告",shown("bookmark",saved),"只记录选择，不代替分场签到。") +
      '<div class="choices">'+["田野访谈","样本整理"].map(t=>setChoice("bookmark",t,"收藏"+t)).join("")+'</div>'+
      row(saved==="田野访谈" ? "夏远 · 田野访谈" : "言秋 · 样本整理",p.id==="after" ?
        "公开提纲 · 样本来源、记录过程与资料归档。" : "打开报告简介，记下感兴趣的话题。");
  }

  function board(p) {
    const scene = state.scene;
    if (scene==="F" && p.id==="after") return row("案例汇总","再生纸样品如何追溯批次 · 讲者公开摘要。");
    if (scene==="X" && p.id==="wrap") {
      return row("沿途观察","窗框上还留着旧站名。","虚构帖子，仅本场可见。")+
        (value("observed") ? note("已在这次试走的广场展示。") : setChoice("observed","yes","发布示例观察"));
    }
    if (scene==="P" && p.id!=="after") return row("造桥玩法","每人三张纸，折好后到测试台挑战承重。");
    if (scene==="H" && p.id!=="after") return row("折线队 · 招募","欢迎来一楼导览台试走我们的作品。");
    if (scene==="F" && p.id!=="expo") return row("材料溯源圆桌","讨论材料批次的交接，请不要展示客户信息。");
    return row(...plaza[scene]);
  }

  function entryLink(name,p) {
    const scene = state.scene;
    if (p.id==="after" || name==="签到" && scene==="C") return "";
    const jump = {
      H:{ 签到:9, 组队:14, 项目看板:16, 比赛:17 },
      S:{ 签到:7 }, C:{ 签到:5 }, P:{ 签到:3, 打卡:5, 广场:4 }
    }[scene]?.[name];
    if (jump===undefined) return "";
    const step = app.stories[scene].steps[jump];
    return `<a class="button" href="#${scene}/${jump}">试走 · ${step.role} · ${step.title} →</a>`;
  }

  function activityPreview(name,p) {
    const label = {项目看板:"作品",比赛:"投票"}[name] || name;
    const i = app.tools.findIndex(([key])=>key===label);
    const status = p.tools[i];
    if (status.startsWith("-")) return note(status.slice(1)+"。现在可以先看规则。");
    const head = row(label+" · "+status.replace(/^!/,""),p.goal,"本阶段的建议，不影响你使用已开放的板块。");
    if (name==="日程") return head+schedule(p);
    const body = {
      广场:()=>board(p),
      签到:()=>row(locations[state.scene],"记录只属于你本人，缺漏可以找工作人员核对。"),
      组队:()=>row("折线队 · 方向是室内导览","可直接浏览和申请，只有推荐队友需要发布画像。"),
      项目看板:()=>row("折线地图","从平面图上找出最容易走错的三个转角。"),
      比赛:()=>row("纸上车站",p.id==="after" ? "比赛已结束，结果已公布。" : "路演进行中，不可投本人队伍。"),
      打卡:()=>row(state.scene==="P" ? "完成承重挑战" : "第 1 项 · 领取材料","以工作人员核实为准。"),
      抽奖:()=>row(state.scene==="P" ? "折纸工具包" : "创作材料包",p.id==="after" ? "已开奖，可查奖单。" : "已签到且完成指定任务即可参加。")
    };
    if (p.id==="after" && ["组队","打卡","签到"].includes(name)) return head+note("只可回看本人的活动记录。");
    if (name==="签到" && p.to==="icebreaker" && value("bridgeCheckedIn")) return head+body[name]();
    return head+body[name]()+entryLink(name,p);
  }

  app.activityPreview = activityPreview;
}
