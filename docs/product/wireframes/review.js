"use strict";

{
  const items = [
  {
    "title": "先试哪场，多少人？",
    "options": [
      "黑客松 30–50 人。 能一次看清找队友、交作品和评分哪里卡住。先小场试走，另做 300 人压测。",
      "学院活动 100–150 人。先验证名单和集中签到，组队能力要另找机会试。",
      "学术会议约 100 人。先验证分会场和讲者交流，把现场提问提前到第一版，开发量增加。"
    ],
    "link": "H/0"
  },
  {
    "title": "发现页的“活动”包括什么？",
    "options": [
      "只看本场环节和任务。 人、队伍和项目也只来自本场，权限范围清楚。",
      "再推荐其他场活动。要增加跨场授权、内容审核与分发规则，第一版会更晚。"
    ],
    "link": "H/11"
  },
  {
    "title": "“我需要”默认给谁看？",
    "options": [
      "只用于推荐。 别人看不到原文，也不会在理由里复述。适合不方便公开合作意向的人，填写时可改为本场可见。",
      "本场成员可见。更容易主动搭话，但用户要记得手动隐藏敏感需要。这是原规划建议。"
    ],
    "link": "H/5"
  },
  {
    "title": "先不合并现有服务，可以吗？",
    "options": [
      "保留现有 14 个业务服务，新增一个站内通知服务。 不动已有分工，代价是要多维护一个服务。",
      "保留 14 个，通知先由现有服务各自提供。少一个进程，但已读、去重和提醒要多处实现，开发前需要改方案。",
      "确认办完首场后再评估合并。首版与 A 相同，增加一次运维成本复盘。"
    ],
    "link": null
  },
  {
    "title": "进场规则 #53 怎么处理？",
    "options": [
      "改了再合。 保留三个进场方式和两种名单用途。仅名单锁定直通，明确超额提示，补齐页面、升级和异常测试，再由仓库主人决定合入主干。",
      "按现有分支直接合。更早能用，但页面、旧库升级和规则切换缺少验证。",
      "暂缓。学院只能沿用直通名单，无法封住普通进场路径。"
    ],
    "link": "F/0"
  },
  {
    "title": "推荐曝光上限 #2 怎么处理？",
    "options": [
      "不要合旧请求。 对话保留每小时 3、每天 12。发现页轮换展示，待处理介绍达到 5 个就暂停向新人推荐。先测机会是否均衡。",
      "单独试更高上限。可能更常看到热门人，要同时定每天上限、处理积压和评测方案，另做兼容当前代码的改动。"
    ],
    "link": "F/6"
  },
  {
    "title": "只凭学号能否入场？",
    "options": [
      "默认学号加核验码。 只填学号时仅登记申请，不锁行，老师线下核对后放行。多一道确认，能减少冒领。",
      "关闭单学号申请。只允许带码或其他可靠核验，发码和补发工作更多。"
    ],
    "link": "S/1"
  },
  {
    "title": "举报谁来管，要独立运营后台吗？",
    "options": [
      "先由本场创建者和管理员处理。 成员能举报帖子、队伍和项目，首版不用另建后台。跨场处置延后，不能处理管理者本身的争议。",
      "首版就配独立运营后台。可以受理跨场争议，要增加平台身份、审计、权限测试和一套页面。"
    ],
    "link": "P/5"
  },
  {
    "title": "用什么判断介绍有帮助？",
    "options": [
      "看有多少人确认“聊过且有帮助”。 按人去重，用签到人数作分母，没开签到用有效成员。单方即可反馈，只统计反馈者，没回答记未知。比点击数更接近目标。",
      "要求双方都确认。结果更保守，单方未回就不算，样本较少。"
    ],
    "link": "H/20"
  },
  {
    "title": "活动后的资料留多久？",
    "options": [
      "活动结束后 30 天清理本场需要、浏览明细、名单和报名答案。 到期前提醒管理者导出，保留匿名汇总。复盘有时间限制。",
      "需要和浏览明细仍限 30 天，名单及答卷允许主办方在建场时选择 7 天或 30 天。更灵活，要额外做告知和到期提醒。"
    ],
    "link": "S/9"
  }
];
  const selections = new Map();

  function questionCard(item, index) {
    const options = item.options.map((option, at) => {
      const letter = "ABC"[at];
      return `<label class="pick">
        <input type="radio" name="review-${index}" data-question="${index}" value="${letter}"
          ${selections.get(index) === letter ? "checked" : ""}>
        <span><strong>${letter}${at ? "" : " · 推荐"} </strong>${option}</span>
      </label>`;
    });
    const link = item.link ? `<a href="#${item.link}">打开相关画面 →</a>` : "";
    return `<fieldset class="question">
      <legend>${index + 1}. ${item.title}</legend>
      ${options.join("")}
      ${link}
    </fieldset>`;
  }

  function wording() {
    return items.map((_, index) => `${index + 1}${selections.get(index) || "待定"}`).join("、");
  }

  function reviewPage() {
    return `<section class="survey">
      <a href="#home">← 返回五个场景</a>
      <h1 tabindex="-1">把 10 个选择带回评审</h1>
      <p>不预选。可以跳到对应画面，再用“评审选择”回到这里。选择只保存在当前页面，刷新会清空。</p>
      <div class="progress-bar">
        <progress max="10" value="${selections.size}" aria-label="已选题数"></progress>
        <span id="picked" aria-live="polite">已选 ${selections.size} / 10</span>
      </div>
      <div class="questions">${items.map(questionCard).join("")}</div>
      <div class="box">
        <label>我的选择（可手动复制）<textarea readonly id="summary">${wording()}</textarea></label>
        <p>不会自动提交，也不表示通过。是否同意进入下一阶段，请由产品方在对话或合并请求中明确答复。</p>
        <div class="actions"><a href="#home">回看场景</a><button id="select-response" type="button" class="primary">选中摘要</button></div>
      </div>
    </section>`;
  }

  function updateReview(input) {
    selections.set(Number(input.dataset.question), input.value);
    document.querySelector(".survey progress").value = selections.size;
    document.getElementById("picked").textContent = `已选 ${selections.size} / 10`;
    document.getElementById("summary").value = wording();
  }

  globalThis.wireframe.reviewPage = reviewPage;
  globalThis.wireframe.updateReview = updateReview;
}
