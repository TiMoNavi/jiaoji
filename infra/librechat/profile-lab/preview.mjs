// 画像实验台的预览页：模拟我们自己的前端会怎么呈现 ui_* 卡片、阶段和画布。
// 只读 state.json；“开始新的一场”会清空草稿并切换活动。
import { createServer } from "node:http";
import { EVENTS, STAGES, BLOCKS, checklist, freshState, load, save } from "./state.mjs";
const PORT = Number(process.env.PORT || 3082);
const page = String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>画像实验台 · 预览</title>
<style>
:root{--violet:#5b3df5;--lime:#d9f85f;--ink:#1d1b2e;--mute:#6b6880;--line:#e6e3f3;--bg:#f6f5fb}
*{box-sizing:border-box}body{margin:0;font:14px/1.6 system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;color:var(--ink);background:var(--bg)}
header{display:flex;gap:12px;align-items:center;padding:12px 20px;background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:2}
header h1{font-size:15px;margin:0 12px 0 0}select,button{font:inherit;padding:5px 10px;border-radius:8px;border:1px solid var(--line);background:#fff;cursor:pointer}
button.primary{background:var(--violet);color:#fff;border-color:var(--violet)}
.stages{display:flex;gap:6px;padding:12px 20px;flex-wrap:wrap}.stage{padding:4px 12px;border-radius:99px;background:#fff;border:1px solid var(--line);color:var(--mute)}
.stage.on{background:var(--violet);color:#fff;border-color:var(--violet)}.stage.past{color:var(--violet)}
main{display:grid;grid-template-columns:minmax(320px,1fr) minmax(380px,1.3fr);gap:20px;padding:0 20px 40px}
h2{font-size:13px;color:var(--mute);font-weight:600;margin:8px 0}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin-bottom:10px}
.card .meta{font-size:12px;color:var(--mute);margin-bottom:6px}.q{font-weight:600;margin:6px 0}
.opt{display:block;width:100%;text-align:left;margin:4px 0;padding:8px 10px;border-radius:10px;border:1px solid var(--line);background:#fbfaff}
.opt .d{display:block;font-size:12px;color:var(--mute)}.opt.rec{border-color:var(--violet)}.opt .tag{font-size:11px;background:var(--lime);border-radius:6px;padding:0 6px;margin-left:6px}
.opt.other{color:var(--mute)}.pv{font-size:12px;background:#f3f0ff;border-radius:8px;padding:6px 8px;margin-top:4px}
.cmp{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:6px 0;padding:8px;border-radius:10px;background:#fbfaff}
.cmp b{font-size:11px;color:var(--mute);display:block}.btns{display:flex;gap:6px;margin-top:6px}.btns span{padding:3px 10px;border-radius:8px;border:1px solid var(--line)}
.btns span:first-child{background:var(--violet);color:#fff;border-color:var(--violet)}
.canvas{background:#fff;border-radius:18px;border:1px solid var(--line);padding:22px}
.headline{font-size:20px;font-weight:700;margin:0 0 6px}.sec{margin-top:18px}.sec h3{font-size:13px;color:var(--violet);margin:0 0 8px;letter-spacing:.05em}
.fact{position:relative;padding:8px 10px;border-radius:10px;margin-bottom:6px;border:1px solid transparent}
.fact:hover{border-color:var(--line)}.fact.pending{border:1px dashed var(--violet);background:#faf8ff}
.badge{font-size:11px;border-radius:6px;padding:0 6px;margin-left:6px;vertical-align:1px}.b-inferred{background:#ffe9c7}.b-pending{background:var(--violet);color:#fff}.b-material{background:#e6f4ff}
.res{margin-top:4px;font-size:13px;background:#f6fbe3;border-left:3px solid var(--lime);padding:4px 8px;border-radius:4px}
.quote{display:none;font-size:12px;color:var(--mute);margin-top:4px}.fact:hover .quote{display:block}
.check{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 12px}.check span{font-size:12px;padding:2px 8px;border-radius:99px;background:#fff;border:1px solid var(--line)}
.check .done{background:var(--lime);border-color:var(--lime)}.check .req:not(.done){border-color:#f0a;}
details{margin-top:16px}pre{white-space:pre-wrap;font-size:12px;background:#fff;border:1px solid var(--line);border-radius:10px;padding:10px;max-height:360px;overflow:auto}
.empty{color:var(--mute);font-size:13px}
</style></head><body>
<header><h1>画像实验台</h1><select id="ev"></select><button class="primary" id="reset">开始新的一场</button><span id="upd" class="empty"></span></header>
<div class="stages" id="stages"></div>
<main><section><h2>对话里的卡片（模拟前端）</h2><div id="cards"></div></section>
<section><h2>画布</h2><div class="check" id="check"></div><div class="canvas" id="canvas"></div>
<details><summary>工具调用记录</summary><pre id="log"></pre></details></section></main>
<script>
const EVENTS=${JSON.stringify(EVENTS.map((e) => ({ id: e.id, name: e.name })))};
const STAGES=${JSON.stringify(STAGES)};const LABELS=${JSON.stringify(Object.fromEntries(Object.entries(BLOCKS).map(([k, v]) => [k, v.label])))};
const ORDER=["cover","about","experience","projects","purpose","offers","collaboration","interests","links","text"];
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const ev=document.getElementById("ev");ev.innerHTML=EVENTS.map(e=>'<option value="'+e.id+'">'+esc(e.name)+'</option>').join("");
document.getElementById("reset").onclick=async()=>{if(!confirm("清空当前草稿，开始新的一场？LibreChat 里也请新开一个对话。"))return;await fetch("/reset?event="+ev.value,{method:"POST"});last="";tick()};
let last="";
function factBody(f){const v=f.value||{};
 if(f.block==="cover")return '<p class="headline">'+esc(v.headline)+'</p>'+(v.intro?'<div>'+esc(v.intro)+'</div>':"");
 if(f.block==="about"){if(v.kind==="now")return '<b>现在在做</b> '+esc(v.position)+(v.paragraphs||[]).map(p=>'<div>'+esc(p)+'</div>').join("");if(v.kind==="info")return '<b>'+esc(v.label)+'</b> '+esc(v.value);if(v.kind==="tags")return (v.tags||[]).map(t=>'<span class="badge b-material">'+esc(t)+'</span>').join(" ");return esc(v.motto)}
 if(f.block==="experience")return '<b>'+esc(v.organization)+'</b> · '+esc(v.title)+(v.period?' <span class="empty">'+esc(v.period)+'</span>':"")+(v.details||[]).map(d=>'<div>· '+esc(d)+'</div>').join("")+(v.resources?'<div class="res">能为你提供：'+esc(v.resources)+'</div>':"");
 if(f.block==="projects")return '<b>'+esc(v.title)+'</b>'+(v.note?' — '+esc(v.note):"")+(v.description?'<div>'+esc(v.description)+'</div>':"");
 if(f.block==="links")return '<b>'+esc(v.title)+'</b> <span class="empty">'+esc(v.href)+'</span>';
 if(f.block==="text")return esc(v.markdown);
 if(f.block==="purpose")return '<div>'+esc(v.statement)+'</div>'+(v.topics||[]).map(t=>'<span class="badge b-material">'+esc(t)+'</span>').join(" ");
 return '<b>'+esc(v.title)+'</b>'+(v.note?' · '+esc(v.note):"")+(v.detail||v.description?'<div>'+esc(v.detail||v.description)+'</div>':"");}
function factHtml(f){const badges=(f.origin==="inferred"?'<span class="badge b-inferred">AI 提议</span>':f.origin==="material"?'<span class="badge b-material">来自资料</span>':f.origin==="picked"?'<span class="badge b-material">本人点选</span>':"")+(f.confirmed?"":'<span class="badge b-pending">待确认</span>');
 return '<div class="fact'+(f.confirmed?"":" pending")+'" title="'+esc(f.id)+'">'+factBody(f)+badges+(f.quote?'<div class="quote">原话：'+esc(f.quote)+'</div>':"")+'</div>'}
function cardHtml(c,s){const byId=id=>s.facts.find(f=>f.id===id);const t=new Date(c.at).toLocaleTimeString();
 if(c.type==="ask")return '<div class="card"><div class="meta">选项卡 · '+t+'</div>'+c.questions.map(q=>'<div class="q">'+(q.header?'<span class="badge b-material">'+esc(q.header)+'</span> ':"")+esc(q.question)+(q.multi?' <span class="empty">（可多选）</span>':"")+'</div>'+q.options.map(o=>'<span class="opt'+(o.recommended?" rec":"")+'">'+(o.writes?factBody({block:o.writes.block,value:o.writes.value||{}}):esc(o.label))+(o.recommended?'<span class="tag">推荐</span>':"")+(o.description?'<span class="d">'+esc(o.description)+'</span>':"")+(o.preview?'<div class="pv">'+(o.preview.fact&&byId(o.preview.fact)?factBody(byId(o.preview.fact)):esc(o.preview.text))+'</div>':"")+'</span>').join("")+'<span class="opt other">其他……</span>').join("")+'</div>';
 if(c.type==="confirm")return '<div class="card"><div class="meta">确认卡 · '+t+'</div>'+(c.prompt?'<div class="q">'+esc(c.prompt)+'</div>':"")+c.facts.map(id=>{const f=byId(id);if(!f)return '<div class="empty">（'+esc(id)+' 已删除）</div>';return '<div class="cmp"><div><b>你说的</b>'+esc(f.quote||"（没有原话，AI 推断）")+'</div><div><b>页面上写成</b>'+factBody(f)+(f.confirmed?' <span class="badge b-material">已确认</span>':"")+'</div></div>'}).join("")+'<div class="btns"><span>对</span><span>改一下</span><span>不要</span></div></div>';
 if(c.type==="preview")return '<div class="card"><div class="meta">预览'+(c.variant?' · '+esc(c.variant):"")+' · '+t+'</div>'+(c.caption?'<div class="q">'+esc(c.caption)+'</div>':"")+c.facts.map(id=>byId(id)?factHtml(byId(id)):"").join("")+'</div>';
 if(c.type==="stage")return '<div class="card"><div class="meta">阶段 · '+t+'</div>'+esc((STAGES.find(x=>x.id===c.from)||{}).label)+' → <b>'+esc((STAGES.find(x=>x.id===c.to)||{}).label)+'</b></div>';
 if(c.type==="upload")return '<div class="card"><div class="meta">上传卡 · '+t+'</div>'+esc(c.hint||"")+'<div class="btns">'+c.kinds.map(k=>'<span>'+({file:"上传文件",link:"粘贴链接",photo:"上传照片"}[k])+'</span>').join("")+'</div></div>';
 if(c.type==="contact")return '<div class="card"><div class="meta">联系方式面板 · '+t+'</div>'+esc(c.reason||"联系方式填在这里，页面上不会直接显示")+'</div>';
 return ""}
async function tick(){const r=await fetch("/state");const s=await r.json();const key=s.updatedAt+s.eventId;if(key===last)return;last=key;
 ev.value=s.eventId;document.getElementById("upd").textContent="更新于 "+new Date(s.updatedAt).toLocaleTimeString();
 const si=STAGES.findIndex(x=>x.id===s.stage);document.getElementById("stages").innerHTML=STAGES.map((x,i)=>'<span class="stage'+(i===si?" on":i<si?" past":"")+'">'+(i+1)+' '+esc(x.label)+'</span>').join("");
 document.getElementById("check").innerHTML=s.checklist.map(c=>'<span class="'+(c.done?"done ":"")+(c.required?"req":"")+'">'+esc(c.label)+' '+c.count+'/'+c.min+'</span>').join("");
 document.getElementById("cards").innerHTML=s.cards.length?s.cards.map(c=>cardHtml(c,s)).join(""):'<p class="empty">还没有卡片。在 LibreChat 里开始对话后，这里会出现 AI 发出的选项卡、确认卡和预览。</p>';
 const groups=ORDER.map(b=>[b,s.facts.filter(f=>f.block===b)]).filter(([,fs])=>fs.length);
 document.getElementById("canvas").innerHTML=groups.length?groups.map(([b,fs])=>'<div class="sec"><h3>'+esc(LABELS[b])+'</h3>'+fs.map(factHtml).join("")+'</div>').join(""):'<p class="empty">草稿是空的。</p>';
 document.getElementById("log").textContent=s.log.slice(-40).map(l=>l.at.slice(11,19)+"  "+(l.ok?"✓":"✗")+" "+l.tool+"  "+JSON.stringify(l.args)+"\n   → "+(l.result||"")).join("\n\n");}
tick();setInterval(tick,1500);
</script></body></html>`;

createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    return res.end(page);
  }
  if (req.method === "GET" && url.pathname === "/state") {
    const state = load();
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    return res.end(JSON.stringify({ ...state, checklist: checklist(state) }));
  }
  if (req.method === "POST" && url.pathname === "/reset") {
    save(freshState(url.searchParams.get("event") ?? undefined));
    res.writeHead(204);
    return res.end();
  }
  res.writeHead(404);
  res.end();
}).listen(PORT, "0.0.0.0", () => console.info(`preview on :${PORT}`));
