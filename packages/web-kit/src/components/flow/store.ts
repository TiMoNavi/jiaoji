"use client";

/** 进场时选的内容，带到对话页。只存在浏览器里，演示用。联系方式不进这里。 */
export type Intro = {
  name: string;
  role: string;
  skills: string[];
  interests: string[];
  material: string;
};

const KEY = "jiaoji-intro";

export const sampleIntro: Intro = {
  name: "阿游",
  role: "产品经理",
  skills: ["用户访谈", "原型设计", "数据分析"],
  interests: ["播客", "徒步", "独立游戏"],
  material: "",
};

export function saveIntro(intro: Intro) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(intro));
  } catch {
    // 无痕模式写不进去时，对话页用示例数据
  }
}

export function loadSavedIntro(): Intro | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    return raw ? { ...sampleIntro, ...(JSON.parse(raw) as Partial<Intro>) } : null;
  } catch {
    return null;
  }
}

export function loadIntro(): Intro {
  return loadSavedIntro() ?? sampleIntro;
}

/** 手机号、邮箱、微信号、QQ 号在发给模型前换成占位符（项目规则）。 */
export function hideContacts(text: string) {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "［邮箱已隐藏］")
    .replace(/(?<!\d)1[3-9]\d{9}(?!\d)/g, "［手机号已隐藏］")
    .replace(/(qq|扣扣)\s*(号)?\s*[:：是]?\s*[1-9]\d{4,11}/gi, "［QQ 号已隐藏］")
    .replace(/(微信|wechat|vx)\s*(号)?\s*[:：是]?\s*[a-zA-Z][\w-]{5,19}/gi, "［微信号已隐藏］");
}
