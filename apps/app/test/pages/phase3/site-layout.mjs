import assert from "node:assert/strict";
import { origin } from "./backend.mjs";
import { checkLayout, ready, reviewPage, sequence, shot } from "./capture.mjs";

export const button = (scope, name) => scope.getByRole("button", { name, exact: true });
export const panel = (page, id) =>
  page.locator('.presentation-panel[data-state="active"][data-scene="' + id + '"]');
const imagePaths = ["/brand.svg", "/avatars/default-circle.png"];

function permitted(request) {
  const url = new URL(request.url());
  if (
    request.method() !== "GET" ||
    url.origin !== origin ||
    /^\/(?:api|dev|mock-media|preview-assets)(?:\/|$)/.test(url.pathname)
  )
    return false;
  if (request.isNavigationRequest()) return url.pathname === "/";
  if (request.resourceType() !== "image" && !url.pathname.endsWith("/_next/image")) return true;
  const src = url.pathname.endsWith("/_next/image") ? url.searchParams.get("url") : url.pathname;
  return imagePaths.includes(src);
}

export async function publicSite(browser, viewport, folder) {
  assert.equal(process.env.PAGE_TEST_EXAMPLE, "1", "仅可在本机示例模式下检查官网");
  assert.equal(origin, "https://event.jiaoji.test");
  const { page, errors } = await reviewPage(browser, viewport);
  // 只读公开页面，继续交给 reviewPage 装好的本机转发。禁止登录、数据接口和未审阅的图片。
  await page.route("**/*", async (route) => {
    if (permitted(route.request())) return route.fallback();
    errors.push("公开站请求了非演示资源");
    await route.abort();
  });
  return { page, errors, viewport, folder, records: [], checks: [] };
}

export async function active(page, id) {
  const current = panel(page, id);
  await current.waitFor();
  await page.locator('.presentation-shell[data-transitioning="false"]').waitFor();
  await page.locator('.site-glass-nav[data-scene="' + id + '"]').waitFor();
  assert.equal(await current.getAttribute("aria-hidden"), "false");
  assert.equal(await page.locator('.presentation-panel[inert][aria-hidden="true"]').count(), 5);
  const url = new URL(page.url());
  assert.equal(url.origin, origin);
  assert.equal(url.pathname, "/");
  assert(!url.search && (url.hash === "#" + id || (id === "top" && !url.hash)));
  return current;
}

function checkText(root) {
  const nodes = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  const issues = [];
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const owner = node.parentElement;
    if (
      !node.textContent.trim() ||
      // 渐显标题只按实际可见的字检查，屏幕阅读器使用的 1 像素副本不作布局依据。
      owner.closest(
        'script,style,[aria-hidden="true"]:not(.ui-trv > span),.sr-only,.ui-trv__sr,.ui-bx__layer--out',
      )
    )
      continue;
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    if (!text.width || !text.height) continue;
    // 只报告无法通过内层原生滚动看到的部分。跑马灯和装饰图层不属于正文。
    let checkX = true;
    let checkY = true;
    for (let el = owner; el && root.contains(el); el = el.parentElement) {
      const css = getComputedStyle(el);
      if (/auto|scroll/.test(css.overflowX)) checkX = false;
      if (/auto|scroll/.test(css.overflowY)) checkY = false;
      const box = el.getBoundingClientRect();
      const x =
        checkX &&
        /hidden|clip/.test(css.overflowX) &&
        (text.left < box.left - 3 || text.right > box.right + 3);
      const y =
        checkY &&
        /hidden|clip/.test(css.overflowY) &&
        (text.top < box.top - 3 || text.bottom > box.bottom + 3);
      if (x || y) {
        issues.push([owner.tagName, el.tagName, el.classList[0] ?? "", x ? "横向" : "纵向"]);
        break;
      }
    }
  }
  return issues.slice(0, 8);
}

function safeScene(paths) {
  if (
    /127\.0\.0\.1|localhost|[a-z]:\\|\bamber\b|项目 AI|示例回复|AI 在群里|@AI|悬停/i.test(
      document.body.innerText,
    )
  )
    return false;
  return [...document.images].every((image) => {
    const url = new URL(image.currentSrc || image.src);
    const path = url.pathname.endsWith("/_next/image") ? url.searchParams.get("url") : url.pathname;
    return url.origin === location.origin && paths.includes(path);
  });
}

export async function defaultPortrait(scope) {
  const photo = scope.locator("img");
  await photo.waitFor();
  assert.equal(await photo.count(), 1);
  assert(
    await photo.evaluate(async (img) => {
      await img.decode();
      const url = new URL(img.currentSrc || img.src);
      const path = url.pathname.endsWith("/_next/image")
        ? url.searchParams.get("url")
        : url.pathname;
      return path === "/avatars/default-circle.png" && img.naturalWidth > 0 && img.clientWidth > 0;
    }),
    "单人示例应显示产品默认头像",
  );
}

export async function record(context, key, title, selector, one = false) {
  const { page, folder, errors, records } = context;
  await ready(page);
  await checkLayout(page);
  assert.equal(errors.length, 0, key + " 出现未获准的资源或页面错误");
  assert(await page.evaluate(safeScene, imagePaths), key + " 存在不应截图的资料或内容");
  const root = page.locator(selector);
  assert.equal(await root.count(), 1);
  assert.deepEqual(await root.evaluate(checkText), [], key + " 正文被不可滚动的容器裁切");
  const name = "site-" + key;
  const images = one
    ? [await shot(page, folder, name)]
    : await sequence(page, folder, name, selector);
  records.push({ title, images });
}

export const sceneSelector = (id) =>
  '.presentation-panel[data-scene="' + id + '"][data-state="active"]';
export const sceneRecord = (context, id, title) => record(context, id, title, sceneSelector(id));
