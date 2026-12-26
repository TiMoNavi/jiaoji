/*
 * Amber 模板 template.js 的 React 版：同样的元素、同样的类名和 id，所以模板的 CSS（amber.css）原样生效。
 * 各栏目沿用 template.js 的结构。和原版不同的只有这几处（都是因为这里是服务端渲染）：
 * - 图标直接内联，不再从 window.profileIcons 取；
 * - 不做图片加载失败后移除、照片按比例自动选 cover/contain（这两件靠浏览器脚本）；
 * - 封面网格动画、二维码弹窗是客户端组件（cover-mesh.tsx、qr.tsx）。
 */

export { AmberIcon } from "./sections/elements";
export { Cover, Opening, About } from "./sections/introduction";
export { Previews, Products, Experience, FeaturedProject } from "./sections/work";
export { InterestList, Collaboration, Lists, Contact, Life } from "./sections/community";
export {
  Stack,
  TextBlocks,
  cloudPattern,
  Cloud,
  CloudFallback,
  Clouds,
  Quote,
  Stats,
} from "./sections/extras";
