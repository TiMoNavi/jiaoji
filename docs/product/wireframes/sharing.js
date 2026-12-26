"use strict";

{
  const app = globalThis.wireframe;
  const { state, stories, jump, nextPage, forReader, paper, row, note, original, address, escapeValue } = app;

  function heading(title,caption) {
    return `<div class="meta">${caption}</div><h1 tabindex="-1">${title}</h1>`;
  }

  function confirmButton(action,text) {
    return `<button type="button" data-profile="${action}">${text}</button>`;
  }

  function privateControls() {
    const person = state.person;
    return `<div class="stack controls">
      <h2>发布和推荐</h2>
      ${jump(nextPage(),person.step ? "继续上一次的草稿" : "补充我的画像")}
      ${confirmButton("offer",person.offered ? "暂停把我推荐给别人" : "重新允许别人发现我")}
      <small role="status">${person.offered ? "其他参加者可按授权发现你，个人需要另看本场设置。" :
        "已暂停。你不再是候选人，自己的发布版和推荐入口仍然保留。"}</small>
      ${jump("withdraw","撤回发布")}
    </div>`;
  }

  function ownerTools() {
    const profile = state.person.live;
    const saved = state.answers.savedNeed;
    const local = saved ? escapeValue(saved.text)+" · "+saved.scope : "这场还没有保存需要";
    const links = forReader(profile,true) ? jump("poster","导出图片") + jump("share","分享链接") :
      note("当前仅限场内。允许未登录访客打开主页后，才能分享链接或导出公开版长图。");
    const far = state.scene==="H" ? "C" : "H";
    const another = ["C","H"].includes(state.scene) ?
      `<a class="button" href="#${far}/${app.sessions[far].hub}/home">换到${stories[far].name}，沿用这份画像 ↗</a>` : "";
    return `<div class="stack">
      <div class="stack controls"><h2>分享我的主页</h2>${links}</div>
      <div class="stack controls"><h2>本场需要</h2><p>${local}</p>
        <small>只有你能看到这块设置。它不属于左侧或上方的主页。</small>
        ${jump("need","修改本场需要")}${jump("discover","进入推荐","","primary")}</div>
      ${privateControls()}${another}
    </div>`;
  }

  function ownedPage() {
    const { live, from } = state.person;
    const line = from===state.scene ? "个人主页 · 已发布" :
      "沿用「"+stories[from].name+"」的发布版 · 本场需要单独设置";
    return `<section class="reading">${heading("我的画像",line)}
      ${app.successCard(live)}
      <div class="reader-grid"><div id="published">${paper(forReader(live))}</div>${ownerTools()}</div>
    </section>`;
  }

  function publicError() {
    return `<section class="panel narrow">${heading("这份主页暂时不能查看","未登录访客")}
      ${note("可能尚未公开，或本人已撤回。请向分享者确认。")}</section>`;
  }

  function posterPage(visible) {
    return `<section class="studio-grid">
      <div class="panel stack">${heading("导出主页长图","仅使用已发布的公开内容")}
        ${row("适合群聊与朋友圈","使用手机主页相同的栏目、字号层级和插图。保持文字大小，按内容变长。","示例 PNG · 1080 像素宽")}
        ${note("默认不含联系方式，也不含本场需要、草稿、未公开作品或仅同场可见的照片。")}
        <button type="button" class="primary" id="download-poster">保存 PNG 到本机</button>
        <div role="status" id="save-result"></div>
        ${jump("guest","对照未登录访客看到的主页","poster")}
        ${jump("home","返回我的画像")}
      </div><div class="poster" id="poster">${paper(visible,"mobile")}</div></section>`;
  }

  function sharePage(visible) {
    return `<section class="panel narrow">${heading("把主页发到群里","链接预览 · 模拟收件人")}
      <div class="stack">
        <a class="link-sample" href="${address("guest","share")}">
          ${paper(visible,"preview")}
          <div class="link-meta"><strong>${escapeValue(visible.name)}</strong><p>${escapeValue(visible.title)}</p>
          <small>交集个人主页 · 点开预览图</small></div>
        </a>
        ${note("用当前页模拟分享链接。没有公开网址，不会实际发消息。切换到未登录访客可检查公开范围。")}
        ${jump("guest","模拟未注册的人打开","share","primary")}
        ${jump("home","返回我的画像")}
      </div></section>`;
  }

  function guestPage(visible,via) {
    const back = via==="poster" ? "poster" : "share";
    return `<section class="reading public-only">
      ${heading("未注册访客看到的页面","链接直接打开 · 无需登录")}
      <div id="public-profile">${paper(visible)}</div>
      <div class="actions">${jump(back,"返回评审预览")}${jump("home","切回本人")}</div></section>`;
  }

  function clearProfile() {
    return `<section class="panel narrow">${heading("撤回这份画像？","本人的全部活动")}
      ${note("所有活动的推荐入口都将关闭，分享链接失效。已下载的图片无法远程收回。普通活动和独立联系不受影响。")}
      <div class="actions">${jump("home","保留发布版")}${confirmButton("withdraw","确认撤回")}</div></section>`;
  }

  function showSharing(page,via) {
    const live = state.person.live;
    if (page==="guest" && !live) return publicError();
    if (!live) return app.buildScreen(0,"");
    if (page==="withdraw") return clearProfile();
    if (page==="home") return ownedPage();
    const visible = forReader(live,true);
    if (!visible) return publicError();
    if (page==="poster") return posterPage(visible);
    return page==="guest" ? guestPage(visible,via) : sharePage(visible);
  }

  function handleProfile(button,refresh) {
    if (button.id==="download-poster") {
      app.exportPoster(button,document.querySelector("#poster .manual-view"));
    } else if (button.dataset.profile==="offer") {
      state.person.offered = !state.person.offered;
      state.person.draft.cvAllowMatch = state.person.offered;
      refresh();
    } else if (button.dataset.profile==="withdraw") {
      state.person.live = null;
      state.person.draft.cvPublic = false;
      state.person.offered = false;
      state.answers.sent = state.answers.responded = false;
      state.person.step = "";
      location.hash = original();
    }
  }

  Object.assign(app,{heading,showSharing,handleProfile});
}
