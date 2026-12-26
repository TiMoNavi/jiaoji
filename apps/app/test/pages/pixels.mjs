// 同一台机器的渐变、抗锯齿边缘可能有极小的取整差。任何大色差或大面积变化均不接受。
async function measure(images) {
  const decode = async (source) => {
    const image = new Image();
    image.src = "data:image/png;base64," + source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height);
  };
  const [before, after] = await Promise.all(images.map(decode));
  if (before.width !== after.width || before.height !== after.height) throw Error("截图尺寸变化");
  let max = 0,
    count = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    let delta = 0;
    for (let j = i; j < i + 4; j++)
      delta = Math.max(delta, Math.abs(before.data[j] - after.data[j]));
    max = Math.max(max, delta);
    if (delta > 8) count++;
  }
  return { max, count, total: before.width * before.height };
}

export async function samePicture(browser, a, b, name) {
  if (a.equals(b)) return true;
  const empty = await browser.newPage();
  try {
    const stats = await empty.evaluate(
      measure,
      [a, b].map((x) => x.toString("base64")),
    );
    console.info("pixels", name, JSON.stringify(stats));
    return stats.count <= stats.total / 10000 && stats.max <= 24;
  } finally {
    await empty.close();
  }
}
