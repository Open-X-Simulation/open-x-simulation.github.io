# /// script
# requires-python = ">=3.11"
# dependencies = ["markdown==3.7"]
# ///
"""Makes format.html from assets/format/oxs-format-v1.0.{zh,en}.md and templates.md. Run it after changing one of them:
    uv run backend/format/build.py
Write the Chinese and the English file alike: the page switches between them, the other languages show the English one."""
import re
from html import escape
from pathlib import Path

import markdown

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets/format"


def templates():
    out = []
    for part in re.split(r"^## ", (SRC / "templates.md").read_text(), flags=re.M)[1:]:
        title, rest = part.split("\n", 1)
        files = re.findall(r"^### (.+?)\n\n```json\n(.*?)```", rest, re.S | re.M)
        body = "".join(f"<h4><code>{escape(n)}</code></h4>\n<pre><code>{escape(c)}</code></pre>\n" for n, c in files)
        out.append(f"<details>\n<summary>{escape(title)}</summary>\n{body}</details>\n")
    return "".join(out)


def article(lang, contents):
    md = markdown.Markdown(extensions=["tables", "fenced_code", "attr_list", "toc", "sane_lists"], extension_configs={"toc": {"toc_depth": "2-2"}})
    html = md.convert((SRC / f"oxs-format-v1.0.{lang}.md").read_text())
    ids = re.findall(r'<h[2-4] id="([^"]+)"', html)
    links = set(re.findall(r'href="#([^"]+)"', html))
    if len(ids) != len(set(ids)) or links - set(ids):
        raise SystemExit(f"{lang}: headings with the same name, or links that lead nowhere: {links - set(ids)}")
    html = html.replace("<p>{{templates}}</p>", templates())
    html = re.sub(r' style="text-align: left;"', "", html)
    html = re.sub(r"<td>([A-Z]{2}\d{2})</td>", r'<td id="\1"><code>\1</code></td>', html)
    html = re.sub(r"(<table>.*?</table>)", r'<div class="scroll">\1</div>', html, flags=re.S)
    # both languages are in the page, so that ids must differ: zh-card, en-card. format.js makes #card work
    html = re.sub(r'id="([^"]+)"', rf'id="{lang}-\1"', html)
    html = re.sub(r'href="#([^"]+)"', rf'href="#{lang}-\1"', html)
    toc = "".join(f'<li><a href="#{lang}-{t["id"]}">{t["name"]}</a></li>' for t in md.toc_tokens)
    return f"""<div class="doc" lang="{lang}" data-doc="{lang}">
  <nav aria-label="{contents}"><strong>{contents}</strong><ol>{toc}</ol><a href="assets/format/oxs-format-v1.0.{lang}.md" download>Markdown ↓</a></nav>
  <article>
{html}
  </article>
</div>"""


def main():
    page = (Path(__file__).parent / "page.html").read_text()
    page = page.replace("<!-- the text -->", article("en", "Contents") + "\n" + article("zh", "目录"))
    (ROOT / "format.html").write_text(page)


if __name__ == "__main__":
    main()
