"use strict";

{
  const { manualSnapshot } = globalThis.wireframe;
  const phone = 390;
  const width = 1080;

  async function printStyles() {
    const zip = Uint8Array.from(atob(manualSnapshot.printCss),c=>c.charCodeAt(0));
    const raw = new Blob([zip]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Response(raw).text();
  }

  function copyPage(source) {
    const page = source.cloneNode(true);
    for (const image of page.querySelectorAll("img")) {
      if (image.src.startsWith("data:image/")) continue;
      const name = image.getAttribute("src").split("/").pop();
      const uri = manualSnapshot.pictures[name];
      if (!uri) throw new Error("image");
      image.src = uri;
    }
    for (const link of page.querySelectorAll(".skip-link")) link.remove();
    const measurement = document.createElement("div");
    measurement.className = "poster-measure";
    measurement.inert = true;
    measurement.append(page);
    document.body.append(measurement);
    return page;
  }

  async function pictureOf(page,css) {
    await Promise.all([...page.querySelectorAll("img")].map(img=>img.decode()));
    const height = Math.ceil(page.getBoundingClientRect().height);
    const pixels = Math.ceil(width*height/phone);
    if (height<1 || pixels>15000) throw new Error("length");
    const style = document.createElement("style");
    style.textContent = css;
    const print = page.cloneNode(true);
    print.prepend(style);
    const html = new XMLSerializer().serializeToString(print);
    const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${pixels}"
      viewBox="0 0 ${phone} ${height}"><foreignObject width="${phone}" height="${height}">${html}</foreignObject></svg>`;
    const image = new Image();
    image.src = "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(frame);
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = pixels;
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0,0,width,pixels);
    context.drawImage(image,0,0);
    const png = await new Promise(done=>canvas.toBlob(done,"image/png"));
    if (!png) throw new Error("format");
    return {png,pixels};
  }

  async function exportPoster(target,source) {
    const status = document.getElementById("save-result");
    if (!source || !status) return;
    target.disabled = true;
    status.textContent = "正在按手机阅读宽度排版…";
    let page;
    try {
      await document.fonts.ready;
      page = copyPage(source);
      const { png,pixels } = await pictureOf(page,await printStyles());
      if (!target.isConnected) return;
      const link = document.createElement("a");
      link.download = "交集-虚构个人说明书-评审稿.png";
      link.href = URL.createObjectURL(png);
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30000);
      status.textContent = "已请求保存 "+width+" × "+pixels+" 的 PNG。请查看浏览器下载列表。";
    } catch (error) {
      status.textContent = error.message==="length" ? "长图超出尺寸限制。请精简内容后重试。" :
        "本地长图生成失败。请确认图片加载完成，用新版 Chrome 或 Edge 重试。";
    } finally {
      page?.parentElement.remove();
      target.disabled = false;
    }
  }

  globalThis.wireframe.exportPoster = exportPoster;
}
