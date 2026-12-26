"use strict";

{
  const app = globalThis.wireframe;
  const { escapeValue } = app;
  const font = "Microsoft YaHei, PingFang SC, sans-serif";
  const ink = "#202526";
  const grey = "#555d60";
  const ruler = document.createElement("canvas").getContext("2d");

  function lines(text, size, width, weight) {
    ruler.font = weight + " " + size + "px " + font;
    const rows = [];
    let current = "";
    const units = text.replace(/\s+/g," ").match(/[“《（「]?.[，。、”》：；！）？」]{0,2}/gu) || [];
    for (const symbol of units) {
      if (current && ruler.measureText(current + symbol).width > width * 0.94) {
        rows.push(current);
        current = "";
      }
      current += symbol;
    }
    if (current) rows.push(current);
    if (rows.length===2 && size>=18 && rows[1].length<rows[0].length/2) {
      const middle = Math.ceil(units.length/2);
      const first = units.slice(0,middle).join("");
      const last = units.slice(middle).join("");
      if (ruler.measureText(last).width<=width*0.94 && ruler.measureText(first).width<=width*0.94) return [first,last];
    }
    return rows;
  }

  function section(layer,left,top,width) {
    let y = top;
    function write(text,size,lineHeight,weight = 400,fill = ink) {
      for (const line of lines(text,size,width,weight)) {
        layer.push(`<text x="${left}" y="${y + size}" fill="${fill}" font-weight="${weight}"
          font-size="${size}">${escapeValue(line)}</text>`);
        y += lineHeight;
      }
    }
    function rule() {
      layer.push(`<path d="M${left} ${y}h${width}" stroke="#bac1c1"/>`);
    }
    return {write,rule,end:() => y, space:(amount) => { y += amount; }};
  }

  function portrait(profile,x,y,size) {
    const art = profile.photo
      ? `<path d="M0 120 Q15 82 42 79 L42 63 H67 L67 80 Q96 85 110 120" fill="#71797c"/>
         <path d="M34 42 Q38 20 60 22 T80 52 L70 62 Q65 80 48 72 Q34 65 34 42Z" fill="#eee" stroke="${ink}"/>
         <path d="M29 54 Q16 21 52 13 Q82 8 88 42 Q75 42 65 32 L50 47 L44 39 Q40 45 35 63Z" fill="${ink}"/>
         <path d="M54 50h3m12 0h3m-11 11q5 3 9-1" stroke="${ink}" fill="none" stroke-width="2"/>
         <path d="M37 82 L54 98 L71 81" fill="#f1f1ee"/>`
      : `<text x="55" y="71" font-size="36" text-anchor="middle" font-weight="650">${escapeValue(profile.initials)}</text>`;
    return `<g transform="translate(${x} ${y}) scale(${size/110})">
      <rect width="110" height="120" rx="7" fill="#dce0de"/>
      <path d="M0 70L70 0 M30 120L110 40" stroke="#f5f6f5" stroke-width="2"/>${art}</g>`;
  }

  function cover(layer,p,width,pad,wide) {
    const size = wide ? 142 : 86;
    const x = width-pad-size;
    layer.push(`<rect width="${width}" height="7" fill="${ink}"/>`);
    const head = section(layer,pad,wide ? 32 : 21,width-2*pad);
    head.write("交集     /     个人主页",wide ? 15 : 13,22,600,grey);
    const y = head.end() + 20;
    const identity = section(layer,pad,y,x-pad-18);
    identity.write(p.name,wide ? 48 : 35,wide ? 62 : 46,700);
    identity.space(7);
    identity.write(p.title,wide ? 24 : 18,wide ? 35 : 27,550);
    layer.push(portrait(p,x,y+1,size));
    const base = Math.max(identity.end(),y+size*1.1)+12;
    const label = section(layer,pad,base,width-2*pad);
    if (p.context) label.write(p.context,wide ? 16 : 14,23,400,grey);
    label.space(wide ? 28 : 18);
    return label.end();
  }

  function block(layer,x,y,width,title,heading,text,wide) {
    if (!heading && !text) return y;
    const box = section(layer,x,y,width);
    box.rule();
    box.space(13);
    box.write(title,wide ? 15 : 13,23,550,grey);
    box.space(7);
    if (heading) box.write(heading,wide ? 24 : 19,wide ? 34 : 29,650);
    if (heading && text) box.space(7);
    if (text) box.write(text,wide ? 18 : 16,wide ? 30 : 26);
    box.space(wide ? 32 : 23);
    return box.end();
  }

  function body(layer,p,start,width,pad,wide) {
    const span = width-pad*2;
    const columns = wide && Boolean(p.work || p.detail);
    const left = columns ? 237 : span;
    const sections = [
      ["我能帮你","",p.offer],
      ["可以问我","",p.ask],
      ["做过的事",p.work,p.detail],
      ["一起做事","",p.how]
    ];
    const visible = sections.filter(([,heading,text])=>heading || text);
    let a = start;
    let b = start;
    visible.forEach(([label,heading,text],i) => {
      const title = "0"+(i+1)+"    /    "+label;
      if (columns && (label==="做过的事" || label==="一起做事")) {
        b = block(layer,pad+left+36,b,span-left-36,title,heading,text,wide);
      } else a = block(layer,pad,a,left,title,heading,text,wide);
    });
    return Math.max(a,b);
  }

  function paper(profile, format = "screen") {
    const wide = format==="screen" && window.innerWidth>=1040;
    const width = wide ? 760 : 352;
    const pad = wide ? 40 : 22;
    const layer = [];
    const start = cover(layer,profile,width,pad,wide);
    let end = start;
    if (format!=="preview") {
      const foot = section(layer,pad,body(layer,profile,start,width,pad,wide),width-pad*2);
      foot.rule();
      foot.space(15);
      if (profile.motto) foot.write("“"+profile.motto+"”",wide ? 18 : 15,27,550);
      foot.space(9);
      foot.write("交集    ·    虚构人物    /    线框示例",wide ? 14 : 12,20,400,grey);
      end = foot.end()+pad;
    }
    return `<svg class="resume" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${end}"
      role="img" aria-label="${escapeValue(profile.name)}的画像 · ${escapeValue(profile.title)}" font-family="${font}">
      <desc>${escapeValue(format==="preview" ? profile.title : [profile.offer,profile.ask,profile.work,profile.detail,profile.how].filter(Boolean).join(" · "))}</desc>
      <rect width="100%" height="100%" fill="#ffffff"/>${layer.join("")}</svg>`;
  }

  async function exportPoster(target,svg) {
    const status = document.getElementById("save-result");
    if (!svg || !status) return;
    target.disabled = true;
    const xml = new XMLSerializer().serializeToString(svg);
    const file = new Blob([xml],{type:"image/svg+xml;charset=utf-8"});
    const url = URL.createObjectURL(file);
    try {
      const photo = new Image();
      photo.src = url;
      await photo.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = Math.ceil(1080 * svg.viewBox.baseVal.height / svg.viewBox.baseVal.width);
      if (canvas.height>15000) throw new Error("length");
      canvas.getContext("2d").drawImage(photo,0,0,canvas.width,canvas.height);
      const png = await new Promise(done => canvas.toBlob(done,"image/png"));
      if (!png) throw new Error("format");
      const link = document.createElement("a");
      link.download = "交集-虚构画像-评审稿.png";
      link.href = URL.createObjectURL(png);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href),30000);
      status.textContent = "已请求保存 "+canvas.width+" × "+canvas.height+" 的 PNG。请查看浏览器下载列表。";
    } catch {
      status.textContent = "长图生成失败。请缩短示例文字或换用支持本地下载的浏览器后重试。";
    } finally {
      URL.revokeObjectURL(url);
      target.disabled = false;
    }
  }

  Object.assign(app,{paper,exportPoster});
}
