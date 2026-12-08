"""Finish a server-rendered teacher-guide IDML (format idml, gabarit-guide-modele).

What the server does not do yet, done here:
  1. page 2 of the template (the server keeps only the model page; the body frame's thread to
     page 2 is left dangling);
  2. banner text gets the banner's paragraph style (the server writes NormalParagraphStyle in the
     cells) and « | » becomes a right tab;
  3. variant styling: gestures [N] in italic, spoken lines [FR]/[WO] in bold, « RÉPONSE : … » and
     « Travail juste : … » in roman. The server writes no variant, so a spoken line is recognised as
     a line that is NOT in the other language's file (the [N] lines print in both);
  4. a floated picture and the lines that go with it become a two-column row: text left, picture
     right (an inline picture at the head of a paragraph otherwise sits in the text).
Usage: python3 postguide.py <rendered.idml> <other-language.idml> <lang fr|wo> <template.idml> <out.idml>
"""
import re, sys, zipfile, copy, io
import xml.etree.ElementTree as ET

SRC, OTHER, LANG, TPL, OUT = sys.argv[1:6]
COLW = 538.5826771651732
FLOAT_ROLES = {'amorce', 'scene', 'bande', 'notion'}
NS = 'http://ns.adobe.com/AdobeInDesign/idml/1.0/packaging'
ET.register_namespace('idPkg', NS)

def story_of(zpath):
    z = zipfile.ZipFile(zpath)
    name = [n for n in z.namelist() if n.startswith('Stories/') and 'ugcorps' in n][0]
    return z, name, z.read(name).decode('utf8')

def ptext(psr):
    return ''.join(c.text or '' for c in psr.iter('Content')).strip()

z, sname, sxml = story_of(SRC)
_, _, oxml = story_of(OTHER)
root = ET.fromstring(sxml.encode('utf8'))
oroot = ET.fromstring(oxml.encode('utf8'))
story = root.find('Story')
other_texts = {ptext(p) for p in oroot.find('Story').findall('ParagraphStyleRange')
               if p.get('AppliedParagraphStyle') == 'ParagraphStyle/puce'}

# ---- 2. banners
for cell in story.iter('Cell'):
    cs = cell.get('AppliedCellStyle', '')
    m = re.match(r'CellStyle/(?:\w+%3a)?(bandeau-[\w-]+)$', cs)
    if not m:
        continue
    for p in cell.iter('ParagraphStyleRange'):
        p.set('AppliedParagraphStyle', 'ParagraphStyle/' + m.group(1))
    for c in cell.iter('Content'):
        if c.text:
            c.text = c.text.replace(' | ', '\t')

# ---- 3. variants
SPOKEN = {'fr': ('txt fr bold', 'txt fr'), 'wo': ('txt LN bold', 'txt LN')}[LANG]
ROMAN_START = re.compile(r'^(RÉPONSE|Travail juste|Réponse)')
TAIL = re.compile(r'\s(RÉPONSES?\s*\xa0?:)')
def restyle(psr):
    t = ptext(psr)
    spoken = t not in other_texts
    if spoken:
        main, tail = SPOKEN
    else:
        main, tail = ('txt fr', 'txt fr') if ROMAN_START.match(t) else ('txt fr italique', 'txt fr')
    csrs = psr.findall('CharacterStyleRange')
    for c in csrs:
        c.set('AppliedCharacterStyle', 'CharacterStyle/' + main)
    if spoken:   # split off the answer
        for i, c in enumerate(csrs):
            ct = c.find('Content')
            if ct is None or not ct.text:
                continue
            m = TAIL.search(ct.text)
            if m:
                head, rest = ct.text[:m.start() + 1], ct.text[m.start() + 1:]
                ct.text = head
                n = copy.deepcopy(c)
                n.set('AppliedCharacterStyle', 'CharacterStyle/' + tail)
                n.find('Content').text = rest
                idx = list(psr).index(c)
                psr.insert(idx + 1, n)
                break
for p in story.findall('ParagraphStyleRange'):
    if p.get('AppliedParagraphStyle') == 'ParagraphStyle/puce':
        restyle(p)

# ---- 4. picture rows
def float_rect(psr):
    for r in psr.iter('Rectangle'):
        if r.get('AppliedObjectStyle', '').split('/')[-1] in FLOAT_ROLES:
            return r
    return None
def is_banner(psr):
    return psr.find('CharacterStyleRange/Table') is not None
def width(rect):
    xs = [float(a.split()[0]) for a in (pp.get('Anchor') for pp in rect.iter('PathPointType'))]
    return max(xs) - min(xs)

def height(rect):
    ys = [float(a.split()[1]) for a in (pp.get('Anchor') for pp in rect.iter('PathPointType'))]
    return max(ys) - min(ys)
LEAD, CHAR = 13.0, 5.2       # Andika 11/13: mean advance ~5.2 pt
import math
def est_height(psr, w):
    return math.ceil(max(1, len(ptext(psr))) * CHAR / (w - 6)) * LEAD + 1.5

# banners stay with what follows
for p in story.findall('ParagraphStyleRange'):
    if is_banner(p):
        p.set('KeepWithNext', '2')

kids = list(story)
new, i, n = [], 0, 0
while i < len(kids):
    k = kids[i]
    if k.tag != 'ParagraphStyleRange' or float_rect(k) is None:
        new.append(k); i += 1; continue
    rect = float_rect(k)
    w1 = width(rect) + 6
    w0 = COLW - w1
    img_h = height(rect)
    group = [k]; i += 1
    used = est_height(k, w0)
    # only as many lines beside the picture as its height needs; the rest run full width
    while used < img_h and i < len(kids) and kids[i].tag == 'ParagraphStyleRange' and not is_banner(kids[i]) \
            and float_rect(kids[i]) is None and kids[i].get('AppliedParagraphStyle') == 'ParagraphStyle/puce':
        group.append(kids[i]); used += est_height(kids[i], w0); i += 1
    for c in group[0].findall('CharacterStyleRange'):   # take the picture out of the text
        if rect in list(c):
            c.remove(rect)
            if len(c) == 0:
                group[0].remove(c)
    last_br = group[-1].findall('CharacterStyleRange')[-1]     # no empty line at the cell's foot
    if last_br.find('Br') is not None and last_br.find('Content') is None:
        group[-1].remove(last_br)
    n += 1
    tid = 'zpt%d' % n
    tbl = ET.Element('Table', {'Self': tid, 'HeaderRowCount': '0', 'FooterRowCount': '0', 'BodyRowCount': '1',
                               'ColumnCount': '2', 'AppliedTableStyle': 'TableStyle/item',
                               'TableDirection': 'LeftToRightDirection'})
    ET.SubElement(tbl, 'Row', {'Self': tid + 'Row0', 'Name': '0', 'AutoGrow': 'true', 'MinimumHeight': '3'})
    ET.SubElement(tbl, 'Column', {'Self': tid + 'Column0', 'Name': '0', 'SingleColumnWidth': '%.4f' % w0})
    ET.SubElement(tbl, 'Column', {'Self': tid + 'Column1', 'Name': '1', 'SingleColumnWidth': '%.4f' % w1})
    c0 = ET.SubElement(tbl, 'Cell', {'Self': tid + 'i0i0', 'Name': '0:0', 'RowSpan': '1', 'ColumnSpan': '1',
                                     'AppliedCellStyle': 'CellStyle/item', 'AppliedCellStylePriority': '0'})
    for g in group:
        c0.append(g)
    c1 = ET.SubElement(tbl, 'Cell', {'Self': tid + 'i1i0', 'Name': '1:0', 'RowSpan': '1', 'ColumnSpan': '1',
                                     'AppliedCellStyle': 'CellStyle/item', 'AppliedCellStylePriority': '0'})
    ip = ET.SubElement(c1, 'ParagraphStyleRange', {'AppliedParagraphStyle': 'ParagraphStyle/puce',
                                                   'Justification': 'RightAlign', 'LeftIndent': '0'})
    ET.SubElement(ip, 'CharacterStyleRange', {'AppliedCharacterStyle': 'CharacterStyle/$ID/[No character style]'}).append(rect)
    outer = ET.Element('ParagraphStyleRange', {'AppliedParagraphStyle': 'ParagraphStyle/$ID/NormalParagraphStyle'})
    ET.SubElement(outer, 'CharacterStyleRange', {'AppliedCharacterStyle': 'CharacterStyle/$ID/[No character style]'}).append(tbl)
    ET.SubElement(ET.SubElement(outer, 'CharacterStyleRange', {'AppliedCharacterStyle': 'CharacterStyle/$ID/[No character style]'}), 'Br')
    new.append(outer)
for k in list(story):
    story.remove(k)
for k in new:
    story.append(k)

body = ET.tostring(root, encoding='unicode')
body = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + body

# ---- 1. page 2 from the template, its styles
tz = zipfile.ZipFile(TPL)
dm = z.read('designmap.xml').decode('utf8')
if 'Spread_ugs2' not in dm:
    dm = dm.replace('<idPkg:Spread src="Spreads/Spread_ugs1.xml" />',
                    '<idPkg:Spread src="Spreads/Spread_ugs1.xml" />\n\t<idPkg:Spread src="Spreads/Spread_ugs2.xml" />')
    dm = re.sub(r'(<Section [^>]*?)Length="\d+"', r'\1Length="2"', dm)
    dm = re.sub(r'AlternateLayoutLength="\d+"', 'AlternateLayoutLength="2"', dm)

with zipfile.ZipFile(OUT, 'w') as o:
    o.writestr(zipfile.ZipInfo('mimetype'), z.read('mimetype'), zipfile.ZIP_STORED)
    for name in z.namelist():
        if name in ('mimetype', 'designmap.xml', sname, 'Resources/Styles.xml'):
            continue
        o.writestr(name, z.read(name), zipfile.ZIP_DEFLATED)
    o.writestr('designmap.xml', dm, zipfile.ZIP_DEFLATED)
    o.writestr(sname, body, zipfile.ZIP_DEFLATED)
    o.writestr('Resources/Styles.xml', tz.read('Resources/Styles.xml'), zipfile.ZIP_DEFLATED)
    o.writestr('Spreads/Spread_ugs2.xml', tz.read('Spreads/Spread_ugs2.xml'), zipfile.ZIP_DEFLATED)
print(OUT, 'picture rows:', n)
