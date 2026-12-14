#!/usr/bin/env python3
"""
生成 src/amber/amber.css 和 src/amber/icons.ts。

素材来源（都只读，不手改生成的文件）：
- references/profile-template/template.css、icons.js：Amber 个人说明书模板（MIT，Amber Huang；图标为 Lucide，ISC）。
- prototypes/（产品方让另一个 AI 做的积木原型，未入库）：build-profile-blocks-preview.py 里的 `effects`，
  assets/profile-visual/preview-blocks.css（首屏网格、词块拼图、联系我的 1/2/4 张二维码排法）、
  profile-block-visual-study.html 里“一句话”“一些数字”的样式。

做的事只有两件，别的都原样：
1. 给每条规则加 `.amber ` 前缀（模板的 CSS 是整页的：`:root`、`body`、`main` 之类的选择器改成作用在 `.amber` 容器上），
   这样放进别的页面不会污染它，也不会被别的页面的样式（Tailwind 的预设等）破坏。
2. 原型有一处 bug：词块的 `<ul class="mosaic">` 与模板里“盖洛普”小方块图标的 `.mosaic` 同名，
   导致 `.mosaic:last-child{transform:scaleX(-1)}` 把词块整个镜像了。词块改用 `.word-cloud`，不再带 `mosaic` 这个类。

用法：python3 packages/blocks/scripts/build-amber-assets.py <仓库根目录> <prototypes 目录>
"""
import json
import re
import sys
from pathlib import Path

repo = Path(sys.argv[1])
proto = Path(sys.argv[2])
out = Path(__file__).resolve().parents[1] / "src" / "amber"


def split_rules(css: str):
    """把 CSS 切成顶层规则 [(prelude, body)]；不处理注释里的花括号（来源里没有）"""
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    rules, depth, start, prelude = [], 0, 0, ""
    i = 0
    while i < len(css):
        c = css[i]
        if c == "{":
            if depth == 0:
                prelude = css[start:i].strip()
                start = i + 1
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                rules.append((prelude, css[start:i]))
                start = i + 1
        i += 1
    return rules


def split_selectors(sel: str):
    parts, depth, cur = [], 0, ""
    for ch in sel:
        if ch in "([":
            depth += 1
        elif ch in ")]":
            depth -= 1
        if ch == "," and depth == 0:
            parts.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        parts.append(cur.strip())
    return parts


def scope_selector(sel: str):
    """返回加了前缀的选择器；None 表示这条选择器丢弃（作用在 html 上的）"""
    if sel == ":root":
        return ".amber"
    if sel == "html" or sel.startswith("html "):
        return None
    if sel == "body":
        return ".amber"
    if sel.startswith("body::") or sel.startswith("body:"):
        return ".amber" + sel[4:]
    if sel == "*":
        return ".amber, .amber *"
    if sel in ("*,*:before,*:after",):
        return ".amber *, .amber *:before, .amber *:after"
    if re.match(r"^main\b", sel):
        return ".amber-main" + sel[4:]
    return ".amber " + sel


def scope_css(css: str) -> str:
    chunks = []
    for prelude, body in split_rules(css):
        if prelude.startswith("@keyframes") or prelude.startswith("@font-face"):
            chunks.append(f"{prelude} {{{body}}}")
        elif prelude.startswith("@media"):
            inner = scope_css(body)
            if inner.strip():
                chunks.append(f"{prelude} {{\n{inner}\n}}")
        elif prelude.startswith("@"):
            chunks.append(f"{prelude} {{{body}}}")
        else:
            sels = [s for s in (scope_selector(x) for x in split_selectors(prelude)) if s]
            if sels:
                chunks.append(f"{', '.join(sels)} {{{body}}}")
    return "\n".join(chunks)


template_css = (repo / "references/profile-template/template.css").read_text(encoding="utf-8")

build_py = (proto / "build-profile-blocks-preview.py").read_text(encoding="utf-8")
effects = re.search(r"effects = '''(.*?)'''", build_py, re.S).group(1)
# 预览页专用的工具条（切换二维码、照片墙张数）不属于积木本身
effects = "\n".join(
    line for line in effects.splitlines() if "preview-toolbar" not in line
)

preview_blocks = (proto / "assets/profile-visual/preview-blocks.css").read_text(encoding="utf-8")
# bug 修复：词块不再带 mosaic 类（见文件头第 2 条）
preview_blocks = preview_blocks.replace(".word-cloud.mosaic {", ".word-cloud {").replace(".mosaic .tile", ".word-cloud .tile")
preview_blocks = re.sub(r"\.mosaic-(\w+) \.tile", r".word-cloud.mosaic-\1 .tile", preview_blocks)
preview_blocks = preview_blocks.replace(".mosaic .tile:nth-child", ".word-cloud .tile:nth-child")
preview_blocks = preview_blocks.replace(".mosaic .tile", ".word-cloud .tile").replace(".mosaic .tile-", ".word-cloud .tile-")
preview_blocks = re.sub(r"(?<![\w-])\.mosaic \.", ".word-cloud .", preview_blocks)
preview_blocks = preview_blocks.replace(".mosaic .tile-a", ".word-cloud .tile-a")
preview_blocks = preview_blocks.replace(".sample-divider {width:820px;margin:13px 0 0 310px;", ".sample-divider {width:820px;margin:13px 0 0 310px;")
for tag in ("a", "b", "c", "d", "e"):
    preview_blocks = preview_blocks.replace(f".mosaic .tile-{tag}", f".word-cloud .tile-{tag}")
# 三个词的拼法：原型没有，只补这一处（8×3 格子，不留空）
trio = """
.word-cloud.mosaic-trio .tile-a {grid-area:1/1/4/4;font-size:20px;font-weight:750;color:#6830db;background:#f2edff}
.word-cloud.mosaic-trio .tile-b {grid-area:1/4/2/9;font-size:17px;color:#514171;background:#f8f6fc}
.word-cloud.mosaic-trio .tile-c {grid-area:2/4/4/9;font-size:19px;color:#7345bc;background:#f4f0fb}
"""

study = (proto / "profile-block-visual-study.html").read_text(encoding="utf-8")
style = re.search(r"<style>(.*?)</style>", study, re.S).group(1)
wanted = []
for sel_body in split_rules(style):
    prelude, body = sel_body
    if re.search(r"(^|[ ,.])(\.block|\.heading|\.quote|\.stats?|\.foot)\b", prelude) and "cloud" not in prelude and ".opening" not in prelude and ".about" not in prelude and ".heading-note" not in prelude and "ico" not in prelude.split(" ")[-1:]:
        wanted.append(f"{prelude} {{{body}}}")
study_css = "\n".join(wanted)
# 展示“一句话”的最终样式：study 里先给了带框版本，最后用 border:0 覆盖；这里直接取最终结果
study_css = study_css.replace("#quote .quote::before { content:\"“\"", "#quote .quote::before { content:none; --unused:\"“\"")

amber_root_extra = """
.amber { --serif: Georgia, "Times New Roman", serif; }
"""

parts = [
    "/* 由 scripts/build-amber-assets.py 生成，不要手改。来源与改动见该脚本的说明。 */",
    "/* Amber Huang 的个人说明书模板，MIT License（references/profile-template/amber-license.txt）。 */",
    scope_css(template_css),
    scope_css(amber_root_extra),
    "/* ---- 以下来自 prototypes/（积木原型） ---- */",
    scope_css(effects),
    scope_css(preview_blocks + trio),
    scope_css(study_css),
    "/* ---- 手写的补充（src/amber/extra.css，不经过前缀处理） ---- */",
    (out / "extra.css").read_text(encoding="utf-8"),
]
(out / "amber.css").write_text("\n".join(parts) + "\n", encoding="utf-8")

# 图标：icons.js 里 window.profileIcons = { name: "<svg ...>…</svg>" }
icons_js = (repo / "references/profile-template/icons.js").read_text(encoding="utf-8")
entries = re.findall(r'^\s*"([\w-]+)":\s*("(?:[^"\\]|\\.)*"),?\s*$', icons_js, re.M)
icons = {}
for name, literal in entries:
    svg = json.loads(literal)
    m = re.match(r"<svg ([^>]*)>(.*)</svg>$", svg, re.S)
    attrs = dict(re.findall(r'([\w:-]+)="([^"]*)"', m.group(1)))
    icons[name] = {"viewBox": attrs["viewBox"], "className": attrs["class"], "inner": m.group(2)}
ts = (
    "/**\n * Lucide 图标（ISC License，Copyright (c) 2026 Lucide Icons and Contributors），\n"
    " * 取自 references/profile-template/icons.js，由 scripts/build-amber-assets.py 生成，不要手改。\n */\n"
    "export const AMBER_ICONS: Record<string, { viewBox: string; className: string; inner: string }> = "
    + json.dumps(icons, ensure_ascii=False, indent=2)
    + ";\n"
)
(out / "icons.ts").write_text(ts, encoding="utf-8")
print("amber.css", (out / "amber.css").stat().st_size, "bytes;", len(icons), "icons")
