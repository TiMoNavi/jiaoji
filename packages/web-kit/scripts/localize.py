"""把装好的 AffectUI 组件里会显示出来的英文换成中文。重新安装组件后跑一次：python3 scripts/localize.py"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "src" / "components"

CHANGES = {
    "app-shell.tsx": [
        ("<span>Search…</span>", "<span>搜索…</span>"),
        ('<span className="ui-as-side__label">Pinned</span>', '<span className="ui-as-side__label">置顶</span>'),
        ('<span className="ui-as-side__label">Chats</span>', '<span className="ui-as-side__label">对话</span>'),
    ],
    "aui/thinking-state-clean.tsx": [
        ("`Worked for ${format(seconds)}`", "`想了 ${format(seconds)}`"),
        ('<span className="ui-thinkc__shimmer" data-text="Thinking">\n                Thinking\n', '<span className="ui-thinkc__shimmer" data-text="正在想">\n                正在想\n'),
    ],
    "aui/tool-call-card-clean.tsx": [
        ('"Arguments"', '"内容"'),
        ('"Result"', '"结果"'),
        (">Result<", ">结果<"),
    ],
}

for name, pairs in CHANGES.items():
    path = ROOT / name
    text = path.read_text()
    for old, new in pairs:
        count = text.count(old)
        if count:
            text = text.replace(old, new)
        elif new not in text:
            print(f"没找到：{name}: {old}")
    path.write_text(text)

# 输入框 + 号菜单：只留这个产品用得上的三项
composer = ROOT / "aui/chat-composer-clean.tsx"
text = composer.read_text()
menu = """const addSections: { title: string; rows: { id: string; label: string; description?: string; Icon: ComponentType }[] }[] = [
  {
    title: "添加",
    rows: [
      { id: "resume", label: "传一份简历", description: "PDF 或 Word", Icon: () => <PaperclipIcon /> },
      { id: "link", label: "贴作品链接", description: "只读你给的链接", Icon: () => <FolderLineIcon /> },
      { id: "photo", label: "传一张照片", Icon: () => <DrawIcon /> },
    ],
  },
];
"""
text, n = re.subn(r"const addSections: .*?\n\];\n", lambda _: menu, text, count=1, flags=re.S)
if not n:
    print("没找到输入框菜单")
composer.write_text(text)
print("完成")
