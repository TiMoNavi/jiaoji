"use strict";

{
  const app = globalThis.wireframe;
  const decisions = [
    ["首场试点","30–50 人的小型黑客松。另做 300 人压测。","#H/0"],
    ["发现范围","只限本场的人、队伍、项目、环节和任务。","#H/6/discover"],
    ["本场需要","普通活动默认本场可见，论坛默认只用于推荐。两者都能一键改，主页不写。","#F/5/start"],
    ["站内通知","保留原有 14 个业务服务，另加一个通知服务。","#C/4"],
    ["进场规则","阶段 2B 在自己的任务分支移植 #53 并补齐验证，不再单独合并。","#F/0"],
    ["推荐次数","不合 #2。每小时 3 次、每天 12 次。发现轮换，积压 5 份介绍时暂停。","#F/6"],
    ["学号核验","默认学号加核验码。仅学号时等老师核对，申请不占住名单行。","#S/1"],
    ["举报处理","先由本场创建者和管理员处理，暂不做跨场运营后台。","#P/6"],
    ["有效介绍","按人去重，只计本人确认聊过且有帮助。正数不足 5 隐藏数字和可反推的比例。","#H/20"],
    ["资料期限","结束后 30 天清理本场需要、浏览明细、名单和报名答案，提前提醒导出。","#S/10"]
  ];

  function reviewPage() {
    const items = decisions.map(([subject,answer,target],index) =>
      `<li><b>${index+1} ${subject}</b><p>${answer}</p><a href="${target}">看相关操作 ↗</a></li>`).join("");
    return `<section class="survey">
      <div class="meta">停点 1 已通过 · 2026-12-27 按停点 2 批复更新主页</div>
      <h1 tabindex="-1">从海报开始，看五个阶段怎么变</h1>
      <p>这里用虚构人物演示活动流程。主线是建议，可以跳过，发布画像后才能打开推荐。</p>
      ${app.directHubs()}
      <div class="stack review-steps">
        <a class="box" href="#H/6/stage/team"><strong>01 试试黑客松组队</strong>看主线、两个大入口、通知和环节。只显示主办方开了的功能，未到时间的标出开放时间。切换活动对照一下。</a>
        <a class="box" href="#manual/owner"><strong>02 直接看现有个人说明书</strong>对照林禾的完整主页、访客页、长图与精简版。点栏目能跳转，长图能保存。</a>
        <a class="box" href="#H/6/discover"><strong>03 带着推荐入口做画像</strong>交资料、聊两轮、选照片、本人确认发布。回到原入口后，点卡片或头像看完整说明书。</a>
        <a class="box" href="#pairs"><strong>04 查看二十对样例</strong>分清双向互补、单向帮助、共同兴趣和不应推荐的人。</a>
        <a class="box" href="#P/2/stage/icebreak"><strong>05 试试休闲局破冰</strong>两个人轮流答一道题，看看追问，或者换一题。签到在小步骤和入口里，签到前后都能玩。</a>
      </div>
      <h2>公开范围</h2>
      <p>本人决定是否向访客开放主页。访客和导出长图只显示允许公开的内容，联系方式单独设置。<a href="#manual/closed">查看未公开时的提示 ↗</a></p>
      <p>这里的对话、推荐和分享链接均为本地演示。</p>
      <h2>已收到的十项批复</h2><ol class="decisions">${items}</ol>
      <div class="actions"><a href="#home">返回五个场景</a><a class="button primary" href="#H/6">从活动首页开始</a></div>
      </section>`;
  }

  function pairPage(number) {
    const detail = String(number || "").match(/^(0[1-9]|1[0-9]|20)$/);
    const cards = app.pairs.map(([kind,result,first,second,why,copy],i) => {
      const key = String(i+1).padStart(2,"0");
      if (detail && key!==number) return "";
      return `<article class="panel pair-case"><div class="meta">${kind} / ${key} · 20</div>
        <h2>甲 ${first}</h2><p>乙 ${second}</p>
        <details><summary>查看判断与理由</summary><strong>${result}</strong><p>${why}</p>
          ${app.row("给甲看的内容或处理",copy)}</details></article>`;
    }).join("");
    const next = String(Number(number)%20+1).padStart(2,"0");
    return `<section class="survey"><div class="meta">虚构案例 · 人工预期，未调用模型</div>
      <h1 tabindex="-1">两个人，能帮上彼此吗？</h1>
      <p>站在甲的角度先看是否有资格，再看具体事实，最后看允许说什么。讨论用的背景不会全部展示给参与者。</p>
      <div class="stack review-steps">${cards}</div>
      <div class="actions"><a href="#review">回评审说明</a>${detail ?
        `<a href="#pairs">看全部</a><a class="button primary" href="#pairs/${next}">下一对</a>` :
        '<a class="button primary" href="#H/6">去活动试走</a>'}</div></section>`;
  }

  Object.assign(app,{reviewPage,pairPage});
}
