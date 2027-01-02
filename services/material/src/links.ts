import { load } from "cheerio";
import { z } from "zod";
import { fetchPublic, LinkError, normalizeLink } from "./fetch";
import { redactMaterial } from "./files";

export const LinkContent = z.object({
  platform: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  text: z.string(),
  points: z.array(z.string()).max(30),
  cover: z.object({ key: z.string(), type: z.string() }).nullable(),
  backlinks: z.array(z.string()),
});
export type LinkContent = z.infer<typeof LinkContent>;

const githubRepo = z.object({
  full_name: z.string(),
  description: z.string().nullable(),
  stargazers_count: z.number(),
  language: z.string().nullable(),
  private: z.boolean().default(false),
});

type GithubRequest = (path: string, accept?: string) => Promise<string>;
async function repository(api: GithubRequest, endpoint: string) {
  const repo = githubRepo.parse(JSON.parse(await api(endpoint)));
  if (repo.private) throw new LinkError("not_found", "仓库未公开");
  const [languages, readme] = await Promise.all([
    api(endpoint + "/languages").then(JSON.parse),
    api(endpoint + "/readme", "application/vnd.github.raw+json").catch((error: unknown) => {
      if (error instanceof LinkError && error.reason === "not_found") return "";
      throw error;
    }),
  ]);
  const points = [
    `仓库：${repo.full_name}`,
    `Stars：${repo.stargazers_count}`,
    ...Object.entries(z.record(z.string(), z.number()).parse(languages))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([language, bytes]) => `${language}：${bytes} 字节`),
  ];
  return {
    title: repo.full_name,
    description: repo.description,
    text: [repo.description, ...points, readme].filter(Boolean).join("\n\n"),
    points,
  };
}
async function githubAuthor(api: GithubRequest, owner: string) {
  const [profile, repos] = await Promise.all([
    api(`/users/${owner}`)
      .then(JSON.parse)
      .then(
        z.object({
          name: z.string().nullable(),
          bio: z.string().nullable(),
          login: z.string(),
          public_repos: z.number(),
        }).parse,
      ),
    api(`/users/${owner}/repos?per_page=100&sort=pushed`)
      .then(JSON.parse)
      .then(z.array(githubRepo).parse),
  ]);
  const top = repos
    .filter((repo) => !repo.private)
    .sort((a, b) => b.stargazers_count - a.stargazers_count)
    .slice(0, 8);
  const points = [
    `公开仓库：${profile.public_repos}`,
    ...top.map(
      (repo) =>
        `${repo.full_name} · ${repo.stargazers_count} stars${repo.language ? ` · ${repo.language}` : ""}${repo.description ? ` · ${repo.description}` : ""}`,
    ),
  ];
  return {
    title: profile.name || profile.login,
    description: profile.bio,
    text: [profile.bio, ...points].filter(Boolean).join("\n\n"),
    points,
  };
}
async function github(url: URL, token: string | undefined, signal: AbortSignal) {
  const match = /^\/([a-z0-9-]+)(?:\/([A-Za-z0-9_.-]+))?\/?$/i.exec(url.pathname);
  if (!match) return null;
  const [, owner, name] = match;
  const api = async (path: string, accept = "application/vnd.github+json") =>
    (
      await fetchPublic("https://api.github.com" + path, {
        signal,
        redirects: false,
        headers: { Accept: accept, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      })
    ).bytes.toString("utf8");
  const endpoint = `/repos/${owner}/${name}`;
  return name ? repository(api, endpoint) : githubAuthor(api, owner!);
}

async function crossref(url: URL, signal: AbortSignal) {
  const doi = decodeURIComponent(url.pathname.slice(1));
  if (!/^10\.\d{4,9}\/.{1,400}$/u.test(doi)) return null;
  const response = await fetchPublic(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
    signal,
  });
  const data = z
    .object({
      message: z.object({
        title: z.array(z.string()).optional(),
        abstract: z.string().optional(),
        author: z
          .array(z.object({ given: z.string().optional(), family: z.string().optional() }))
          .optional(),
      }),
    })
    .parse(JSON.parse(response.bytes.toString("utf8"))).message;
  const title = data.title?.[0] ?? null;
  const description = data.abstract ? load(data.abstract).text() : null;
  const points = (data.author ?? [])
    .slice(0, 15)
    .map(({ given, family }) => [given, family].filter(Boolean).join(" "));
  return {
    platform: "crossref",
    title,
    description,
    points,
    text: [title, ...points, description].filter(Boolean).join("\n\n"),
  };
}
async function arxiv(url: URL, signal: AbortSignal) {
  const id = /^\/(?:abs|pdf)\/([\w./-]{1,80}?)(?:\.pdf)?$/u.exec(url.pathname)?.[1];
  if (!id) return null;
  const response = await fetchPublic(
    `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`,
    { signal },
  );
  const xml = load(response.bytes.toString("utf8"), { xml: true });
  const entry = xml("entry");
  const title = entry.find("title").first().text().replace(/\s+/g, " ").trim();
  if (!entry.length || !title || title === "Error") throw new LinkError("not_found", "论文不存在");
  const description = entry.find("summary").first().text().replace(/\s+/g, " ").trim();
  const points = entry
    .find("author > name")
    .toArray()
    .slice(0, 15)
    .map((node) => xml(node).text());
  return {
    platform: "arxiv",
    title,
    description,
    points,
    text: [title, ...points, description].filter(Boolean).join("\n\n"),
  };
}
async function paper(url: URL, signal: AbortSignal) {
  if (url.hostname === "doi.org" || url.hostname === "dx.doi.org") return crossref(url, signal);
  if (url.hostname === "arxiv.org") return arxiv(url, signal);
  return null;
}

type LinkConfig = {
  githubToken?: string;
  storeCover: (bytes: Buffer, type: string) => Promise<string>;
};
type PageResponse = Awaited<ReturnType<typeof fetchPublic>>;
function readWebBody($: ReturnType<typeof load>, response: PageResponse) {
  const bili = /(^|\.)bilibili\.com$/iu.test(response.url.hostname);
  const onlyMeta =
    /(^|\.)(bilibili\.com|spotify\.com|douban\.com|xiaohongshu\.com|qq\.com|linkedin\.com|strava\.com|gotokeep\.com|163\.com|steamcommunity\.com)$/iu.test(
      response.url.hostname,
    );
  $("script,style,template,iframe,svg,header,nav,footer,form,noscript").remove();
  const main = $("article,main,[role=main]").first();
  const content = main.length ? main : $("body");
  const points = onlyMeta
    ? []
    : content
        .find("h1,h2,h3")
        .toArray()
        .slice(0, 20)
        .map((node) => $(node).text().trim());
  const paragraphs = content
    .find("h1,h2,h3,p,li,blockquote,pre")
    .toArray()
    .slice(0, 500)
    .map((node) => $(node).text().trim())
    .filter(Boolean);
  return { bili, onlyMeta, points, paragraphs, content };
}
async function fetchCover(
  image: string | null,
  response: PageResponse,
  signal: AbortSignal,
  config: LinkConfig,
) {
  let cover: LinkContent["cover"] = null;
  if (image) {
    try {
      const imageResponse = await fetchPublic(new URL(image, response.url).href, {
        signal,
        maxBytes: 2 * 1024 * 1024,
      });
      if (["image/jpeg", "image/png", "image/webp"].includes(imageResponse.mime)) {
        cover = {
          key: await config.storeCover(imageResponse.bytes, imageResponse.mime),
          type: imageResponse.mime,
        };
      }
    } catch {
      // 页面正文仍可用。
    }
  }
  return cover;
}
async function readHtml(
  response: PageResponse,
  signal: AbortSignal,
  config: LinkConfig,
): Promise<LinkContent> {
  const $ = load(response.bytes.toString("utf8"));
  const meta = (name: string) =>
    $(`meta[property="${name}"],meta[name="${name}"]`).first().attr("content")?.trim() || null;
  const title = meta("og:title") || $("title").first().text().trim() || null;
  const description = meta("og:description") || meta("description");
  const backlinks = $("a[rel~=me]")
    .toArray()
    .slice(0, 50)
    .flatMap((node) => {
      try {
        const href = $(node).attr("href");
        return href ? [normalizeLink(new URL(href, response.url).href).href] : [];
      } catch {
        return [];
      }
    });
  const { bili, onlyMeta, points, paragraphs, content } = readWebBody($, response);
  const image = meta("og:image");
  const cover = await fetchCover(image, response, signal, config);
  return {
    platform: bili ? "bilibili" : "web",
    title,
    description,
    points,
    backlinks,
    cover,
    text: onlyMeta
      ? [title, description].filter(Boolean).join("\n\n")
      : paragraphs.join("\n\n") || content.text().trim(),
  };
}
async function readPage(url: URL, signal: AbortSignal, config: LinkConfig): Promise<LinkContent> {
  const response = await fetchPublic(url.href, { signal });
  if (response.mime === "text/plain" || response.mime === "text/markdown") {
    return {
      platform: "web",
      title: null,
      description: null,
      text: response.bytes.toString("utf8"),
      points: [],
      cover: null,
      backlinks: [],
    };
  } else if (response.mime === "text/html" || response.mime === "application/xhtml+xml") {
    return readHtml(response, signal, config);
  } else {
    throw new LinkError("unsupported", "该链接未返回支持的网页或文本格式");
  }
}
export function createLinkReader(config: LinkConfig) {
  return async (value: string) => {
    const url = normalizeLink(value);
    const signal = AbortSignal.timeout(10_000);
    let result: LinkContent | null = null;
    if (url.hostname === "github.com") {
      const data = await github(url, config.githubToken, signal);
      if (data) result = { ...data, platform: "github", cover: null, backlinks: [] };
    }
    const article = result ? null : await paper(url, signal);
    if (article) result = { ...article, cover: null, backlinks: [] };
    if (!result) result = await readPage(url, signal, config);
    return {
      ...result,
      title: result.title ? redactMaterial(result.title).slice(0, 250) : null,
      description: result.description ? redactMaterial(result.description).slice(0, 1500) : null,
      text: redactMaterial(result.text).slice(0, 240_000),
      points: result.points.map((point) => redactMaterial(point).slice(0, 500)),
    };
  };
}
