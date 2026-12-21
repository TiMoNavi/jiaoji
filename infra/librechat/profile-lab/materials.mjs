// 实验台的材料读取：把 LibreChat 存的上传文件交给解析服务（apps/parser），返回已遮蔽的正文。
// 访谈里模型可以看到联系方式（见 CLAUDE.md、10-decisions D23），这里不做替换。推荐链路不读取材料。
// 只在实验台使用：不做用户隔离（实验台只有少数几个测试账号）。正式实现见任务 12 的 material.* 工具。
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

const UPLOADS = process.env.LAB_UPLOADS || "/app/uploads";
const TYPES = {
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".md": "text/markdown",
  ".txt": "text/plain",
  ".html": "text/html",
};

// 以下规则只用于推荐链路的遮蔽（实验台目前不用）
const PATTERNS = [
  [/[A-Za-z0-9.%_+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[邮箱]"],
  [/(?<!\d)(?:\+?86[ -]?)?1[3-9]\d(?:[ -]?\d){8}(?!\d)/g, "[手机号]"],
  [/(微信(?:号)?|[Ww]e[Cc]hat|[Ww]eixin|[Vv][Xx])[：:\s]*[A-Za-z0-9_-]{3,}/g, "$1 [微信号]"],
  [/(?<!\d)\d{17}[\dXx](?!\d)/g, "[证件号]"],
];

export function redact(text) {
  const counts = {};
  let out = text;
  for (const [re, placeholder] of PATTERNS) {
    out = out.replace(re, (...args) => {
      const label = placeholder.replace(/\$1 /, "");
      counts[label] = (counts[label] ?? 0) + 1;
      return placeholder.includes("$1") ? `${args[1]} [微信号]` : placeholder;
    });
  }
  return { text: out, counts };
}

async function listFiles() {
  const owners = await readdir(UPLOADS).catch(() => []);
  const files = [];
  for (const owner of owners) {
    if (owner === "temp") continue;
    const dir = join(UPLOADS, owner);
    for (const name of await readdir(dir).catch(() => [])) {
      const match = name.match(/^([0-9a-f-]{36})__(.+)$/);
      if (!match) continue;
      const path = join(dir, name);
      const info = await stat(path);
      files.push({
        file_id: match[1],
        filename: match[2],
        path,
        bytes: info.size,
        type: TYPES[extname(match[2])] ?? "未知",
      });
    }
  }
  return files;
}

function extname(name) {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i).toLowerCase();
}

export async function materialList() {
  return (await listFiles()).map(({ path: _path, ...rest }) => rest);
}

export async function materialRead(fileId) {
  const file = (await listFiles()).find((f) => f.file_id === fileId);
  if (!file) throw new Error(`找不到文件 ${fileId}。先用 material_list 看一下有哪些文件。`);
  const mime = TYPES[extname(file.filename)];
  if (!mime)
    throw new Error(
      `实验台暂不支持读取 ${extname(file.filename) || "无扩展名"} 文件，请对方改成 PDF 或 Word 再传。`,
    );
  const url = process.env.MATERIAL_PARSER_URL;
  const token = process.env.MATERIAL_PARSER_TOKEN;
  if (!url || !token) throw new Error("解析服务没有配置，实验台暂时不能读取文件。");

  const response = await fetch(new URL("/document", url), {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": mime },
    body: await readFile(file.path),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    const reason =
      response.status === 422
        ? "文件无法解析（可能是扫描件或格式有问题）"
        : `解析服务返回 ${response.status}`;
    throw new Error(`${file.filename}：${reason}。请对方把内容直接粘贴到对话里。`);
  }
  const { pages } = await response.json();
  const out = pages.map((p) => ({ page: p.page, text: p.text.slice(0, 12000) }));
  return {
    filename: file.filename,
    pages: out,
    note: "访谈里可以用联系方式帮本人填写，但不要写进页面；页面上的联系方式由联系方式面板负责",
  };
}
