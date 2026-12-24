#!/usr/bin/env python3
# -*- coding: utf-8 -*-
from pathlib import Path
import re
from docx import Document
from docx.shared import Pt, Cm, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_COLOR_INDEX
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.section import WD_SECTION
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from lxml import etree

ROOT = Path(__file__).resolve().parents[2]
MD = ROOT / 'docs' / '开题报告' / '开题报告_灰幕回廊余烬试炼.md'
OUT = MD.with_suffix('.docx')

BODY_EA = '宋体'
HEAD_EA = '黑体'
LATIN = 'Times New Roman'
CODE = 'Consolas'
BODY_PT = 11.5
TABLE_PT = 9.5
BLACK = RGBColor(0, 0, 0)
GRAY = RGBColor(0x59, 0x59, 0x59)
BLUE = RGBColor(0x05, 0x63, 0xC1)

text = MD.read_text(encoding='utf-8')
lines = text.splitlines()

def parse_table_rows(block):
    rows = []
    for raw in block:
        s = raw.strip()
        if not s.startswith('|'):
            continue
        s = s.strip('|')
        cells = [c.strip() for c in s.split('|')]
        if cells and all(re.fullmatch(r':?-{3,}:?', c) for c in cells):
            continue
        rows.append(cells)
    return rows

basic_idx = None
for idx, l in enumerate(lines):
    if l.strip() == '## 基本信息':
        basic_idx = idx; break
cover_rows = []
note_text = ''
body_start = 0
if basic_idx is not None:
    j = basic_idx + 1
    while j < len(lines) and not lines[j].strip().startswith('|'):
        j += 1
    block = []
    while j < len(lines) and lines[j].strip().startswith('|'):
        block.append(lines[j]); j += 1
    rows = parse_table_rows(block)
    if rows:
        cover_rows = rows[1:] if len(rows) > 1 else rows
    k = j
    note_lines = []
    while k < len(lines) and not lines[k].strip().startswith('## '):
        if lines[k].lstrip().startswith('>'):
            note_lines.append(lines[k].lstrip()[1:].strip())
        k += 1
    note_text = ' '.join(note_lines)
for idx, l in enumerate(lines):
    if l.strip() == '## 摘要':
        body_start = idx; break

doc = Document()
normal = doc.styles['Normal']
normal.font.name = LATIN
normal.font.size = Pt(BODY_PT)
normal.font.color.rgb = BLACK
normal.paragraph_format.line_spacing = 1.5
normal.paragraph_format.space_after = Pt(3)

def apply_style(style, east, size, bold=None, color=BLACK, before=None, after=None, line=None):
    style.font.name = LATIN
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = color
    if before is not None:
        style.paragraph_format.space_before = Pt(before)
    if after is not None:
        style.paragraph_format.space_after = Pt(after)
    if line is not None:
        style.paragraph_format.line_spacing = line
    try:
        rpr = style.element.get_or_add_rPr()
    except Exception:
        rpr = style.element.find(qn('w:rPr'))
        if rpr is None:
            rpr = OxmlElement('w:rPr'); style.element.append(rpr)
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts'); rpr.insert(0, rfonts)
    rfonts.set(qn('w:ascii'), LATIN)
    rfonts.set(qn('w:hAnsi'), LATIN)
    rfonts.set(qn('w:eastAsia'), east)
    if east == HEAD_EA:
        rfonts.set(qn('w:ascii'), 'Times New Roman')

apply_style(doc.styles['Normal'], BODY_EA, BODY_PT, False, BLACK, 0, 3, 1.5)
for nm, size, before, after in [('Heading 1', 15, 14, 6), ('Heading 2', 13, 10, 4), ('Heading 3', 12, 8, 3)]:
    st = doc.styles[nm]
    apply_style(st, HEAD_EA, size, True, BLACK, before, after, 1.15)
    st.paragraph_format.keep_with_next = True
for nm in ['List Bullet', 'List Bullet 2', 'List Number']:
    try:
        st = doc.styles[nm]
        apply_style(st, BODY_EA, BODY_PT, False, BLACK, 0, 2, 1.35)
    except KeyError:
        pass

sec = doc.sections[0]
sec.page_width = Cm(21.0); sec.page_height = Cm(29.7)
sec.left_margin = Cm(2.5); sec.right_margin = Cm(2.5)
sec.top_margin = Cm(2.54); sec.bottom_margin = Cm(2.54)

def set_run_font(run, *, size=BODY_PT, east=BODY_EA, bold=None, italic=None, color=None, underline=None, code=False):
    if code:
        run.font.name = CODE
        run.font.size = Pt(max(8.5, size - 1.5))
    else:
        run.font.name = LATIN
        run.font.size = Pt(size)
    if bold is not None:
        run.font.bold = bold
    if italic is not None:
        run.font.italic = italic
    if color is not None:
        run.font.color.rgb = color
    if underline is not None:
        run.font.underline = underline
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn('w:rFonts'))
    if rfonts is None:
        rfonts = OxmlElement('w:rFonts'); rpr.insert(0, rfonts)
    rfonts.set(qn('w:ascii'), CODE if code else LATIN)
    rfonts.set(qn('w:hAnsi'), CODE if code else LATIN)
    rfonts.set(qn('w:eastAsia'), east)

BT = chr(96)
TOKEN_RE = re.compile(r'(\*\*[^*\n]+\*\*|' + BT + r'[^' + BT + r'\n]+' + BT + r'|\*[^*\n]+\*|【[^】\n]+】|https?://[A-Za-z0-9_./?=&%#:@+\-~\[\]]+)')

def add_inline(paragraph, raw, *, size=BODY_PT, east=BODY_EA, base_bold=False, color=None):
    s = raw
    s = re.sub(r'\[([^\]]+)\]\([^)]+\)', r'\1', s)
    s = re.sub(r'<((?:https?://)[^>]+)>', r'\1', s)
    pos = 0
    for m in TOKEN_RE.finditer(s):
        if m.start() > pos:
            run = paragraph.add_run(s[pos:m.start()])
            set_run_font(run, size=size, east=east, bold=base_bold, color=color)
        tok = m.group(0)
        if tok.startswith('**') and tok.endswith('**'):
            run = paragraph.add_run(tok[2:-2])
            set_run_font(run, size=size, east=east, bold=True, color=color)
        elif len(tok) >= 2 and tok.startswith(BT) and tok.endswith(BT):
            run = paragraph.add_run(tok[1:-1])
            set_run_font(run, size=size, east=east, bold=base_bold, code=True, color=GRAY)
        elif tok.startswith('*') and tok.endswith('*') and len(tok) >= 2:
            run = paragraph.add_run(tok[1:-1])
            set_run_font(run, size=size, east=east, bold=base_bold, italic=True, color=color)
        elif tok.startswith('【') and tok.endswith('】'):
            run = paragraph.add_run(tok)
            set_run_font(run, size=size, east=east, bold=True, color=color)
            run.font.highlight_color = WD_COLOR_INDEX.YELLOW
        elif tok.startswith('http'):
            run = paragraph.add_run(tok)
            set_run_font(run, size=size, east=east, bold=base_bold, color=BLUE, underline=True)
        else:
            run = paragraph.add_run(tok)
            set_run_font(run, size=size, east=east, bold=base_bold, color=color)
        pos = m.end()
    if pos < len(s):
        run = paragraph.add_run(s[pos:])
        set_run_font(run, size=size, east=east, bold=base_bold, color=color)

def style_table(table, ncols):
    table.style = doc.styles['Table Grid']
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    if ncols == 2:
        widths = [Cm(4.2), Cm(11.8)]
    elif ncols == 3:
        widths = [Cm(4.4), Cm(8.8), Cm(2.8)]
    else:
        widths = [Cm(15.5 / max(1, ncols))] * ncols
    for row in table.rows:
        for i, cell in enumerate(row.cells):
            if i < len(widths):
                cell.width = widths[i]

def add_table(block, header=True):
    rows = parse_table_rows(block)
    if not rows:
        return
    ncols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=ncols)
    style_table(table, ncols)
    for ri, row in enumerate(rows):
        for ci in range(ncols):
            val = row[ci] if ci < len(row) else ''
            cell = table.cell(ri, ci)
            cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
            p = cell.paragraphs[0]
            p.paragraph_format.line_spacing = 1.0
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.space_before = Pt(0)
            if ri == 0 and header:
                p.paragraph_format.keep_with_next = True
                tcPr = cell._tc.get_or_add_tcPr()
                shd = OxmlElement('w:shd'); shd.set(qn('w:fill'), 'E8E8E8'); shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); tcPr.append(shd)
                add_inline(p, val, size=TABLE_PT, base_bold=True)
            else:
                add_inline(p, val, size=TABLE_PT)
    if header and len(table.rows) > 0:
        trPr = table.rows[0]._tr.get_or_add_trPr()
        tblHeader = OxmlElement('w:tblHeader'); tblHeader.set(qn('w:val'), 'true'); trPr.append(tblHeader)
    doc.add_paragraph().paragraph_format.space_after = Pt(0)

def add_cover_line(text, size=12, bold=False, color=BLACK, east=BODY_EA, before=0, after=0, italic=False):
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(before)
    p.paragraph_format.space_after = Pt(after)
    p.paragraph_format.line_spacing = 1.15
    run = p.add_run(text)
    set_run_font(run, size=size, east=east, bold=bold, italic=italic, color=color)
    return p

add_cover_line('交互计算机图形学 · Term Project', size=14, color=GRAY, before=74, after=8)
add_cover_line('开题报告', size=30, bold=True, east=HEAD_EA, after=8)
add_cover_line('Term Project Proposal', size=14, color=GRAY, italic=True, after=36)
project_name = ''
for row in cover_rows:
    if len(row) >= 2 and row[0] == '项目名称':
        project_name = row[1]; break
add_cover_line(project_name or '灰幕回廊 · 余烬试炼——基于 WebGL 2.0 / Three.js 的 3D 迷宫探索小游戏', size=20, bold=True, east=HEAD_EA, after=30)

field_rows = [r for r in cover_rows if len(r) >= 2 and r[0] != '项目名称']
if field_rows:
    t = doc.add_table(rows=len(field_rows), cols=2)
    t.style = doc.styles['Table Grid']
    t.alignment = WD_TABLE_ALIGNMENT.CENTER
    t.autofit = True
    for ri, row in enumerate(field_rows):
        label = row[0]
        value = row[1] if len(row) > 1 else ''
        c0, c1 = t.cell(ri, 0), t.cell(ri, 1)
        c0.width = Cm(3.9); c1.width = Cm(12.1)
        for c in (c0, c1):
            c.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        tcPr = c0._tc.get_or_add_tcPr()
        shd = OxmlElement('w:shd'); shd.set(qn('w:fill'), 'F2F2F2'); shd.set(qn('w:val'), 'clear'); shd.set(qn('w:color'), 'auto'); tcPr.append(shd)
        p0 = c0.paragraphs[0]
        p0.paragraph_format.space_after = Pt(0)
        add_inline(p0, label, size=10.5, base_bold=True)
        p1 = c1.paragraphs[0]
        p1.paragraph_format.space_after = Pt(0)
        add_inline(p1, value, size=10.5)

if note_text:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.line_spacing = 1.3
    run = p.add_run(note_text)
    set_run_font(run, size=9.5, color=GRAY, italic=True)

body_sec = doc.add_section(WD_SECTION.NEW_PAGE)
body_sec.page_width = Cm(21.0); body_sec.page_height = Cm(29.7)
body_sec.left_margin = Cm(2.5); body_sec.right_margin = Cm(2.5)
body_sec.top_margin = Cm(2.54); body_sec.bottom_margin = Cm(2.54)
try:
    body_sec.footer.is_linked_to_previous = False
    footer_p = body_sec.footer.paragraphs[0]
    footer_p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    r1 = footer_p.add_run('第 '); set_run_font(r1, size=9, color=GRAY)
    field_run = footer_p.add_run(); set_run_font(field_run, size=9, color=GRAY)
    xmls = [
        '<w:fldChar xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:fldCharType="begin"/>',
        '<w:instrText xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xml:space="preserve"> PAGE </w:instrText>',
        '<w:fldChar xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:fldCharType="separate"/>',
        '<w:t xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">1</w:t>',
        '<w:fldChar xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:fldCharType="end"/>',
    ]
    for xml in xmls:
        field_run._r.append(etree.fromstring(xml))
    r3 = footer_p.add_run(' 页'); set_run_font(r3, size=9, color=GRAY)
    sectPr = body_sec._sectPr
    cols = sectPr.find(qn('w:cols'))
    pgNumType = OxmlElement('w:pgNumType'); pgNumType.set(qn('w:start'), '1')
    if cols is not None:
        cols.addprevious(pgNumType)
    else:
        sectPr.append(pgNumType)
except Exception as e:
    print('WARN footer:', e)

i = body_start
para_buf = []
def flush_para():
    global para_buf
    if not para_buf:
        return
    p = doc.add_paragraph(style='Normal')
    p.paragraph_format.first_line_indent = Cm(0.74)
    add_inline(p, ' '.join(x.strip() for x in para_buf))
    para_buf = []

while i < len(lines):
    line = lines[i]
    stripped = line.strip()
    if not stripped:
        flush_para(); i += 1; continue
    if stripped.startswith('### '):
        flush_para(); doc.add_paragraph(stripped[4:], style='Heading 2'); i += 1; continue
    if stripped.startswith('## '):
        flush_para(); doc.add_paragraph(stripped[3:], style='Heading 1'); i += 1; continue
    if stripped.startswith('# '):
        flush_para(); doc.add_paragraph(stripped[2:], style='Title'); i += 1; continue
    if stripped.startswith('|'):
        flush_para()
        block = []
        while i < len(lines) and lines[i].strip().startswith('|'):
            block.append(lines[i]); i += 1
        add_table(block)
        continue
    m = re.match(r'^(\s*)([-*])\s+(.*)$', line)
    if m:
        flush_para()
        indent = len(m.group(1))
        style = 'List Bullet 2' if indent >= 2 else 'List Bullet'
        p = doc.add_paragraph(style=style)
        add_inline(p, m.group(3))
        i += 1; continue
    m = re.match(r'^(\s*)(\d+)\.\s+(.*)$', line)
    if m:
        flush_para()
        p = doc.add_paragraph(style='List Number')
        add_inline(p, m.group(3))
        i += 1; continue
    if stripped.startswith('>'):
        flush_para()
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Cm(0.5)
        add_inline(p, stripped.lstrip('>').strip(), size=BODY_PT - 0.5, color=GRAY, east=BODY_EA)
        i += 1; continue
    para_buf.append(line)
    i += 1
flush_para()

doc.core_properties.title = '灰幕回廊 · 余烬试炼 开题报告'
doc.core_properties.subject = '交互计算机图形学 Term Project 开题报告'
doc.core_properties.author = '王程昱、尉贺'
doc.save(OUT)

check = Document(OUT)
all_text = '\n'.join(p.text for p in check.paragraphs)
for t in check.tables:
    for row in t.rows:
        for cell in row.cells:
            all_text += '\n' + cell.text
print('SAVED', OUT)
print('PARAGRAPHS', len(check.paragraphs), 'TABLES', len(check.tables))
print('HAS_SUMMARY', '摘要' in all_text, 'HAS_CH10', 'Ch10' in all_text, 'HAS_REFS', '参考资料' in all_text)
print('MARKDOWN_RESIDUE', [x for x in ['**', BT, '](', '<http'] if x in all_text])
print('COVER_FIELDS', len(field_rows))
