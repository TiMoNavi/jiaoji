"use strict";

{
  const studio = globalThis.wireframe;
  const { state, value, escapeValue } = studio;
  const people = new Map();
  const mapMaker = {
    name: "林禾", title: "把陌生街区画成一眼看懂的路线",
    offer: "路线可视化与信息设计", work: "河岸导览手册",
    detail: "和两位同学一起走完校园步道。我重画了三个容易错过的岔路口，并把说明改成路标。",
    how: "先带一份现场草图来。我们沿路线走一遍，再把最难说清的地方画出来。",
    ask: "如何在一张纸上讲清楚换乘与方向？", context: "路线观察员 · 校园导览小组",
    motto: "在转弯之前，先把下一步讲清楚。"
  };
  const peers = {
    H: {
      name: "乔木", title: "让室内导航在拐角处也能跟上人",
      offer: "现场定位、路径校准和误差回放", work: "拐角导航",
      detail: "小组做过一套展厅导览原型。我负责记录行走轨迹，复核拐角前后的误差，并做了对照回放。",
      how: "带一条可能走错的路线来。一起走两次，分别记下看到的标记和定位结果。",
      ask: "展厅里为什么会出现一条穿过墙的路线？", context: "室内定位 · 原型开发",
      motto: "先走一遍，再决定调整哪一个点。"
    },
    S: {
      name: "白露", title: "把一场迎新剪成两分钟的故事",
      offer: "短片剪辑与时间轴整理", work: "开学第一站",
      detail: "负责把四个社团的演示片段编排成一支迎新短片，给主持人留出换场时间。",
      how: "先看粗剪，圈出必留镜头，再对齐字幕。", ask: "如何让旁白不压过实景声？",
      context: "社团影像组 · 剪辑", motto: "每个镜头只讲一件事。"
    },
    C: {
      name: "夏远", title: "从访谈里的停顿读懂一座城",
      offer: "访谈提纲与口述史记录", work: "车站旁的老街",
      detail: "公开报告展示了如何把地名、老店和人们日常的步行路线放进同一份访谈提纲。",
      how: "带一个具体问题过来，我们把它拆成几句容易回答的问话。",
      ask: "如何记录同一条街的不同叫法？", context: "田野方法 · 会议讲者", motto: "一条路可以有好几个名字。"
    },
    F: {
      name: "余星", title: "把循环包装的每次交接记清楚",
      offer: "再生材料的试样与批次追溯", work: "一只纸箱的回程",
      detail: "用一组虚构批次演示回收、抽检和复用三个节点，逐步核对纸样的来源。",
      how: "可以先看不含商业信息的空白表格，再一起核对流程。", ask: "样品试制前要留下哪些记录？",
      context: "循环包装 · 案例讲者", motto: "每批材料都有自己的来路。"
    },
    P: {
      name: "阿棠", title: "拍下纸桥弯曲前的一瞬间",
      offer: "手机慢动作拍摄与机位选择", work: "纸桥的一秒",
      detail: "用固定机位拍下纸桥的承重过程，记录桥面从平直到弯曲的变化。",
      how: "把纸桥放在窗边，先拍一次空镜，再一起加重量。", ask: "怎么拍到桥面最先变形的位置？",
      context: "纸艺爱好者 · 影像", motto: "慢一点，看得更清楚。"
    }
  };

  const members = {
    H: mapMaker, C: mapMaker,
    S: { name: "小林", title: "帮同学把课程短片的字幕对齐",
      offer: "字幕校对与听写", work: "新生的一天", detail: "给社团短片校对过字幕，标出了听不清的人名与时间点。",
      how: "先发一段示例音轨，一起确认术语和时间轴。", ask: "字幕太长时怎么分行？",
      context: "校园影像 · 字幕", motto: "听清每一句，再写下它。" },
    F: { name: "江宁", title: "把采购记录和回收记录对上",
      offer: "供应链对账与表格整理", work: "包装回收对账表", detail: "整理了一个不带客户资料的表格示例，用批次编号串起两端的记录。",
      how: "用虚构数据先走一轮，再决定双方能分享哪些字段。", ask: "怎样区分回收量和实际复用量？",
      context: "流程设计 · 包装", motto: "从两张表开始，核对一件事。" },
    P: { name: "小圆", title: "一张纸也能搭起一座桥",
      offer: "纸桥折叠与承重演示", work: "一页桥面", detail: "对比了三种折法，记录加上第一本书时桥面的变化。",
      how: "拿两张同样大小的纸，边折边比。", ask: "怎样让桥面不向中间塌？",
      context: "手作社 · 纸艺", motto: "先折出一道能撑住的棱。" }
  };

  members.X = {...mapMaker,name:"洛洛"};
  peers.X = {...peers.C,name:"阿初",context:"散步爱好者 · 街区观察"};

  const sessions = {
    H: { hub:6, need:"找能把定位误差缩小的伙伴", activities:["日程","签到","组队","项目看板","比赛","打卡","抽奖","广场"] },
    S: { hub:5, need:"找伙伴压缩迎新短片的片长", activities:["日程","签到","广场"] },
    C: { hub:2, need:"请教如何用访谈记录街区地名", activities:["日程","签到","广场"] },
    F: { hub:5, need:"学习再生纸样品的批次追溯", activities:["日程","签到","广场"] },
    P: { hub:2, need:"找人拍下纸桥受力的瞬间", activities:["签到","打卡","抽奖","广场"] },
    X: { hub:0, need:"找熟悉街区旧地名的人", activities:["广场"] }
  };

  function identify(scene, position, path) {
    state.scene = scene;
    state.position = position;
    state.path = path;
    const key = model().name;
    if (!people.has(key)) people.set(key, { draft: {}, live: null, offered: true });
    state.person = people.get(key);
  }

  function forget(scene) {
    const member = scene===state.scene ? model() : members[scene];
    people.delete(member.name);
  }

  function model() {
    if (state.scene==="S" && value("method")==="只填学号" && value("student")==="T02") {
      return {...members.S,name:"小谷"};
    }
    return members[state.scene];
  }

  function snapshot() {
    const person = model();
    const hasMaterial = value("cvMaterial","作品") !== "暂时没有";
    const profile = {
      ...person, name: value("cvName",value("nickname",person.name)).trim(),
      title: value("cvTitle",person.title).trim(), offer: value("cvOffer",person.offer).trim(),
      work: hasMaterial && value("cvDetail",person.detail).trim() ? person.work : "",
      context: hasMaterial ? person.context : "", motto: hasMaterial ? person.motto : "",
      detail: value("cvDetail",hasMaterial ? person.detail : "").trim(),
      how: value("cvHow",person.how).trim(), ask: value("cvKeepTopic",true) ? person.ask : "",
      photo: value("cvPhoto","先不放照片") === "使用示例照片",
      placement: value("cvPlacement","关于我"), age:value("cvAccount","已确认成年"),
      publicWork: value("cvPublicWork",true), publicPhoto: value("cvPublicPhoto",false),
      publicPage: value("cvPublic",true), allowMatch:value("cvAllowMatch",true),
      short: value("cvShape","完整") === "精简"
    };
    if (state.scene==="P" && value("cvKind")==="只写兴趣") {
      const interest = value("cvInterest","折纸桥").trim();
      Object.assign(profile,{interest, title:value("cvHobbyTitle","喜欢"+interest).trim(),
        ask:value("cvHobbyTopic").trim(), work:"",detail:"",offer:"",how:"",context:"",motto:"",short:false});
    }
    return profile;
  }

  function forReader(page, visitor = false, short = false) {
    if (!page || (visitor && (!page.publicPage || page.age!=="已确认成年"))) return null;
    const profile = { ...page };
    if (visitor) {
      profile.photo = page.publicPhoto && page.photo;
      if (!page.publicWork) profile.work = profile.detail = "";
    }
    if (short || page.short) {
      for (const field of ["work","detail","ask","context","motto"]) profile[field] = "";
    }
    if (!profile.work && !profile.detail && profile.placement==="经历配图") profile.photo = false;
    return profile;
  }

  function memberNeed() {
    const saved = state.answers.savedNeed;
    if (saved?.scope!=="本场成员可见") return "";
    return studio.row("此人在本场需要",escapeValue(saved.text),"仅本场展示，不属于个人主页。");
  }

  function scope() {
    return value("needScope",state.scene === "F" ? "只用于推荐" : "本场成员可见");
  }

  function address(page = "", via = "") {
    const base = "#" + state.scene + "/" + state.position;
    return page ? base + "/" + page + (via ? "/" + via : "") : base;
  }

  function jump(page, label, via = "", style = "") {
    return `<a href="${escapeValue(address(page,via))}" class="button ${style}">${label}</a>`;
  }

  function original() {
    return "#" + state.scene + "/" + sessions[state.scene].hub;
  }

  Object.assign(studio,{ mapMaker, peers, sessions, identify, forget, model, snapshot, forReader, scope, memberNeed, address, jump, original });
}
