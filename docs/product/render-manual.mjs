// 只为可双击打开的阶段 1 线框生成快照。运行 node --import tsx docs/product/render-manual.mjs。
// 不读个人资料。原模板的结构、图标和网格来自 AmberPage，页面样式直接引用原文件。
import fs from "node:fs";
import {createRequire} from "node:module";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {gzipSync} from "node:zlib";
import {chromium} from "playwright";
import {AmberPage} from "../../packages/blocks/src/amber/page.tsx";

const repo=join(import.meta.dirname,"../..");
const out=join(import.meta.dirname,"wireframes");
const art="../../../apps/web/public/avatars/";
const resolve=createRequire(import.meta.url).resolve;
const moduleAt=(name,dir)=>pathToFileURL(resolve(name,{paths:[join(repo,dir)]})).href;
globalThis.React=(await import(moduleAt("react","packages/blocks"))).default;
const {createElement}=globalThis.React;
const {renderToStaticMarkup}=await import(moduleAt("react-dom/server","apps/web"));
const data = {
  name:"{{name}}",
  avatarUrls:{rect:art+"default-rect.png",contact:art+"contact-hi.png"},
  cover:{greeting:"Hello,",introduction:"{{title}}",motto:"{{motto}}",mesh:true},
  opening:{title:"我是{{name}}，很高兴认识你！",shortcuts:[
    {id:"about",title:"关于我",note:"我是谁",icon:"user"},
    {id:"experience",title:"做过的事",note:"我能做什么",icon:"briefcase"},
    {id:"contact",title:"联系我",note:"从话题开始",icon:"mail"}
  ]},
  about:{title:"关于我",subtitle:"About me",portrait:null,facts:[["怎么叫我","{{name}}"]],
    current:{title:"现在在做什么",role:"{{context}}",paragraphs:["{{title}}"]},
    tags:["{{tags}}"]},
  experience:{title:"做过的事",subtitle:"Experience",entries:[
    {title:"{{work}}",role:"{{context}}",details:["{{detail}}"],image:{src:art+"avatar-1.jpg",alt:"虚构的经历配图"}}
  ]},
  lists:[
    {id:"offers",title:"我能帮你什么",icon:"handshake",items:[{title:"{{offer}}",note:"一起做事",description:"{{how}}"}]},
    {id:"ask-me",title:"可以问我",icon:"coffee",items:[{title:"{{ask}}"}]}
  ],
  contact:{title:"联系我 / Happy to connect",headlineWithoutCodes:"想认识我？",qrCodes:[],links:[]},
  life:{title:"生活与兴趣",subtitle:"Life",photos:[{src:art+"avatar-1.jpg",alt:"虚构的生活配图"}],interests:[]}
};

function markup() {
  const page=createElement(AmberPage,{data,rootId:"reader",mode:"page",chrome:true});
  return renderToStaticMarkup(page)
    .replace(/<svg class="cover-mesh mesh-live"[\s\S]*?<\/svg>/g,"")
    .replace(/(<span class="default-avatar[^>]+>)<svg[\s\S]*?<\/svg>/g,"$1")
    .replace(/ style="[^"]*"/g,"")
    .replaceAll('loading="lazy"','loading="eager"')
    .replace("工作经历","做过的事");
}

function sheet() {
  const files=[join(repo,"packages/blocks/src/amber/amber.css"),join(out,"manual.css")];
  const css=files.map(file=>fs.readFileSync(file,"utf8").replaceAll("\r","")).join("\n");
  return gzipSync(css,{level:9}).toString("base64");
}

// file: 无权把外部图片转回像素。保留原图比例，另存本地 PNG 导出专用的小尺寸副本。
async function picture(page,name) {
  const input=fs.readFileSync(join(repo,"apps/web/public/avatars",name));
  if (name.endsWith(".jpg")) return "data:image/jpeg;base64,"+input.toString("base64");
  return page.evaluate(async ({uri,width})=>{
    const img=new Image();
    img.src=uri;
    await img.decode();
    const canvas=document.createElement("canvas");
    canvas.width=Math.min(width,img.width);
    canvas.height=Math.round(img.height*canvas.width/img.width);
    const context=canvas.getContext("2d");
    context.imageSmoothingQuality="high";
    context.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas.toDataURL("image/webp",.96);
  },{uri:"data:image/png;base64,"+input.toString("base64"),width:name==="contact-hi.png"?380:500});
}

async function build() {
  const browser=await chromium.launch({channel:"chrome",headless:true});
  try {
    const page=await browser.newPage({offline:true});
    const artFiles={};
    for (const name of ["default-rect.png","contact-hi.png","avatar-1.jpg"]) artFiles[name]=await picture(page,name);
    const result={html:markup(),printCss:sheet(),pictures:artFiles};
    const banner='"use strict";\n\n// 由 docs/product/render-manual.mjs 生成。含原说明书静态标记、离线印刷样式和原头像的导出副本。\n';
    fs.writeFileSync(join(out,"manual-snapshot.js"),banner+"globalThis.wireframe.manualSnapshot = "+JSON.stringify(result,null,2)+";\n");
  } finally {
    await browser.close();
  }
}

build().catch(error=>{console.error(error.message);process.exitCode=1;});
