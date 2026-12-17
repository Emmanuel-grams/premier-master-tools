"""Writes nine app icon concepts for Premier Master Tools (SVG, 512 x 512) and a contact sheet."""
import os

OUT = os.path.join(os.path.dirname(__file__), '..', 'branding', 'icon-options')
OR, INK, DARK, MID, LIGHT = '#ff7a3d', '#17120f', '#1a1a1d', '#3e3e43', '#e6e6ea'
TILE = lambda fill: (f'<rect width="512" height="512" rx="116" fill="{fill}"/>' if fill != DARK else
                     f'<rect width="512" height="512" rx="116" fill="{fill}"/><rect x="6" y="6" width="500" height="500" rx="110" fill="none" stroke="#ffffff" stroke-opacity=".1" stroke-width="12"/>')
TRI = 'M188 136 L388 256 L188 376 Z'

def svg(body, defs=''):
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">'
            + (f'<defs>{defs}</defs>' if defs else '') + body + '</svg>\n')

OPTIONS = []

# 1  Sliced play: the panel's current mark, refined - the two halves slide along the cut
OPTIONS.append(('Sliced play', 'The current mark, refined: the cut slides the two halves apart.', svg(
    TILE(OR) +
    f'<g clip-path="url(#up)"><path d="{TRI}" transform="translate(-9 7)" fill="{INK}" stroke="{INK}" stroke-width="26" stroke-linejoin="round"/></g>'
    f'<g clip-path="url(#dn)"><path d="{TRI}" transform="translate(9 -7)" fill="{INK}" stroke="{INK}" stroke-width="26" stroke-linejoin="round"/></g>',
    '<clipPath id="up"><path d="M0 0H512V44L0 435Z"/></clipPath><clipPath id="dn"><path d="M0 467L512 76V512H0Z"/></clipPath>')))

# 2  Monogram PM
OPTIONS.append(('Monogram', 'P and M in heavy strokes: reads as a brand, less as a tool.', svg(
    TILE(DARK) +
    f'<path d="M136 382V132H202a66 66 0 0 1 0 132H136" fill="none" stroke="{LIGHT}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>'
    f'<path d="M276 382V132L338 246L400 132V382" fill="none" stroke="{OR}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>')))

# 3  Razor on the timeline
OPTIONS.append(('Razor timeline', 'Three tracks cut at the playhead: says "editing" at any size.', svg(
    TILE(DARK) +
    f'<rect x="84" y="176" width="150" height="50" rx="14" fill="#55555c"/><rect x="278" y="176" width="150" height="50" rx="14" fill="{OR}"/>'
    f'<rect x="84" y="246" width="150" height="50" rx="14" fill="{OR}"/><rect x="278" y="246" width="110" height="50" rx="14" fill="#55555c"/>'
    f'<rect x="124" y="316" width="110" height="50" rx="14" fill="{MID}"/><rect x="278" y="316" width="150" height="50" rx="14" fill="{MID}"/>'
    f'<rect x="249" y="146" width="14" height="250" rx="7" fill="{OR}"/><path d="M226 100H286V136L256 164L226 136Z" fill="{OR}" stroke="{OR}" stroke-width="10" stroke-linejoin="round"/>')))

# 4  Jump-cut play: the triangle with slices taken out
OPTIONS.append(('Jump cut', 'A play button with the silences cut out of it.', svg(
    TILE(DARK) +
    f'<g clip-path="url(#sl)"><path d="M150 120 L402 256 L150 392 Z" fill="{OR}" stroke="{OR}" stroke-width="28" stroke-linejoin="round"/></g>',
    '<clipPath id="sl"><rect x="100" y="0" width="112" height="512"/><rect x="236" y="0" width="70" height="512"/><rect x="330" y="0" width="120" height="512"/></clipPath>')))

# 5  Clapper
OPTIONS.append(('Clapper', 'The film-set clapperboard with a play button: video at a glance.', svg(
    TILE(OR) +
    f'<g transform="rotate(-13 110 204)"><rect x="110" y="144" width="292" height="56" rx="16" fill="{INK}"/>'
    f'<g clip-path="url(#bar)"><path d="M150 144h40l-30 56h-40zM230 144h40l-30 56h-40zM310 144h40l-30 56h-40zM390 144h40l-30 56h-40z" fill="{OR}"/></g></g>'
    f'<rect x="110" y="216" width="292" height="184" rx="26" fill="{INK}"/>'
    f'<path d="M228 262L310 308L228 354Z" fill="{OR}" stroke="{OR}" stroke-width="16" stroke-linejoin="round"/>',
    '<clipPath id="bar"><rect x="128" y="144" width="274" height="56"/></clipPath>')))

# 6  Playhead between two clips
OPTIONS.append(('Playhead', 'Premiere\'s playhead standing in a cut between two clips.', svg(
    TILE(OR) +
    f'<rect x="78" y="232" width="152" height="128" rx="24" fill="{INK}"/><rect x="282" y="232" width="152" height="128" rx="24" fill="{INK}"/>'
    f'<rect x="248" y="150" width="16" height="262" rx="8" fill="{INK}"/><path d="M222 100H290V144L256 178L222 144Z" fill="{INK}" stroke="{INK}" stroke-width="12" stroke-linejoin="round"/>')))

# 7  Waveform with the silence removed
OPTIONS.append(('Silence cut', 'A voice waveform with the dead air taken out.', svg(
    TILE(DARK) +
    ''.join(f'<rect x="{x-12}" y="{256-hh/2}" width="24" height="{hh}" rx="12" fill="{OR}"/>' for x, hh in [(104, 92), (142, 180), (180, 262), (218, 150), (332, 204), (370, 290), (408, 128)]) +
    f'<circle cx="256" cy="256" r="9" fill="#55555c"/><circle cx="294" cy="256" r="9" fill="#55555c"/>'
    f'<path d="M238 168V344M312 168V344" stroke="{LIGHT}" stroke-width="8" stroke-linecap="round" stroke-dasharray="1 22"/>')))

# 8  Faceted M (EG Tessel)
OPTIONS.append(('Tessel M', 'A geometric M cut into facets, like the EG Tessel letters.', svg(
    TILE(OR) +
    f'<path d="M112 388V124H178L256 246L334 124H400V388H340V232L256 356L172 232V388Z" fill="{INK}"/>'
    f'<path d="M112 388L178 124M400 388L334 124M172 232L256 246L340 232" stroke="{OR}" stroke-width="7" stroke-linecap="round" opacity=".9"/>')))

# 9  Stacked tracks
OPTIONS.append(('Track stack', 'Stacked tracks with the active one in front: many tools, one place.', svg(
    TILE(DARK) +
    f'<rect x="164" y="98" width="252" height="176" rx="30" fill="{MID}"/>'
    f'<rect x="130" y="150" width="252" height="176" rx="30" fill="#5a5a62"/>'
    f'<rect x="96" y="208" width="252" height="196" rx="30" fill="{OR}"/>'
    f'<path d="M196 262L276 306L196 350Z" fill="{INK}" stroke="{INK}" stroke-width="16" stroke-linejoin="round"/>')))

os.makedirs(OUT, exist_ok=True)
cards = []
for i, (name, note, body) in enumerate(OPTIONS, 1):
    fn = f'option-{i}.svg'
    with open(os.path.join(OUT, fn), 'w', encoding='utf-8', newline='\n') as f:
        f.write(body)
    sizes = ''.join(f'<img src="{fn}" width="{s}" height="{s}" alt="">' for s in (64, 46, 32, 23, 16))
    cards.append(f'''<figure>
  <div class="big"><img src="{fn}" width="168" height="168" alt="Option {i}: {name}"></div>
  <figcaption><b>{i}. {name}</b><span>{note}</span></figcaption>
  <div class="row dark">{sizes}</div><div class="row light">{sizes}</div>
</figure>''')

html = '''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>Premier Master Tools - icon options</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; padding: 32px; background: #151517; color: #e6e6ea; font: 13px/1.4 "Segoe UI", system-ui, sans-serif; }
  h1 { font-size: 20px; font-weight: 600; margin: 0 0 4px; }
  p.sub { color: #a0a0aa; margin: 0 0 24px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 16px; }
  figure { margin: 0; background: #1a1a1d; border: 1px solid #26262a; border-radius: 12px; padding: 16px; display: flex; flex-direction: column; gap: 12px; }
  .big { display: flex; justify-content: center; padding: 16px 0; background: #2b2b30; border-radius: 8px; }
  figcaption { display: flex; flex-direction: column; gap: 2px; }
  figcaption b { font-size: 15px; font-weight: 600; }
  figcaption span { color: #a0a0aa; }
  .row { display: flex; align-items: center; gap: 12px; padding: 8px 10px; border-radius: 8px; }
  .row.dark { background: #232323; }   /* Premiere's panel colour */
  .row.light { background: #f6f6f8; }
</style></head><body>
<h1>Premier Master Tools: icon options</h1>
<p class="sub">Each option at 168 px, then 64, 46, 32, 23 and 16 px on Premiere's dark panel colour and on white. 23 px is the size in Window &gt; Extensions; 512 px works for GitHub.</p>
<div class="grid">
''' + '\n'.join(cards) + '''
</div></body></html>
'''
with open(os.path.join(OUT, 'index.html'), 'w', encoding='utf-8', newline='\n') as f:
    f.write(html)
print('wrote', len(OPTIONS), 'options to', os.path.abspath(OUT))
