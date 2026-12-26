"use strict";

{
  const app = globalThis.wireframe;
  const { state, stories, sessions, peers, address, jump, original, heading, nextPage,
    row, note, lead, field, value, choice, paper } = app;

  const entryNames = {discover:"发现页",talk:"对话找人",team:"从队伍找人"};
  const subjects = {
    X:["街区旧地名","阿初能帮你整理旧街的不同叫法。","你能帮他把沿途记录画成地图。"],
    H:["定位与路线校准","乔木能帮你排查拐角处的定位漂移。","你可以把他的误差记录画成路线图。"],
    S:["短片剪辑","白露能帮你把迎新片剪短。","你可以帮她校对字幕时间轴。"],
    C:["田野访谈","夏远能帮你改写地名访谈的提纲。","你可以把访谈里提到的几条路画成地图。"],
    F:["材料追溯","余星能帮你核对纸样从抽检到复用的批次。","你可以帮他对齐采购和回收两张表。"],
    P:["纸桥慢动作","阿棠能帮你拍下桥面受力的瞬间。","你可以带她折出第一座承重纸桥。"]
  };

  function enabledActivities() {
    return sessions[state.scene].activities.filter(name=>{
      if (state.scene!=="H") return true;
      if (name==="比赛") return value("contest",true);
      return !["打卡","抽奖"].includes(name) || value("games",true);
    });
  }

  function teamEntry() {
    return enabledActivities().includes("组队");
  }

  const activities = {
    日程:"查看时间和会场，可按需收藏，不触发推荐。",
    签到:"到现场后可以直接扫码。过期请换码，也能请工作人员补签。",
    组队:"直接浏览折线队、申请入队或建队。只有“找缺的队友”需要先发布画像。",
    项目看板:"查看作品、更新本人提交和附件。团队项目仍须加入队伍。",
    比赛:"可在投票期给其他队伍投票。评分仍然需要指定的评委资格。",
    广场:"浏览帖子、点赞和评论。发帖要看本场设置，不要求发布画像。",
    打卡:"完成现场任务后请工作人员核实，记录按人保存。",
    抽奖:"查看奖项和资格。需要签到和完成任务，与画像无关。"
  };

  function ordinary(name) {
    const allowed = enabledActivities().includes(name);
    const p = app.currentPhase();
    const content = allowed ? app.activityPreview(name,p) + (p.id==="after" ? "" : lead(activities[name])) :
      note("可以返回活动查看其他安排。");
    return `<section class="panel narrow">
      ${heading(allowed ? name : "本场未开这个板块",stories[state.scene].name+" · "+p.label)}
      <div class="body">${content}
        ${name==="组队" && allowed && p.id!=="after" ? jump("team","找缺的队友") : ""}
        <a href="${original()}" class="button">返回活动首页</a>
      </div></section>`;
  }

  function blocked(via,entry) {
    const label = entryNames[entry] || "推荐";
    return row(label+"需要已发布的画像","先完善并发布你的画像，完成后会回到这里。",
      "未发布时，别人也不会在推荐中看到你。快填、上传资料或只存草稿都不能解锁。") +
      jump(nextPage(),state.person.step ? "继续做画像" : "去完善画像",via,"primary") +
      `<a href="${original()}" class="button">先回活动，照常参加</a>`;
  }

  function changingConditions() {
    return (state.scene==="P" && !state.person.live?.interest ? app.toggle("interestOnly","试走 · 对方只填写了纸艺兴趣",false) : "") +
      note("以下切换用于检查同一张示例卡。实际参加者不能查看或修改他人的可见设置。") +
      choice("peerScope","试走 · 对方的需要",["本场可见","只用于推荐"],
      state.scene==="F" ? "只用于推荐" : "本场可见") +
      choice("memberState","试走 · 对方当前状态",["已发布","未发布","已撤回","已移出","不接受推荐"]);
  }

  function available() {
    const hobby = state.person.live?.interest;
    if (hobby && !/纸桥|纸艺|折纸/.test(hobby)) return false;
    return value("memberState","已发布")==="已发布" && value("pile","4 个")!=="5 个";
  }

  function interestCard(via) {
    const person = peers.P;
    return `<a class="person" href="${address("other",via)}" data-person>
      <div class="person-title"><img class="face" width="56" height="56" src="../../../apps/app/public/avatars/default-circle.png" alt="">
        <span><strong>${person.name}</strong><br>喜欢折纸桥</span><span>↗</span></div>
      <b>你们的共同兴趣</b><p>你们都喜欢纸艺，可以聊聊不同的桥面折法。</p>
      <small>依据 · 双方允许展示的纸艺兴趣 查看完整主页 →</small></a>`;
  }

  function card(via) {
    if (!state.person.live) return blocked(via,via);
    if (!available()) return note("当前没有合适的候选人。换个方向或回到活动看看。");
    const person = peers[state.scene];
    const [,help,reverse] = subjects[state.scene];
    const privateNeed = value("peerScope",state.scene==="F" ? "只用于推荐" : "本场可见")==="只用于推荐";
    if (state.scene==="P" && (state.person.live.interest || value("interestOnly",false))) return interestCard(via);
    const reason = privateNeed ? help : help + reverse;
    return `<a class="person" href="${address("other",via)}" data-person>
      <div class="person-title"><img class="face" width="56" height="56" src="../../../apps/app/public/avatars/default-circle.png" alt="" />
        <span><strong>${person.name}</strong><br>${person.title}</span><span>↗</span></div>
      <b>${privateNeed ? "能帮你什么" : "你们互补在哪"}</b><p>${reason}</p>
      <small>依据 · 已获准引用《${person.work}》 查看完整主页 →</small></a>`;
  }

  function peerPage(via) {
    const back = via==="main" ? "" : via;
    const target = entryNames[via] ? entryNames[via] : "原推荐";
    const entry = via==="main" ? stories[state.scene].steps[state.position].gated : via;
    const gone = !available() || !Object.hasOwn(entryNames,entry) || (entry==="team" && !teamEntry()) ||
      (entry!=="discover" && !value("finder",true));
    if (!state.person.live || gone) {
      return `<section class="panel narrow">${heading("这条推荐已失效","重新核对访问权限")}
        ${jump(back,"回到"+target)}</section>`;
    }
    const person = state.scene==="P" && (state.person.live.interest || value("interestOnly",false)) ?
      {name:peers.P.name,title:"喜欢折纸桥",interest:"纸艺 · 纸桥折叠",short:true} : peers[state.scene];
    return `<section class="reading public-only">
      ${heading(person.name+"的主页","同场成员可见的完整发布版")}
      <div class="actions">${jump(back,"← 回到"+target)}<small>联系方式须按本人授权单独查看</small></div>
      <div id="peer-profile">${paper({...person,photo:false})}</div>
      <div class="actions">${jump(back,"回到"+target,"","primary")}</div></section>`;
  }

  function discovery() {
    const options = ["人",...(teamEntry() ? ["队伍","项目"] : []),"环节"];
    const other = {
      队伍:row("折线队 · 还差一人","希望把定位误差画成地图。"),
      项目:row("折线地图","在平面图上叠加路线，招募现场试走者。"),
      环节:row(stories[state.scene].name,"查看本场的下一个环节和任务。")
    };
    const kind = value("discoverKind","人");
    return choice("discoverKind","本场发现",options) + (kind==="人" ? card("discover") : other[kind]);
  }

  function conversation(entry) {
    if (entry==="team" && !teamEntry()) return note("本场没有开启组队，请从活动首页查看其他板块。");
    if (!value("finder",true)) return note("主办方已关闭对话找人。请回到普通活动板块。");
    const criteria = entry==="team" ? "队伍缺口" : "我想找谁";
    const options = teamEntry() ? ["全场","已签到","还没队伍"] : ["全场","已签到"];
    return field("lookup",criteria+" · 可修改示例",subjects[state.scene][0]) +
      choice("searchGroup","范围",options) +
      lead("固定示例 · 仅演示操作和依据，不随输入生成真实候选。") + card(entry);
  }

  function recommendation(page) {
    const info = entryNames[page];
    const p = app.currentPhase();
    if (!state.person.live) {
      return `<section class="panel narrow">${heading("先发布画像，再用推荐",info)}
        <div class="body">${blocked(page,page)}</div></section>`;
    }
    const actions = Object.keys(entryNames).filter(key=>key!==page && (key!=="team" || teamEntry()));
    const options = p.id==="after" ? "" : actions.map(key=>jump(key,entryNames[key])).join("");
    return `<section class="panel narrow">${heading(info,stories[state.scene].name+" · 已发布画像")}
      <div class="body">
      ${lead(p.label+" · "+p.find)}
      ${p.id==="after" ? note("仅回看曾经看过的同场介绍，不能新发请求。")+card("discover") :
        page==="discover" ? discovery() : conversation(page)}
      ${changingConditions()}
      <div class="choices">${options}${jump("home","我的画像")}</div>
      <a class="button" href="${original()}">返回活动首页</a></div></section>`;
  }

  Object.assign(app,{entryNames,ordinary,blocked,changingConditions,available,card,peerPage,recommendation});
}
