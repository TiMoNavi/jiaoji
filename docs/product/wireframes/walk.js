"use strict";

{
  const app = globalThis.wireframe;
  const { stories, phases, state, resolve, row, note, reviewPage } = app;

  const notebooks = new Map();
  let active = "";
  let position = 0;
  let receipt = "";
  const root = document.getElementById("workspace");
  const keys = Object.keys(stories).filter(k=>!stories[k].preview);
  const help = document.getElementById("help");
  document.getElementById("guide").onclick = () => help.showModal();
  document.getElementById("dismiss").onclick = () => help.close();
  document.querySelector(".skip").onclick = (event) => {
    event.preventDefault();
    root.focus();
  };

  function homePage() {
    const cards = keys.map((key, index) => {
      const story = stories[key];
      const saved = notebooks.get(key);
      const enter = saved?.at === story.steps.length ? "回看" : saved?.at ? "继续" : "开始";
      return `<a class="case" href="#${key}/${saved?.at === story.steps.length ? 0 : saved?.at || 0}">
        <b>0${index + 1}</b>
        <div><strong>${story.type}</strong><small>${story.name}</small></div>
        <span class="summary">${story.summary}</span>
        <span class="enter">${enter} →</span></a>`;
    });
    return `<section class="home"><div class="meta">停点 1 修订稿 / 五个完整场景</div>
      <h1 tabindex="-1">选一场活动，从邀请走到散场</h1>
      <p>每一步会标明你正扮演谁。可以改选项、试错、返回，或直接跳到想看的页面。
      全是虚构示例，未接真实模型。</p>
      ${app.directHubs()}
      ${app.manualLinks()}
      <div class="fast-lane"><a href="#H/6/discover">先试未发布的推荐页 ↗</a>
        <a href="#H/6/start">制作我的画像 ↗</a><a href="#pairs">20 对互补样例 ↗</a></div>
      <div class="cases">${cards.join("")}</div>
      <div class="actions"><span class="meta">建议先走黑客松。十项选择已收到。</span>
        <a class="button primary" href="#review">查看批复与复核重点 →</a></div></section>`;
  }

  function timeline(story, step) {
    const entries = phases.map((label, phase) => {
      const links = story.steps.map((item, index) => item.phase !== phase ? "" :
        `<a href="#${active}/${index}" ${index === position ? 'aria-current="step"' : ""}>
        ${index + 1}. ${item.title}</a>`);
      return `<details ${step.phase === phase ? "open" : ""}>
        <summary>${label}</summary>${links.join("")}</details>`;
    });
    return `<nav aria-label="场景内步骤"><h3>按环节查看</h3>${entries.join("")}</nav>`;
  }

  function mobileMenu(story) {
    const items = story.steps.map((item, index) =>
      `<option value="${index}" ${index === position ? "selected" : ""}>
      ${index + 1} · ${item.role} · ${item.title}</option>`);
    return `<div class="mobile"><select id="jump" aria-label="跳转到角色和步骤">
      ${items.join("")}</select></div>`;
  }

  function sidebar(story, step) {
    const other = keys.filter(key => key !== active)
      .map(key => `<a href="#${key}">${stories[key].type} ↗</a>`);
    const next = story.steps[step.gated && !state.person.live ? step.skipTo ?? position+1 : position+1];
    return `<aside>
      <div class="section"><h3>正在扮演</h3><strong>${step.role}</strong>
        <p>${step.hint || story.hint}</p></div>
      <div class="section"><h3>操作之后</h3>
        <p>${step.gated && !state.person.live ? "可以先去做画像，或跳过推荐前往" : ""}
          ${next ? next.role + " · " + next.title : "查看本场试走小结"}</p></div>
      <div class="section"><h3>换一场试走</h3>${other.join("")}</div>
      <div class="section">所有对话和统计均为示例。刷新后清空输入。</div>
    </aside>`;
  }

  function currentPage(story, step) {
    return `<div class="trail"><a href="#home">← 五个场景</a><strong>${story.name}</strong>
        <button type="button" data-restart>重走本场</button></div>
      ${mobileMenu(story)}
      <div class="layout">
        ${timeline(story, step)}
        <section class="panel">
          <div class="row top"><span class="pill">${step.role}</span>
            <span class="meta">${phases[step.phase]} · ${position + 1} / ${story.steps.length}</span>
          </div>
          <h1 tabindex="-1">${step.title}</h1>
          ${receipt ? `<div class="notice" role="status">${receipt}</div>` : ""}
          <form id="action" autocomplete="off">
            <div class="body">${resolve(step.renderStep || step.content)}</div>
            <div id="error" tabindex="-1" role="alert"></div>
            <div class="actions">
              <button type="button" data-back>${position ? "上一步" : "换一场"}</button>
              <button class="${step.gated && !state.person.live ? "optional" : "primary"}" type="submit">${actionText(step)} →</button>
            </div>
          </form>
        </section>
        ${sidebar(story, step)}
      </div>`;
  }

  function summary(story) {
    const next = keys[(keys.indexOf(active) + 1) % keys.length];
    const book = notebooks.get(active);
    const visited = book.completed.size;
    const optional = book.skipped.size;
    const all = visited + optional === story.steps.length;
    return `<section class="done">
      <div class="meta">${story.type} · ${visited} / ${story.steps.length} 步已操作</div>
      <h1 tabindex="-1">${all ? "本场试走完成" : "已到本场末尾"}</h1>
      ${optional ? note("按你的选择跳过了 "+optional+" 步介绍流程，普通活动照常进行。") : ""}
      ${receipt ? note(receipt) : ""}
      ${row(story.name, story.summary, "仅在浏览器内演示，没有产生真实记录。")}
      <p>${story.check}</p>
      <a href="#home">返回五个场景</a> · <a href="#review">看本轮改动</a>
      <div class="actions"><button data-restart>重走本场</button>
      <a class="button primary" href="#${next}">下一场 · ${stories[next].type} →</a></div>
    </section>`;
  }

  function render(refocus = true) {
    document.body.removeAttribute("data-screen");
    if (location.hash.split("/")[0]==="#manual") {
      document.title = "个人说明书 · 交集";
      root.innerHTML = app.samplePage(location.hash.split("/")[1]);
      window.scrollTo(0,0);
      root.querySelector("h1").focus({preventScroll:true});
      return;
    }
    if (location.hash === "#review" || location.hash.split("/")[0] === "#pairs") {
      document.title = "停点 1 复核 · 交集";
      root.innerHTML = location.hash === "#review" ? reviewPage() : app.pairPage(location.hash.split("/")[1]);
      window.scrollTo(0, 0);
      root.querySelector("h1").focus({ preventScroll: true });
      return;
    }
    const story = stories[active];
    const step = story?.steps[position];
    document.title = (step?.title || story?.name || "五场活动试走") + " · 交集线框";
    const [page,via] = active ? app.studioPath() : [];
    if (!page && story && app.sessions[active].hub===position) {
      document.body.dataset.screen = "venue";
      root.innerHTML = app.venueScreen(story,mobileMenu(story),actionText(step),receipt);
    } else if (page) {
      root.innerHTML = app.studioScreen(page,via);
      document.title = root.querySelector("h1").textContent + " · 交集线框";
    }
    else root.innerHTML = !story ? homePage() : step ? currentPage(story, step) : summary(story);
    if (refocus) {
      window.scrollTo(0, 0);
      root.querySelector("h1").focus({ preventScroll: true });
    }
  }

  function openHash() {
    const [key, number, ...path] = location.hash.slice(1).split("/").map(part => {
      try {return decodeURIComponent(part);} catch {return "";}
    });
    active = Object.hasOwn(stories,key) ? key : "";
    const index = Number(number || 0);
    position = active && Number.isInteger(index) && index >= 0 && index <= stories[active].steps.length ? index : 0;
    if (active) {
      if (!notebooks.has(key)) notebooks.set(key, { values: {}, completed: new Set(), skipped: new Set() });
      const book = notebooks.get(key);
      book.at = position;
      state.answers = book.values;
      app.identify(active,position,path);
      receipt = book.resultAt === position ? book.receipt : "";
      book.resultAt = -1;
    }
    render();
  }

  function navigate(index) {
    const hash = "#" + active + "/" + index;
    if (location.hash === hash) openHash();
    else location.hash = hash;
  }

  function storeField(input) {
    if (input.name === "phase" && input.value !== state.answers.phase) {
      delete state.answers.card;
      state.answers.hubPhase = { "开发":"build", "路演":"demo" }[input.value] || "team";
    }
    if (!input.name) return;
    const data = app.storeFor(input.name);
    if (input.name==="cvMaterial" && data.cvMaterial!==input.value) delete data.cvDetail;
    data[input.name] = input.type === "checkbox" ? input.checked : input.value;
  }

  function refreshInside(input) {
    const y = window.scrollY;
    const field = input?.name;
    render(false);
    const candidate = field && [...root.querySelectorAll("input")].find(item =>
      item.name === field && (item.type === "checkbox" || item.checked));
    const focus = candidate || root.querySelector("h1");
    focus.focus({ preventScroll: true });
    window.scrollTo(0, y);
  }

  root.addEventListener("input", event => {
    if (!active) return;
    storeField(event.target);
    if (event.target.form?.id==="maker") app.refreshPreview();
    const error = document.getElementById("error");
    if (error) {
      error.className = "";
      error.textContent = "";
    }
  });
  root.addEventListener("change", event => {
    const input = event.target;
    if (!active) return;
    if (input.id === "jump") return navigate(Number(input.value));
    storeField(input);
    if (input.hasAttribute("data-refresh")) refreshInside(input);
  });

  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    if (app.venueClick(button,render)) return;
    if (button.dataset.scroll) {
      const element = document.getElementById(button.dataset.scroll);
      element.focus({ preventScroll: true });
      element.scrollIntoView({block:"start"});
      return;
    }
    if (button.id==="download-poster" || button.dataset.profile) {
      app.handleProfile(button,() => render(false));
      return;
    }
    if (button.hasAttribute("data-back")) {
      if (position) navigate(position - 1);
      else location.hash = "home";
    }
    if (button.hasAttribute("data-restart")) {
      app.forget(active);
      notebooks.delete(active);
      navigate(0);
    }
    if (button.dataset.set) {
      app.storeFor(button.dataset.set)[button.dataset.set] = button.dataset.value;
      refreshInside();
    }
  });

  function actionText(step) {
    if (step.gated && !state.person.live) return step.skipLabel || "跳过推荐，继续参会";
    return resolve(step.action);
  }

  function reportError(problem) {
    const alert = document.getElementById("error");
    alert.className = "notice-error";
    alert.textContent = problem;
    alert.focus();
  }

  root.addEventListener("submit", event => {
    event.preventDefault();
    const step = stories[active].steps[position];
    const controls = [...event.target.elements];
    controls.filter(el => el.type !== "radio" || el.checked).forEach(storeField);
    const blank = controls.some(el => el.required && !el.value.trim());
    const message = blank ? "请填完必填内容，不能只用空格。" : "";
    if (event.target.id==="maker") {
      const error = app.makerSubmit(message);
      if (error) reportError(error);
      return;
    }
    const skipped = step.gated && !state.person.live;
    const problem = message || (!skipped && step.validate?.());
    if (problem) return reportError(problem);
    const book = notebooks.get(active);
    book.completed.add(position);
    const next = skipped ? step.skipTo ?? position+1 : step.next?.() ?? position+1;
    book.skipped.delete(position);
    for (let index=position+1; index<next; index++) {
      if (!book.completed.has(index)) book.skipped.add(index);
    }
    book.resultAt = next;
    book.receipt = skipped ? "已跳过推荐，其他板块照常开放。" : resolve(step.result);
    if (!skipped) step.commit?.();
    navigate(next);
  });

  window.matchMedia("(min-width: 1040px)").addEventListener("change", () => {
    if (active && app.studioPath()[0]) render(false);
  });
  window.addEventListener("hashchange", openHash);
  openHash();
}
