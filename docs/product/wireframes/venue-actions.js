"use strict";

{
  const app = globalThis.wireframe;
  const { state, value, stories, sessions, address, currentPhase } = app;

  function switcher() {
    const choices = Object.entries(sessions).map(([key,{hub}])=>{
      const current = key===state.scene;
      const caption = key==="X" ? "模板预览" : current ? "正在查看" : stories[key].type;
      return `<a href="#${key}/${hub}" ${current ? 'aria-current="page"' : ""}>
        ${stories[key].name}<span>${caption}</span></a>`;
    });
    return `<p>试走时可切到另一位已入场的成员。林禾在黑客松与会议沿用本人画像。</p>
      <div class="switch-list">${choices.join("")}</div><a href="#home">返回五场试走</a>`;
  }

  function inbox(p) {
    const read = value("read-"+p.id,false);
    const extra = ["活动安排已发布","更早","时间和地点以最新通知为准，请留意活动主页。"];
    const request = p.to==="requests" ? '<button type="button" data-popup="requests">查看认识请求</button>' : "";
    return `<div class="news">${app.newsRows([...p.news,extra])}</div>
      <div class="modal-actions">${request}<button type="button" data-mark ${read ? "disabled" : ""}>
        ${read ? "全部已读" : "全部标为已读"}</button></div>`;
  }

  function timetable(p) {
    const others = [1,2,3].map(index=>{
      const phase = app.phaseAt(index);
      const [when,title,room] = phase.agenda[0];
      return [phase.id===p.id ? when : phase.label,title,room];
    });
    const last = app.phaseAt(3).agenda[1];
    others.push(last);
    if (p.id==="after") others.push(...p.agenda);
    return `<div class="agenda">${app.agendaRows(others)}</div>
      <p>${p.tools[0]==="未开启" ? "主办方提供的简要安排，本场没有单独的日程板块。" :
        `<a href="${address("activity","日程")}">打开日程</a>`}</p>`;
  }

  function requests() {
    const choices = ["requestOne","requestTwo"].map((key,i)=>{
      const name = ["乔木","言秋"][i];
      const saved = value(key);
      const buttons = ["同意","忽略"].map(action=>
        `<button type="button" data-reply="${key}" data-response="${action}">${action}</button>`);
      return `<div class="request-line"><b>${name}</b>
        ${saved ? `<span>已${saved}</span>` : buttons.join("")}</div>`;
    });
    return `<p>只处理在场时收到的请求。双方都同意后，才会按授权展示联系方式。</p>
      ${choices.join("")}<p>虚构演示，不会发送真实消息。</p>
      <div class="modal-actions"><button type="button" data-popup="helpful">说说哪些聊得有用</button></div>`;
  }

  function feedback(key,options) {
    const buttons = options.map(item=>`<button type="button" data-reply="${key}"
      data-response="${item}" aria-pressed="${value(key)===item}">${item}</button>`);
    return `<p>由你本人选择，可以修改。这里只保存在这次试走里。</p><div class="modal-actions">
      ${buttons.join("")}</div><p role="status">${value(key) ? "已记录 · "+app.shown(key) : ""}</p>`;
  }

  function popupContent(kind,p) {
    switch (kind) {
      case "switch": return ["切换活动",switcher()];
      case "poster": return ["完整海报",app.eventPoster("full")];
      case "news": return ["全部通知",inbox(p)];
      case "agenda": return ["全部环节",timetable(p)];
      case "requests": return ["认识请求",requests()];
      case "feedback": return ["这节课怎么样？",feedback("lesson",["值得再来","还可以","需要改善","暂不回答"])];
      case "helpful": return ["后来聊上了吗？",feedback("helpful",["没聊","聊了没帮助","聊了有帮助","暂不回答"])];
      default: return ["暂未开放",`<p>${app.tools[kind][0]} · ${p.tools[kind].slice(1)}。请稍后再来。</p>`];
    }
  }

  const questions = [
    ["突然放假","明天突然放假，你最想怎么过？","拼一拼你们的计划，会是怎样的一天？"],
    ["小小快乐","最近哪件小事，让你忍不住笑了一下？","这里有什么东西，也能让你们会心一笑？"],
    ["隐藏技能","开堂五分钟的小课，你会教什么？","现场试一试，你们会怎么教对方第一步？"]
  ];

  function icebreaker(index=0,turn=0) {
    const [topic,question,followUp] = questions[index];
    const [title,hint,next] = [
      ["你先来","说说怎么称呼你，再聊聊这道题。","换朋友回答"],
      ["朋友来答","把手机递给新朋友，听听对方怎么说。","看看追问"],
      ["一起聊聊","把你们刚才的答案放在一起想一想。","再来一题"]
    ][turn];
    const more = (index+1)%questions.length;
    const last = turn===2;
    return ["破冰问答",`<p>邀请一位新朋友，轮流答同一道题。</p>
      <div class="ice-question"><b>${last ? "追问" : topic}</b>
        <h3 tabindex="-1">${last ? followUp : question}</h3></div>
      <strong>${title}</strong><p>${hint}</p>
      <div class="modal-actions ice-actions">
        <button type="button" data-ice="${last ? index : more}" data-turn="0">${last ? "看原题" : "换一题"}</button>
        <button type="button" data-ice="${last ? more : index}" data-turn="${last ? 0 : turn+1}">${next}</button>
      </div><p class="ice-note">只管当面聊，回答不会被记录。</p>`];
  }

  function popup(kind,index,turn) {
    const modal = document.getElementById("venue-modal");
    const playing = kind==="icebreaker";
    const [title,body] = playing ? icebreaker(index,turn) : popupContent(kind,currentPhase());
    modal.innerHTML = `<div class="head"><h2 id="venue-title">${title}</h2>
      <button type="button" data-close>${playing ? "返回活动" : "关闭"}</button></div>${body}`;
    if (!modal.open) modal.showModal();
    modal.querySelector(playing ? "h3" : "[data-close]").focus({preventScroll:true});
  }

  function slot(i,p) {
    const status = p.tools[i];
    if (status==="未开启") return;
    if (status.startsWith("-")) return popup(i);
    const name = app.tools[i][0];
    const target = {作品:"项目看板",投票:"比赛"}[name] || name;
    location.hash = address("activity",target);
  }

  function follow(p) {
    if (p.to==="profile") {
      location.hash = app.profileTarget();
      return;
    }
    const i = app.tools.findIndex(([name])=>name===p.to);
    if (i<0) popup(p.to);
    else slot(i,p);
  }

  function changePhase(id,render) {
    const position = window.scrollY;
    state.answers.hubPhase = id;
    state.path = ["stage",id];
    history.replaceState(null,"",address("stage",id));
    render(false);
    const phase = document.querySelector(".phases .here");
    phase.focus({preventScroll:true});
    window.scrollTo(0,position);
  }

  function tab(name,p) {
    if (name==="top") return window.scrollTo(0,0);
    if (name==="news") return popup("news");
    if (name==="profile") location.hash = app.profileTarget();
    if (name==="find") location.hash = address(p.via);
  }

  function respond(button) {
    const { reply, response } = button.dataset;
    state.answers[reply] = response;
    if (reply.startsWith("request")) {
      document.querySelector(".main-action").textContent = currentPhase().action;
      return popup("requests");
    }
    popup(reply==="lesson" ? "feedback" : "helpful");
  }

  function venueClick(button,render) {
    if (!button.closest(".venue") || button.closest(".walk-tools")) return false;
    const p = currentPhase();
    const { phase, tab:target, popup:kind, slot:i, reply } = button.dataset;
    if (phase) changePhase(phase,render);
    else if (kind) popup(kind);
    else if (target) tab(target,p);
    else if (i!==undefined) slot(i,p);
    else if (button.hasAttribute("data-checkin")) slot(1,p);
    else if (button.hasAttribute("data-ice")) popup("icebreaker",Number(button.dataset.ice),Number(button.dataset.turn));
    else if (reply) respond(button);
    else if (button.hasAttribute("data-goal")) follow(p);
    else if (button.hasAttribute("data-close")) button.closest("dialog").close();
    else if (button.hasAttribute("data-mark")) {
      state.answers["read-"+p.id] = true;
      document.querySelector(".bell b")?.remove();
      document.querySelector(".bell").setAttribute("aria-label","通知，全部已读");
      popup("news");
    }
    return true;
  }

  document.addEventListener("click",event=>{
    if (event.target.closest(".hub > .event-poster") && !event.target.closest("button")) popup("poster");
  });

  app.venueClick = venueClick;
}
