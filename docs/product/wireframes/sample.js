"use strict";

{
  const app = globalThis.wireframe;
  const { paper, mapMaker, heading, escapeValue, forReader } = app;
  const sections = {
    owner:"本人主页", guest:"访客打开", poster:"下载长图", share:"分享链接", short:"精简版", age:"年龄未知"
  };

  function successCard(profile) {
    const picture = profile.photo && profile.placement==="关于我" ? "avatar-1.jpg" : "default-circle.png";
    return `<div class="publish-note"><img width="56" height="56" alt="" src="../../../apps/web/public/avatars/${picture}">
      <div><strong>${escapeValue(profile.name)} · 已发布</strong><p>${escapeValue(profile.title)}</p></div></div>`;
  }

  function manualLinks() {
    return `<div class="fast-lane"><a href="#manual/owner">看完整个人说明书 ↗</a>
      <a href="#manual/guest">访客打开 ↗</a><a href="#manual/poster">下载同版长图 ↗</a></div>`;
  }

  function examplePoster(visible) {
    return `<div class="studio-grid"><div class="panel stack">
      <h2>公开版 · 宽 1080 像素</h2>
      <p>和手机主页使用同一份说明书。保留“联系我”的挥手插图，默认不带任何联系方式。</p>
      <p>林禾没有向场外开放作品。导出图与未登录访客都看不到这一栏。</p>
      <button type="button" class="primary" id="download-poster">保存 PNG 到本机</button>
      <div role="status" id="save-result"></div>
      <a class="button" href="#manual/guest">对照访客页</a>
      </div><div class="poster" id="poster">${paper(visible,"mobile")}</div></div>`;
  }

  function sampleView(kind,profile) {
    const visible = forReader(profile,true);
    if (kind==="owner") return successCard(profile)+paper(profile);
    if (kind==="short") return paper(forReader(profile,false,true));
    if (kind==="poster") return examplePoster(visible);
    if (kind==="share") return `<div class="panel narrow">
      <a class="link-sample" href="#manual/guest">${paper(visible,"preview")}
      <div class="link-meta"><strong>${visible.name}</strong><p>${visible.title}</p>
      <small>交集 · 个人说明书 · 打开链接 ↗</small></div></a></div>`;
    if (!visible) return app.note("这份主页暂时不能查看。主页主人尚未确认年龄。场外访客看不到姓名、摘要或预览图。");
    return paper(visible);
  }

  function samplePage(page) {
    const kind = Object.hasOwn(sections,page) ? page : "owner";
    const profile = {...mapMaker,publicPage:true,publicWork:false,photo:false,
      age:kind==="age" ? "年龄未知" : "已确认成年"};
    const links = Object.entries(sections).map(([key,name])=>
      `<a href="#manual/${key}" ${key===kind ? 'aria-current="page"' : ""}>${name}</a>`);
    return `<section class="manual-example">
      <div class="trail"><a href="#home">← 返回试走</a><a href="#H/6">去活动主页</a></div>
      ${heading(sections[kind],"虚构人物 · 独立样张，不会替你发布画像")}
      <div class="sample-tabs">${links.join("")}</div>
      ${sampleView(kind,profile)}</section>`;
  }

  Object.assign(app,{manualLinks,samplePage,successCard});
}
