# 改完 base.css、app.js 或 art/ 里的图，运行 python3 source/build.py，重新生成 index.html
import base64, json, pathlib
here = pathlib.Path(__file__).parent
art = {p.stem: "data:image/webp;base64," + base64.b64encode(p.read_bytes()).decode() for p in sorted((here.parent / "art").glob("*.webp"))}
page = (here / "page.html").read_text()
for mark, text in (("/*CSS*/", (here / "base.css").read_text()), ("/*ART*/", "const A=" + json.dumps(art) + ";"), ("/*APP*/", (here / "app.js").read_text())):
    page = page.replace(mark, text, 1)
(here.parent / "index.html").write_text(page)
