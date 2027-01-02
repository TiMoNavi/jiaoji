"use strict";

{
  const app = globalThis.wireframe;
  const { state, sessions, entryNames, stories, address, original, steps, nextPage,
    buildScreen, editNeed, showSharing, peerPage, recommendation, ordinary, builderError, advanceBuilder } = app;
  const sharing = ["home","poster","guest","share","withdraw"];

  function legalPage(request) {
    if (!request) return "";
    if (Object.hasOwn(entryNames,request) || request==="other" || request==="activity") return request;
    if (sharing.includes(request) || request==="need") {
      if (request==="guest" || state.person.live) return request;
      return nextPage();
    }
    const step = steps.indexOf(request);
    if (step===-1) return "";
    return step>steps.indexOf(nextPage()) ? nextPage() : request;
  }

  function studioPath() {
    const [raw,source] = state.path;
    const allowed = state.position===sessions[state.scene].hub ||
      stories[state.scene].steps[state.position]?.allowStudio;
    if (!allowed) return ["",""];
    const page = legalPage(raw);
    const valid = ["main","poster","share",...Object.keys(entryNames)];
    const via = page==="activity" || valid.includes(source) ? source : "";
    return [page,via];
  }

  function studioBody(page,via) {
    if (page==="activity") return ordinary(via);
    if (page==="need") return editNeed();
    if (page==="other") return peerPage(via);
    if (steps.includes(page)) return buildScreen(steps.indexOf(page),via);
    if (Object.hasOwn(entryNames,page)) return recommendation(page);
    return showSharing(page,via);
  }

  function studioScreen(page,via) {
    if (page==="guest") {
      return `<div class="trail"><a href="#home">← 返回试走</a>
        <span>分享链接 · 访客视角</span></div>${studioBody(page,via)}`;
    }
    return `<div class="trail">
      <a href="${address()}">← 继续活动</a><strong>${stories[state.scene].name}</strong>
      <a href="${original()}">活动首页</a><button data-restart>重走本场</button>
      </div>${studioBody(page,via)}`;
  }

  function makerSubmit(fieldError) {
    const [page,via] = studioPath();
    const message = fieldError || builderError(page);
    if (message) return message;
    const returnTo = via==="main" || Object.hasOwn(entryNames,via) ? via : "";
    location.hash = advanceBuilder(page,returnTo);
  }

  function forMainFlow(entry,content) {
    return {
      allowStudio:true,
      gated:entry,
      renderStep:() => state.person.live ? content() + app.jump("home","我的画像 · 分享与导出") :
        app.blocked("main",entry) + app.note("你可以直接继续普通活动。没有查看或发送任何推荐。")
    };
  }

  Object.assign(app,{studioPath,studioScreen,makerSubmit,forMainFlow});
}
