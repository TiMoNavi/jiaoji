"use strict";

{
  const app = globalThis.wireframe;
  const { escapeValue, manualSnapshot } = app;
  const sample = "../../../apps/app/public/avatars/avatar-1.jpg";

  function prune(root,selector) {
    root.querySelectorAll(selector).forEach(node=>node.remove());
  }

  function fillPictures(root,profile) {
    const placement = profile.photo && profile.placement;
    if (placement==="关于我" || (profile.photo && !placement)) {
      const picture = root.querySelector("#about .portrait img");
      picture.setAttribute("src",sample);
      picture.alt = "虚构示例照片";
    }
    if (placement!=="经历配图") prune(root,".timeline-media");
    if (placement!=="照片墙") prune(root,"#life");
  }

  function sections(root,profile) {
    if (!profile.motto) prune(root,".cover-motto");
    if (!profile.context) prune(root,"#current-work .role, .timeline-copy .role");
    if (!profile.title) prune(root,".cover-intro, #current-work");
    if (!profile.work && !profile.detail) prune(root,"#experience");
    if (!profile.detail) prune(root,".timeline-details");
    if (profile.short && !profile.context) prune(root,"#current-work");
    if (!profile.how) prune(root,"#offers p");
    if (!profile.offer && !profile.how) prune(root,"#offers");
    if (!profile.ask) prune(root,"#ask-me");
    if (!profile.interest && (!profile.offer || profile.short || profile.offer.length>16)) prune(root,"#about .tags");
    if (profile.short || (!profile.work && !profile.detail)) root.querySelector(".amber").classList.add("is-brief");
    for (const link of root.querySelectorAll('a[href^="#"]')) {
      if (!root.querySelector(link.getAttribute("href"))) link.remove();
    }
  }

  function paper(profile,format = "screen") {
    const fields = { ...profile, work:profile.work || "我的经历", tags:profile.interest || profile.offer };
    const block = document.createElement("template");
    block.innerHTML = manualSnapshot.html.replace(/\{\{(\w+)\}\}/g,
      (_,key)=>escapeValue(fields[key] || ""));
    const root = block.content;
    fillPictures(root,profile);
    sections(root,profile);
    if (format==="preview") {
      prune(root,".section, .rail, .skip-link, .topbar-links");
      const name = document.createElement("div");
      name.className = "signature";
      const link = root.querySelector(".signature");
      name.append(...link.childNodes);
      link.replaceWith(name);
    }
    return `<div class="manual-view" data-format="${format}">${block.innerHTML}</div>`;
  }

  // 原稿用页内锚点。留在同一个试走地址内跳栏目，避免把目录当成活动地址。
  document.addEventListener("click",event=>{
    const link = event.target.closest('.manual-view a[href^="#"]');
    if (!link) return;
    event.preventDefault();
    const node = link.closest(".manual-view").querySelector(link.getAttribute("href"));
    if (!node) return;
    node.tabIndex = -1;
    node.focus({preventScroll:true});
    node.scrollIntoView({block:"start"});
  });

  app.paper = paper;
}
