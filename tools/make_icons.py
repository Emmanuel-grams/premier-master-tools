"""Draw the Premier Master Tools icon (the Tessel M: an orange M cut into facets on a dark tile)
as SVG and PNG files, with no outside libraries.

Run from the project folder:  python tools/make_icons.py

Writes
  extension/img/icon-light.png, icon-dark.png (23 px) and @2x (46 px)  - Window > Extensions
  extension/img/logo-256.png                                            - About page, installers
  branding/icon.svg and branding/icon-{16..1024}.png                   - GitHub, README, social
  branding/icon.ico (16 to 256 px)                                      - the Windows installer
"""
import os, struct, zlib, math

ACCENT = (0xff, 0x7a, 0x3d)
INK = (0x17, 0x12, 0x0f)
EDGE = (0xff, 0xff, 0xff)

# Geometry in a 512 x 512 box (same numbers as icon.svg and PMT.logo in js/ui/icons.js)
TILE_R = 116
M_PATH = [(112, 388), (112, 124), (178, 124), (256, 246), (334, 124), (400, 124), (400, 388),
          (340, 388), (340, 232), (256, 356), (172, 232), (172, 388)]
FACETS = [((112, 388), (178, 124)), ((400, 388), (334, 124)), ((172, 232), (256, 246)), ((256, 246), (340, 232))]
FACET_W = 7

SVG = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <title>Premier Master Tools</title>
  <rect width="512" height="512" rx="{TILE_R}" fill="#17120f"/>
  <rect x="5" y="5" width="502" height="502" rx="{TILE_R - 5}" fill="none" stroke="#ffffff" stroke-opacity=".1" stroke-width="10"/>
  <path d="M112 388V124H178L256 246L334 124H400V388H340V232L256 356L172 232V388Z" fill="#ff7a3d"/>
  <path d="M112 388L178 124M400 388L334 124M172 232L256 246L340 232" fill="none" stroke="#17120f" stroke-width="{FACET_W}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
'''


def rrect(x0, y0, x1, y1, r, seg=24):
    pts = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def capsule(p, q, w, seg=10):
    """A line from p to q with round ends, as a polygon."""
    dx, dy = q[0] - p[0], q[1] - p[1]
    ang = math.atan2(dy, dx)
    r = w / 2
    pts = []
    for c, a0 in ((q, ang - math.pi / 2), (p, ang + math.pi / 2)):
        for i in range(seg + 1):
            a = a0 + math.pi * i / seg
            pts.append((c[0] + r * math.cos(a), c[1] + r * math.sin(a)))
    return pts


def coverage(polys, size, ss, rule='nonzero'):
    """Anti-aliased coverage (0..1 per pixel) of polygons given in 512 units."""
    k = size / 512.0
    cov = [0.0] * (size * size)
    edges = []
    for poly in polys:
        n = len(poly)
        for i in range(n):
            (ax, ay), (bx, by) = poly[i], poly[(i + 1) % n]
            if ay == by:
                continue
            d = 1 if by > ay else -1
            if ay > by:
                ax, ay, bx, by = bx, by, ax, ay
            edges.append((ay * k, by * k, ax * k, (bx - ax) / (by - ay), d))
    w = 1.0 / ss
    for sy in range(size * ss):
        y = (sy + 0.5) / ss
        xs = []
        for y0, y1, x0, slope, d in edges:
            if y0 <= y < y1:
                xs.append((x0 + (y - y0) * slope, d))
        if not xs:
            continue
        xs.sort()
        spans, wind = [], 0
        for i, (x, d) in enumerate(xs):
            prev = wind
            wind += d if rule == 'nonzero' else (1 if wind == 0 else -1)
            inside_before, inside_after = prev != 0, wind != 0
            if not inside_before and inside_after:
                start = x
            elif inside_before and not inside_after:
                spans.append((start, x))
        row = (sy // ss) * size
        for a, b in spans:
            a, b = max(0.0, a), min(float(size), b)
            if b <= a:
                continue
            ia, ib = int(a), int(b)
            if ia == ib:
                cov[row + ia] += (b - a) * w
                continue
            cov[row + ia] += (ia + 1 - a) * w
            for x in range(ia + 1, min(ib, size)):
                cov[row + x] += w
            if ib < size:
                cov[row + ib] += (b - ib) * w
    return [min(1.0, c) for c in cov]


def render(size):
    ss = 16 if size <= 64 else (8 if size <= 256 else 4)
    layers = [
        (INK, 1.0, coverage([rrect(0, 0, 512, 512, TILE_R)], size, ss)),
        (EDGE, 0.12, None),  # the faint edge only helps from 64 px up
        (ACCENT, 1.0, coverage([M_PATH], size, ss)),
        (INK, 1.0, coverage([capsule(p, q, FACET_W) for p, q in FACETS], size, ss)),
    ]
    if size >= 64:
        outer = coverage([rrect(0, 0, 512, 512, TILE_R)], size, ss)
        inner = coverage([rrect(10, 10, 502, 502, TILE_R - 10)], size, ss)
        layers[1] = (EDGE, 0.1, [max(0.0, o - i) for o, i in zip(outer, inner)])
    n = size * size
    r = [0.0] * n; g = [0.0] * n; b = [0.0] * n; al = [0.0] * n
    for col, op, cov in layers:
        if cov is None:
            continue
        for i in range(n):
            a = cov[i] * op
            if a <= 0:
                continue
            r[i] = col[0] * a + r[i] * (1 - a)
            g[i] = col[1] * a + g[i] * (1 - a)
            b[i] = col[2] * a + b[i] * (1 - a)
            al[i] = a + al[i] * (1 - a)
    rows = []
    for y in range(size):
        row = bytearray([0])
        for x in range(size):
            i = y * size + x
            a = al[i]
            if a <= 0:
                row += b'\0\0\0\0'
            else:
                row += bytes([min(255, round(r[i] / a)), min(255, round(g[i] / a)), min(255, round(b[i] / a)), min(255, round(a * 255))])
        rows.append(bytes(row))
    return b''.join(rows)


def png_bytes(size):
    raw = render(size)
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')


def png(path, size):
    with open(path, 'wb') as f:
        f.write(png_bytes(size))


def ico(path, sizes=(16, 20, 24, 32, 40, 48, 64, 256)):
    """A Windows icon with one PNG per size (Windows Vista and later read PNG entries at every size)."""
    images = [png_bytes(s) for s in sizes]
    head = struct.pack('<HHH', 0, 1, len(sizes))
    offset = 6 + 16 * len(sizes)
    entries = b''
    for s, data in zip(sizes, images):
        entries += struct.pack('<BBBBHHII', s % 256, s % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    with open(path, 'wb') as f:
        f.write(head + entries + b''.join(images))


if __name__ == '__main__':
    here = os.path.dirname(os.path.abspath(__file__))
    img = os.path.join(here, '..', 'extension', 'img')
    brand = os.path.join(here, '..', 'branding')
    os.makedirs(img, exist_ok=True)
    os.makedirs(brand, exist_ok=True)
    for name in ('icon-light', 'icon-dark'):
        png(os.path.join(img, name + '.png'), 23)
        png(os.path.join(img, name + '@2x.png'), 46)
    png(os.path.join(img, 'logo-256.png'), 256)
    with open(os.path.join(brand, 'icon.svg'), 'w', encoding='utf-8', newline='\n') as f:
        f.write(SVG)
    for s in (16, 32, 48, 64, 128, 256, 512, 1024):
        png(os.path.join(brand, f'icon-{s}.png'), s)
    ico(os.path.join(brand, 'icon.ico'))
    print('icons written to', os.path.abspath(img), 'and', os.path.abspath(brand))
