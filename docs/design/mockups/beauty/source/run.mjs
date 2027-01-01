/* eslint-disable */
import { build } from "esbuild"; import { createRequire } from "module"; import fs from "fs";
const { chromium } = createRequire(import.meta.url)("playwright");
const js=(await build({entryPoints:["main.js"],bundle:true,write:false,format:"iife",minify:true})).outputFiles[0].text;
const want=process.argv.slice(2).filter(a=>!a.startsWith("--")), opt=Object.fromEntries(process.argv.filter(a=>a.startsWith("--")).map(a=>a.slice(2).split("=")));
const b=await chromium.launch({args:["--use-angle=swiftshader","--enable-unsafe-swiftshader","--ignore-gpu-blocklist"]});
const open=async()=>{const p=await b.newPage(); p.on("pageerror",e=>console.log("ERR",e.message)); await p.setContent("<body></body>"); await p.addScriptTag({content:js}); return p;};
const p0=await open(); const all=Object.entries(await p0.evaluate("list")).flatMap(([k,v])=>v.map(n=>k+"/"+n)).filter(x=>!want.length||want.some(w=>x.startsWith(w)));
const view={props:{az:.5,el:.32},pose:{az:.25,el:.16},scene:{az:.38,el:.46},isle:{az:.3,el:.5},world:{az:.12,el:.42,w:1800,h:1000}};
const q=[...all]; fs.mkdirSync("out",{recursive:true});
await Promise.all([0,1,2].map(async i=>{const p=i?await open():p0; for(let x;(x=q.shift());){const t=Date.now(),[k,n]=x.split("/"); const size=+(opt.size||0); const o={...view[k],samples:+(opt.samples||40),...(size?{w:size,h:k==="world"?size*.56|0:size}:{})}; try{const d=await p.evaluate(([k,n,o])=>go(k,n,o),[k,n,o]); fs.writeFileSync(`out/${k}-${n}.png`,Buffer.from(d.split(",")[1],"base64")); console.log(x,((Date.now()-t)/1000).toFixed(1)+"s");}catch(e){console.log("FAIL",x,e.message.slice(0,200));}}}));
await b.close();
