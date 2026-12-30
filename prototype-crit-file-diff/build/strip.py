import re, pathlib, sys, shutil

BADGE = re.compile(r' ?<span><svg[^>]*><rect[^>]*></rect><text[^>]*>[^<]*</text></svg> <b>[^<]*</b></span> ?')
NOTE = re.compile(r'<div data-arch-note="true">.*?</div>\n*')
LEGEND = re.compile(r'<!-- arch-legend:start -->.*?<!-- arch-legend:end -->\n*', flags=re.S)
EXTRA_LEGEND = re.compile(r'(?:^>\n)?^> Diff badges in this diagram[^\n]*\n', flags=re.M)
GREEN_PILL = re.compile(r"<span style='background:rgb\(30,126,52\)[^']*'>\+</span> ?")
LINE_LEAD = re.compile(r'^- ± ', flags=re.M)
PILL = re.compile(r"<span style='[^']*'>([^<]*)</span>")

def strip_text(t):
    t = BADGE.sub('', t)
    t = LEGEND.sub('', t)
    t = EXTRA_LEGEND.sub('', t)
    t = GREEN_PILL.sub('', t)
    t = NOTE.sub('', t)
    t = t.replace('<mark>', '').replace('</mark>', '')
    t = LINE_LEAD.sub('- ', t)
    # diagram node pills: ["<pill>X</pill> name"] -> ["name"]
    t = re.sub(r'\["<span style=\'[^\']*\'>[^<]*</span> ([\w-]+)"\]', r'["\1"]', t)
    # edge labels: pills become plain text, drop the change-only "+" pill
    def edge(mo):
        inner = mo.group(1)
        inner = re.sub(r' {2,}', ' ', inner).strip()
        return '|"' + inner + '"|'
    t = re.sub(r'\|"(.*?)"\|', edge, t)
    t = re.sub(r'\n{3,}', '\n\n', t)
    t = re.sub(r'[ \t]+\n', '\n', t).rstrip() + '\n'
    return t

src, dst = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
if dst.exists(): shutil.rmtree(dst)
shutil.copytree(src, dst)
for f in sorted(dst.glob('*.md')):
    f.write_text(strip_text(f.read_text()))
print("stripped into", dst)
