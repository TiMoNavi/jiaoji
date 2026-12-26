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
      <div class="meta">停点 1 · 修订稿 / 等待复核</div>
      <h1 tabindex="-1">这次重点看画像和推荐</h1>
      <p>十项选择已经收到，无需重答。以下是可以亲手试的三件事。</p>
      <div class="stack review-steps">
        <a class="box" href="#H/6"><strong>01 直接入场</strong>先点签到或组队，再点推荐。只有推荐会提示发布。</a>
        <a class="box" href="#H/6/discover"><strong>02 完成画像并返回推荐</strong>交示例资料、两轮访谈、选照片、核对、发布。点卡片或头像看完整主页，再回我的画像试长图和分享。</a>
        <a class="box" href="#pairs"><strong>03 判断二十对样例</strong>区分双向、单向、没证据和不具备资格，检查私密需要不外露。</a>
      </div>
      <p>试走只在本机生效。若要复核未发布状态，可重走本场。真实 AI、在线分享和最终视觉留到后续阶段。</p>
      <h2>已收到的十项批复</h2><ol class="decisions">${items}</ol>
      <div class="box">如认可修订，请由仓库主人在原合并请求或通过对话明确回复“停点 1 通过”。这份线框不会自动提交答复。</div>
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
