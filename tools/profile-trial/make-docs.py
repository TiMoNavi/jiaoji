"""把 personas.json 里的文件生成出来：pdf（用 chromium 打印）、docx（手写最小的 OOXML）、md、txt、html。
输出到 .local/docs/<persona>/。全是虚构内容。用法：python3 make-docs.py personas.json .local/docs"""
import html, json, os, re, subprocess, sys, tempfile, zipfile

def to_html(md: str) -> str:
    out, in_list = [], False
    for line in md.splitlines():
        s = line.rstrip()
        if s.startswith("- "):
            if not in_list: out.append("<ul>"); in_list = True
            out.append(f"<li>{inline(s[2:])}</li>"); continue
        if in_list: out.append("</ul>"); in_list = False
        if s.startswith("### "): out.append(f"<h3>{inline(s[4:])}</h3>")
        elif s.startswith("## "): out.append(f"<h2>{inline(s[3:])}</h2>")
        elif s.startswith("# "): out.append(f"<h1>{inline(s[2:])}</h1>")
        elif s: out.append(f"<p>{inline(s)}</p>")
    if in_list: out.append("</ul>")
    return "\n".join(out)

def inline(t: str) -> str:
    return re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", html.escape(t))

PAGE = """<!doctype html><meta charset="utf-8"><style>
body{font-family:'Noto Sans CJK SC','Noto Serif CJK SC',sans-serif;font-size:13px;line-height:1.6;margin:36px 44px;color:#222}
h1{font-size:24px;margin:0 0 6px}h2{font-size:16px;border-bottom:1px solid #ccc;padding-bottom:3px;margin-top:20px}h3{font-size:14px}
ul{padding-left:20px}</style><body>%s</body>"""

def make_pdf(md: str, path: str):
    with tempfile.NamedTemporaryFile("w", suffix=".html", delete=False, encoding="utf8") as f:
        f.write(PAGE % to_html(md)); tmp = f.name
    subprocess.run(["chromium", "--headless=new", "--no-sandbox", "--disable-gpu", "--no-pdf-header-footer",
                    f"--print-to-pdf={path}", f"file://{tmp}"], check=True, capture_output=True, timeout=60)
    os.unlink(tmp)

def make_docx(md: str, path: str):
    def para(text, style=None):
        t = html.escape(text)
        ppr = f'<w:pPr><w:pStyle w:val="{style}"/></w:pPr>' if style else ""
        return f'<w:p>{ppr}<w:r><w:t xml:space="preserve">{t}</w:t></w:r></w:p>'
    body = []
    for line in md.splitlines():
        s = line.rstrip()
        if s.startswith("### "): body.append(para(s[4:], "Heading3"))
        elif s.startswith("## "): body.append(para(s[3:], "Heading2"))
        elif s.startswith("# "): body.append(para(s[2:], "Heading1"))
        elif s.startswith("- "): body.append(para("• " + s[2:]))
        elif s: body.append(para(s))
    doc = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'
           + "".join(body) + "</w:body></w:document>")
    ct = ('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
          '<Default Extension="xml" ContentType="application/xml"/>'
          '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>')
    rels = ('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", ct); z.writestr("_rels/.rels", rels); z.writestr("word/document.xml", doc)

personas = json.load(open(sys.argv[1], encoding="utf8"))
root = sys.argv[2]
for p in personas:
    d = os.path.join(root, p["id"]); os.makedirs(d, exist_ok=True)
    for f in p["files"]:
        path = os.path.join(d, f["name"])
        if f["kind"] == "pdf": make_pdf(f["body"], path)
        elif f["kind"] == "docx": make_docx(f["body"], path)
        elif f["kind"] == "html": open(path, "w", encoding="utf8").write(PAGE % to_html(f["body"]))
        else: open(path, "w", encoding="utf8").write(f["body"])
        print(p["id"], f["name"], os.path.getsize(path))
