"use strict";

{
  const app = globalThis.wireframe;
  const { templates, state, stories, sessions, address, value, nextPage, icon } = app;
  const dot = `<span class="dot">${icon("M5 12.5l4.5 4.5L19 7.5",12)}</span>`;
  const at = (i, index) => i<index ? "past" : i===index ? "here" : "";

  stories.X = { type:"自定义", name:"街角散步", preview:true,
    steps:[app.stepView(0,"同行者","活动首页 · 街角散步","返回场景","",hub)] };

  function phaseIndex() {
    const list = templates[state.scene];
    const chosen = state.path[0]==="stage" ? state.path[1] : "";
    if (chosen && list.some(p=>p.id===chosen)) state.answers.hubPhase = chosen;
    const index = list.findIndex(p=>p.id===value("hubPhase"));
    return Math.max(0,index);
  }

  function pending() {
    return ["requestOne","requestTwo"].filter(k=>!value(k)).length;
  }

  function adjustHackathon(p) {
    if (p.id==="team" || p.id==="signup") {
      const line = p.agenda[p.id==="team" ? 0 : 1];
      line[2] = line[2].replace("09:00",value("startSlot","09:00"));
    }
    if (!value("games",true)) p.tools[5] = p.tools[6] = "未开启";
    if (!value("contest",true)) {
      p.tools[4] = "未开启";
      if (p.id==="demo") {
        Object.assign(p,{goal:"看路演，了解大家的作品",action:"看作品",to:"作品",left:"17:30 路演结束",
          steps:["提交作品","听作品演示","记下想交流的作者"]});
        p.tools[3] = "!看作品";
        p.news[0] = ["公开路演已开始","16:35","本场只展示作品，不设投票。"];
        p.agenda[1][1] = value("games",true) ? "抽奖与自由交流" : "作品交流";
      }
      if (p.id==="after") p.news[1] = ["作品已汇总","17:45","回看所有队伍的作品。"];
    }
    if (p.id==="after") {
      p.action = pending() ? "处理 "+pending()+" 个请求" : "回看交流，留反馈";
      if (!value("contest",true)) p.steps[0] = "回看作品";
    }
  }

  function adjustConference(p) {
    if (!["checkin","session"].includes(p.id)) return;
    const first = value("talk","田野访谈")==="田野访谈";
    const talk = first ? "田野访谈" : "样本整理";
    const room = value("room")==="丁厅" ? "丁厅" : "丙厅";
    const report = p.agenda[p.id==="checkin" ? 1 : 0];
    report[2] = report[2].replace("丙厅与乙厅",first ? room+"与乙厅" : "甲厅与"+room);
    if (p.id==="checkin") p.news[0] = [talk+"改到"+room,"09:32","时间不变，请在"+room+"门口签到。"];
  }

  function phaseAt(index) {
    const p = structuredClone(templates[state.scene][index]);
    if (state.scene==="H") adjustHackathon(p);
    if (state.scene==="C") adjustConference(p);
    if (p.to==="profile" && state.person.live) {
      p.goal = "看看你的画像，准备入场";
      p.steps = ["已获得入场资格","沿用已发布的画像","按需补充本场需要"];
      p.action = "查看我的画像";
    } else if (p.to==="profile" && state.person.step) p.action = "继续做画像";
    if (!value("finder",true) && p.via==="talk") p.via = "discover";
    if (p.to==="icebreaker" && p.tools[1]==="!去签到" && value("bridgeCheckedIn")) p.tools[1] = "!已签到";
    if (state.scene==="P" && value("posting")==="仅主办方" && p.id==="group") p.tools[7] = "看纸桥";
    return p;
  }

  function currentPhase() {
    return phaseAt(phaseIndex());
  }

  function questSteps(p) {
    return p.steps.map((item,i)=>{
      if (p.to!=="icebreaker" || i!==0) return `<li class="${at(i,1)}">${dot}<span>${item}</span></li>`;
      if (p.tools[1]==="未开启") return `<li>${dot}<span>邀请一位新朋友</span></li>`;
      const checked = p.tools[1]==="!已签到";
      return `<li class="${checked ? "past" : ""}">${dot}
        <button type="button" data-checkin>${checked ? "已签到，查记录" : item} ↗</button></li>`;
    }).join("");
  }

  function progress(p) {
    const index = phaseIndex();
    const list = templates[state.scene].map((step,i) =>
      `<li><button type="button" data-phase="${step.id}" class="${at(i,index)}"
        ${i===index ? 'aria-current="step"' : ""} aria-label="第 ${i+1} 阶段，${step.label}">
        ${dot}<span>${step.label}</span></button></li>`).join("");
    return `<section class="card stage" aria-label="当前阶段">
      <ol class="phases" aria-label="试走时点阶段名可以切换">${list}</ol>
      <div class="quest-top"><b>本阶段主线 · ${index+1}/5</b><span>${p.left}</span></div>
      <h2 id="quest" aria-live="polite">${p.goal}</h2>
      <ol class="steps">${questSteps(p)}</ol>
      <button type="button" class="main-action" data-goal>${p.action}</button></section>`;
  }

  function profileTarget() {
    return address(state.person.live ? "home" : nextPage());
  }

  function profileFeature(p) {
    const { live, from, step } = state.person;
    const copy = !live ? (step ? "草稿已保留，继续完善" : "从资料与几轮访谈开始") :
      from!==state.scene ? "沿用已有主页，不用重做" : p.id==="after" ? "补上这次的经历" : "已发布，可以分享";
    return `<a class="profile hub-profile" href="${profileTarget()}">
      <strong>我的画像</strong><small>${copy}</small>
      <img src="../../../apps/app/public/avatars/default-rect.png" alt="">
      <em>${live ? "查看" : step ? "继续" : "去做"}</em></a>`;
  }

  function findFeature(p) {
    const locked = !state.person.live;
    const via = p.via;
    const lock = icon("M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3",20);
    const tips = p.tags.map(t=>`<span>${t}</span>`).join("");
    const caption = p.id==="after" ? "回看记录" : {team:"找队友",talk:"说说需求",discover:"看看是谁"}[via];
    const copy = locked ? `<small>${p.find}。先做画像，再看推荐。</small><em>${lock}发布后打开</em>` :
      `<small>${p.find}</small><span class="chips">${tips}</span><em>${caption}</em>`;
    return `<a class="find ${locked ? "locked" : ""}" href="${locked ? address(nextPage(),via) : address(via)}">
      <strong>帮我找人</strong>${copy}</a>`;
  }

  function shortcuts(p) {
    const slots = app.tools.map(([name,d],index)=>{
      const status = p.tools[index];
      if (status==="未开启") return "";
      const style = {"!":"hot","-":"later"}[status[0]] || "";
      return `<button type="button" data-slot="${index}" class="${style}">
        <i>${icon(d)}</i><b>${name}</b><span>${status.replace(/^[!-]/,"")}</span></button>`;
    }).filter(Boolean);
    if (!slots.length) return "";
    return `<nav class="card tools" aria-label="活动功能" data-count="${slots.length}">${slots.join("")}</nav>`;
  }

  function newsRows(items) {
    return items.map(([title,time,body])=>`<div class="row">
      <b>${title}</b><time>${time}</time><p>${body}</p></div>`).join("");
  }

  function agendaRows(items) {
    return items.map(([when,title,place])=>`<div class="row"><span class="${when==="现在" ? "live" : ""}">
      ${when}</span><div><b>${title}</b><p>${place}</p></div></div>`).join("");
  }

  function bulletins(p) {
    const title = phaseIndex()===0 ? "接下来" : p.id==="after" ? "活动回顾" : "正在进行";
    return `<div class="bulletins">
      <section class="card news"><div class="head"><h2>通知</h2>
        <button type="button" data-popup="news" aria-label="全部通知">全部</button></div>
        ${newsRows(p.news)}</section>
      <section class="card agenda"><div class="head"><h2>${title}</h2>
        <button type="button" data-popup="agenda" aria-label="全部环节">全部</button></div>
        ${agendaRows(p.agenda)}</section></div>`;
  }

  function tabs() {
    const targets = ["top","find","news","profile"];
    const links = app.tabs.map(([name,d],i)=>
      `<button type="button" data-tab="${targets[i]}" ${i ? "" : 'aria-current="page"'}>${icon(d)}${name}</button>`);
    return `<nav class="tabs" aria-label="主导航">${links.join("")}</nav>`;
  }

  function hub() {
    const p = currentPhase();
    const unread = value("read-"+p.id,false) ? 0 : p.news.length;
    return `${app.eventPoster("cover",unread)}
      <div class="venue-body">${progress(p)}
        <section class="features" aria-label="特色功能">${profileFeature(p)}${findFeature(p)}</section>
        ${shortcuts(p)}${bulletins(p)}</div>
      <dialog id="venue-modal" aria-labelledby="venue-title"></dialog>`;
  }

  function venueScreen(story,menu,button,receipt) {
    const end = story.preview ? "" : `${menu}<form id="action">
        <button type="button" data-back>上一步</button><button type="submit">${button} →</button></form>`;
    return `<div class="venue hub">${hub()}<section class="walk-tools" aria-label="线框图试走控制">
      <strong>虚构场景 · ${story.steps[state.position].role}</strong>
      <p>点阶段名查看各段主线，只改变演示时间。主线可跳过，普通活动照常参加。</p>
      ${receipt ? `<small role="status">${receipt}</small>` : ""}
      ${end}<div class="walk-links"><a href="#home">回到五场试走</a>
      <a href="${address("discover")}">发现页</a><a href="${address("talk")}">对话找人</a>
      ${state.scene==="H" ? `<a href="${address("team")}">从队伍找人</a>` : ""}
      <button type="button" data-restart>重走本场</button></div>
      </section>${tabs()}</div>`;
  }

  function directHubs() {
    const links = Object.entries(sessions).map(([key,{hub}])=>
      `<a href="#${key}/${hub}">${stories[key].type} ↗</a>`);
    return `<div class="venue-links"><strong>直接看入场后的主页</strong>
      <p>点五个阶段名切换主线。前五场能完整试走，另附自定义模板。</p>
      <div>${links.join("")}</div></div>`;
  }

  Object.assign(app,{ hub,venueScreen,directHubs,phaseIndex,phaseAt,currentPhase,newsRows,agendaRows,profileTarget });
}
