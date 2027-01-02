"use strict";

{
  const app = globalThis.wireframe;
  const { state, value, field, note, row, lead, toggle, choice, setChoice,
    model, sessions, scope, snapshot, forReader, jump, address, paper } = app;
  const steps = ["start","interview","collaborate","photo","proof"];
  const headings = ["先交资料，做一分钟快填","聊一聊你亲手做的事","怎样和你一起做事？","选一张照片","确认这次要发布的内容"];
  const actions = ["保存草稿，开始访谈","确认这一段，继续聊","去选照片","核对整页","本人确认发布"];

  function needEditor() {
    return field("localNeed","我需要 · 只存本场",sessions[state.scene].need,{optional:true}) +
      choice("needScope","谁能看到这条需要？",["本场成员可见","只用于推荐"],scope()) +
      note((scope()==="只用于推荐" ? "只用于挑选，不向他人提及或暗示。" :
        "同场成员可在本场查看。点“只用于推荐”即可隐藏原文。") +
        " 两种设置都不会写进个人主页、分享链接或图片。");
  }

  const interestMode = () => state.scene==="P" && value("cvKind")==="只写兴趣";

  function firstStep() {
    const material = value("cvMaterial","作品");
    const prompt = {
      "作品":"已选作品《"+model().work+"》。只取你确认的贡献。",
      "简历":"已选虚构简历 · 项目经历一栏。稍后请你核对分工。",
      "链接":"只模拟本人提供的作品页，不访问网络，不搜索姓名。",
      "暂时没有":"可以从一次小经历聊起。不会凭空补出项目。"
    };
    const personal = state.scene==="P" ? choice("cvKind","介绍自己的方式",["介绍能做的事","只写兴趣"]) : "";
    const materialField = interestMode() ? note("这次不用交文件。兴趣经你确认发布后，可以用来找同好。") :
      choice("cvMaterial","选择虚构资料",Object.keys(prompt)) + lead(prompt[material]);
    return row("画像助手 · 固定示例","先给我一份简历、作品或链接吧。没有文件也可以从一件做过的小事聊起。") +
      personal + materialField +
      field("cvName","主页显示名",value("nickname",model().name)) +
      (interestMode() ? field("cvInterest","我喜欢什么","折纸桥") : field("cvOffer","我能提供",model().offer)) +
      needEditor() +
      note("快填只保存草稿和本场需要。发布前仍无法使用推荐，已发布的旧版不受补充草稿影响。");
  }

  function firstRound() {
    if (interestMode()) {
      return row("画像助手 · 第 1 轮","你最喜欢哪种玩法？","不用证明自己擅长，也不需要作品。") +
        field("cvHobbyTitle","我想用哪句话介绍自己？","喜欢"+value("cvInterest","折纸桥"));
    }
    const material = value("cvMaterial","作品");
    return row("画像助手 · 第 1 轮",material==="暂时没有" ?
      "想想最近一次帮上别人忙的经历，你具体做了什么？" :
      "《"+model().work+"》里，哪一部分是你自己做的？",
      "来源 · "+material+"。只说可以核对的事实。") +
      field("cvDetail","我的回答 · 可改写或清空",material==="暂时没有" ? "" : model().detail,{long:true,optional:true}) +
      field("cvTitle","我想用哪句话介绍自己？",model().title) +
      note("输入时会同步更新右侧或下方的初稿。没有证据的成果可清空，团队项目不写成独立完成。");
  }

  function nextRound() {
    if (interestMode()) {
      return row("画像助手 · 第 2 轮","希望和同好聊点什么？","只想看看也没关系。没写的技能和经历不会显示。") +
        field("cvHobbyTopic","可选话题","",{optional:true});
    }
    return row("画像助手 · 第 2 轮","如果有人来请教，哪种合作方式对你最省力？","可随时返回上一轮改写。") +
      field("cvHow","我的回答",model().how,{long:true}) +
      row("助手建议的话题",model().ask,"根据虚构回答提出，等本人核对。") +
      toggle("cvKeepTopic","确认保留这一条，取消勾选即拒绝") +
      choice("cvShape","希望保留哪些栏目？",["完整","精简"]) +
      note("精简版保留一句话、能帮的事与合作方式，收起作品和建议话题。");
  }

  function photoStep() {
    const photo = value("cvPhoto","先不放照片");
    const items = ["关于我","照片墙"];
    if (snapshot().detail && !snapshot().short) items.push("经历配图");
    const choiceOfPlace = items.includes(value("cvPlacement")) ? value("cvPlacement") : items[0];
    if (photo==="使用示例照片") state.person.draft.cvPlacement = choiceOfPlace;
    const placed = photo==="使用示例照片" ?
      choice("cvPlacement","放在哪里？",items,choiceOfPlace) +
      lead("使用仓库已有的虚构插图，只用于演示照片摆放，不推测身份或能力。") :
      lead("没有照片也能发布。“关于我”和“联系我”沿用说明书默认插图。");
    return row("画像助手 · 照片","最后，选一张愿意展示的照片吧。","可以跳过，不读你的相册。") +
      choice("cvPhoto","照片处理",["先不放照片","使用示例照片","模拟处理失败"]) +
      (photo==="模拟处理失败" ? note("没有上传成功。草稿已保留，可重试或选“先不放照片”。") +
        setChoice("cvPhoto","使用示例照片","用示例照片重试") : placed);
  }

  function proof() {
    const data = snapshot();
    const check = interestMode() ? "只核对姓名、介绍、兴趣和自选话题。没有填写技能或作品。" :
      "姓名、介绍、能提供的帮助和合作方式由你发布。";
    return row("逐项核对",check,"素材与访谈原文留在草稿里。") +
      choice("cvAccount","试走 · 模拟账号年龄状态",["已确认成年","年龄未知","未满 18 岁"]) +
      (data.age!=="已确认成年" ? note("当前仅限场内。年龄未知的场外分享办法等产品方确认。") : "") +
      toggle("cvPublic","允许未登录访客打开公开主页（仅已确认成年生效）") +
      (data.publicPage && data.detail && !data.short ? toggle("cvPublicWork","作品与本人分工也对访客公开") : "") +
      (data.publicPage && data.photo ? toggle("cvPublicPhoto","示例照片也对访客公开",false) : "") +
      (data.publicPage && data.age==="已确认成年" ? note("访客和长图共用公开范围。取消公开后，示例分享和长图入口收起。") : "") +
      toggle("cvAllowMatch","允许其他参加者在推荐里看到我的已发布画像") +
      note("本场需要另外保存。发布不代表公开联系方式。授权范围还受账号年龄和活动权限限制。") +
      choice("cvReadAs","发布前预览",["同场成员","未登录访客"]);
  }

  function preview(stage) {
    const person = snapshot();
    if (stage<3) person.photo = false;
    if (stage<2) person.short = false;
    if (stage<2) person.how = person.ask = person.motto = "";
    if (stage<1) person.detail = person.work = person.title = person.context = "";
    const page = forReader(person,stage===4 && value("cvReadAs")==="未登录访客");
    return page ? paper(page,"mobile") : note("未开放公开主页。访客只会看到不可用提示。");
  }

  function buildScreen(stage,via) {
    const fields = [firstStep,firstRound,nextRound,photoStep,proof];
    const previous = stage ? jump(steps[stage-1],"上一步",via) : jump("","返回活动");
    const button = stage===4 && via ? "本人确认发布，返回推荐" : actions[stage];
    const title = interestMode() ? [headings[0],"聊聊喜欢的玩法","想聊哪些话题？"][stage] : "";
    return `<section class="studio-grid">
      <form id="maker" class="panel" tabindex="-1" autocomplete="off">
        <div class="meta">我的画像 ${stage+1} / 5 · ${state.person.live ? "补充草稿" : "首次制作"}</div>
        <h1 tabindex="-1">${title || headings[stage]}</h1>
        <button class="preview-switch" type="button" data-scroll="preview">跳到实时初稿 ↓</button>
        <div class="body">${fields[stage]()}</div>
        <div id="error" role="alert" tabindex="-1"></div>
        <div class="actions">${previous}<button type="submit" class="primary">${button} →</button></div>
      </form>
      <div class="progress-paper"><div class="meta">实时预览 · 草稿仅本人可见</div>
        <div id="preview" tabindex="-1">${preview(stage)}</div>
        <button type="button" class="preview-switch" data-scroll="maker">↑ 回到正在填写的内容</button></div></section>`;
  }

  function editNeed() {
    return `<form id="maker" class="panel narrow">
      <h1 tabindex="-1">更新本场需要</h1><div class="body">${needEditor()}</div>
      <div id="error" role="alert" tabindex="-1"></div>
      <div class="actions">${jump("","回到场内")}<button type="submit" class="primary">确认本场设置</button></div></form>`;
  }

  function saveNeed() {
    const current = value("localNeed",sessions[state.scene].need).trim();
    state.answers.savedNeed = current ? { text:current,scope:scope() } : null;
  }

  function advanceBuilder(page,via) {
    if (page==="need") {
      saveNeed();
      return address("home");
    }
    const stage = steps.indexOf(page);
    if (stage===0) saveNeed();
    if (stage<4) {
      state.person.step = steps[stage+1];
      return address(steps[stage+1],via);
    }
    const result = snapshot();
    if (state.person.step!=="proof") return address("start",via);
    state.person.live = Object.freeze(result);
    state.person.from = state.scene;
    state.person.step = "";
    state.person.offered = result.allowMatch;
    return via==="main" ? address() : address(via || "home");
  }

  function builderError(page) {
    if (page==="photo" && value("cvPhoto")==="模拟处理失败") return "请重试照片或选择先不放。";
    if (page==="proof") {
      const draft = snapshot();
      const required = interestMode() ? [draft.name,draft.title,draft.interest] : [draft.name,draft.title,draft.offer,draft.how];
      if (!required.every(Boolean)) return "还有内容没填好，返回上一步补齐。";
      if (state.person.step!=="proof") return "请先按顺序完成资料与核对，再由本人发布。";
    }
  }

  function refreshPreview() {
    const view = document.getElementById("preview");
    if (view) view.innerHTML = preview(steps.indexOf(app.studioPath()[0]));
  }

  function nextPage() {
    return state.person.step || "start";
  }

  Object.assign(app,{steps,buildScreen,editNeed,refreshPreview,nextPage,builderError,advanceBuilder});
}
