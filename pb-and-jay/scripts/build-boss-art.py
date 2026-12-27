"""Draw the Boss Battle pixel art (16-bit console style) and save it as WebP.

usage: python3 scripts/build-boss-art.py [output dir] [names starting with ...]

Needs numpy, scipy and Pillow; none of them ship with the app. Every sprite is a stack
of simple shapes. Each shape gets a rounded surface, is lit by a key light, a cool rim
light and any lanterns, then the stack is shrunk to its real pixel size and cut down to
a small palette. All sizes below are real sprite pixels; the scene is 176 pixels high.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi

OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent.parent / 'src/assets/boss-battle'
SS = 4
BAYER = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]) / 16 - 0.47


def rgb(h): return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], float)
def ramp(*hexes): return np.array([rgb(h) for h in hexes])


R = dict(
    navy=ramp('#0b0d24', '#161a40', '#242c62', '#364488', '#5468b0', '#8aa0d8'),
    red=ramp('#2a0614', '#560d1e', '#8c1a26', '#c03430', '#e8643c', '#ffa868'),
    brass=ramp('#38200e', '#6e4014', '#a86c1c', '#dca02c', '#f8d458', '#fff6b4'),
    bone=ramp('#3a2a34', '#74605c', '#a8947c', '#d4c4a0', '#f0e6c8', '#fffdf0'),
    iron=ramp('#0e1018', '#23283a', '#3e465e', '#646f8a', '#98a6bc', '#dce8f0'),
    black=ramp('#07060e', '#100f1c', '#1c1b2e', '#2c2c46', '#444664', '#68708e'),
    ghost=ramp('#062430', '#0a4a58', '#10808a', '#2cbcb0', '#84f0d0', '#ecfff0'),
    skin=ramp('#4a1e20', '#86402e', '#bc6c44', '#e49c68', '#f8c894', '#ffe8c4'),
    skin2=ramp('#26100e', '#4a241a', '#744028', '#a0623c', '#c88c5c', '#ecbc88'),
    brown=ramp('#1c0e0c', '#3a1e14', '#603620', '#8a5630', '#b88048', '#e0b47c'),
    white=ramp('#38385a', '#6a6c90', '#9ca2bc', '#ccd2de', '#eef2f4', '#ffffff'),
    green=ramp('#08201a', '#103e26', '#20642e', '#429038', '#80bc4c', '#c8e884'),
    purple=ramp('#160a2c', '#301658', '#52288a', '#7e48b8', '#b07ce0', '#e4c0ff'),
    blue=ramp('#0a1440', '#14286e', '#2246a4', '#3c74d4', '#78acf0', '#c4e4ff'),
    orange=ramp('#381008', '#6e240c', '#ac4412', '#e0721e', '#f8a844', '#ffe08c'),
    pink=ramp('#340a28', '#661848', '#a02c68', '#d45088', '#f488ac', '#ffc8d4'),
    teal=ramp('#04242a', '#0a444a', '#146e6c', '#2a9c90', '#64ccb4', '#b8f4d8'),
    blond=ramp('#4a2810', '#865018', '#c08426', '#e8b840', '#fce078', '#fffac0'),
    grey=ramp('#1c1c2a', '#383a4c', '#5c6074', '#868ca0', '#b8bec8', '#e8ecec'),
)


def smooth(pts, n=8):
    """Closed Catmull-Rom curve through the points."""
    p = np.array(pts, float)
    a, b, c, d = np.roll(p, 1, 0), p, np.roll(p, -1, 0), np.roll(p, -2, 0)
    out = [0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3) for t in np.arange(n) / n]
    return np.stack(out, 1).reshape(-1, 2)


class Sprite:
    def __init__(self, w, h, turn=None):
        self.w, self.h, self.turn = w, h, turn  # turn = (degrees, cx, cy, dx, dy) applied to every shape
        s = (h * SS, w * SS)
        self.rgb, self.a, self.n = np.zeros((*s, 3)), np.zeros(s, bool), np.zeros((*s, 3))
        self.yy, self.xx = (np.mgrid[0:s[0], 0:s[1]] + 0.5) / SS
        self.flat = np.zeros(s, bool)  # glowing pixels ignore lighting

    def _t(self, pts):
        p = np.array(pts, float)
        if self.turn:
            deg, cx, cy, dx, dy = self.turn
            a = np.radians(deg)
            q = p - (cx, cy)
            p = np.stack([q[:, 0] * np.cos(a) - q[:, 1] * np.sin(a) + cx + dx, q[:, 0] * np.sin(a) + q[:, 1] * np.cos(a) + cy + dy], 1)
        return p

    def _mask(self, pts):
        im = Image.new('1', (self.w * SS, self.h * SS))
        ImageDraw.Draw(im).polygon([tuple(q) for q in self._t(pts) * SS], fill=1)
        return np.array(im)

    def shape(self, pts, mat, round_=5, folds=None, line=True, curve=False, lift=0.0):
        m = self._mask(smooth(pts) if curve else pts)
        if not m.any(): return
        d = ndi.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1] / SS
        k = np.clip(d / round_, 0, 1)
        z = round_ * np.sqrt(1 - (1 - k) ** 2)
        if folds:  # cloth: ridges fanning out from a point above
            ax, ay, count, depth = folds
            ang = np.arctan2(self.xx - ax, self.yy - ay)
            z = z + depth * np.sin(ang * count + 0.6 * np.sin(self.yy / 9)) * np.clip((self.yy - ay) / 90, 0.15, 1)
        z = ndi.gaussian_filter(z, SS * 0.45)
        gy, gx = np.gradient(z, 1 / SS)
        n = np.stack([-gx, -gy, np.ones_like(z)], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        t = 0.36 + 0.5 * (n @ np.array([-0.46, -0.66, 0.42])) + lift
        by = np.tile(BAYER, (self.h // 4 + 1, self.w // 4 + 1))[:self.h, :self.w].repeat(SS, 0).repeat(SS, 1)
        idx = np.clip((t * 6 + by * 0.55), 0.6, 5.4).astype(int)
        col = R[mat][idx]
        rim = (n @ np.array([0.86, -0.18, 0.1])) > 0.6
        col = np.where(rim[..., None], col * 0.6 + np.array([92, 120, 196]) * 0.4, col)
        if line: col = np.where((d < 0.95)[..., None], R[mat][0], col)
        self.rgb[m], self.a[m], self.n[m], self.flat[m] = col[m], True, n[m], False

    def ell(self, x, y, rx, ry, mat, **k):
        a = np.linspace(0, 2 * np.pi, 40, endpoint=False)
        self.shape(np.stack([x + rx * np.cos(a), y + ry * np.sin(a)], 1), mat, **{'round_': min(rx, ry), **k})

    def limb(self, p, q, r1, r2, mat, **k):
        p, q = np.array(p, float), np.array(q, float)
        base = np.arctan2(*(q - p)[::-1])
        a1, a2 = np.linspace(np.pi / 2, 3 * np.pi / 2, 12) + base, np.linspace(-np.pi / 2, np.pi / 2, 12) + base
        self.shape(np.concatenate([p + r1 * np.stack([np.cos(a1), np.sin(a1)], 1), q + r2 * np.stack([np.cos(a2), np.sin(a2)], 1)]), mat, **{'round_': max(r1, r2), **k})

    def ink(self, pts, colour, width=1.0, glow=False):
        """A flat line on top of the shading."""
        im = Image.new('1', (self.w * SS, self.h * SS))
        ImageDraw.Draw(im).line([tuple(q) for q in self._t(pts) * SS], fill=1, width=max(1, round(width * SS)))
        m = np.array(im)
        self.rgb[m], self.a[m], self.n[m] = rgb(colour), True, (0, 0, 1)
        self.flat[m] = glow

    def dot(self, x, y, colour, w=1, h=1, glow=False):
        m = self._mask([(x, y), (x + w, y), (x + w, y + h), (x, y + h)])
        self.rgb[m], self.a[m], self.flat[m] = rgb(colour), True, glow

    def flatshape(self, pts, colour, curve=False):
        m = self._mask(smooth(pts) if curve else pts)
        self.rgb[m], self.a[m], self.flat[m] = rgb(colour), True, True

    def lamp(self, x, y, colour, power, reach, z=9):
        (x, y), = self._t([(x, y)])
        v = np.stack([x - self.xx, y - self.yy, np.full_like(self.xx, z)], -1)
        dist = np.linalg.norm(v, axis=-1, keepdims=True)
        lit = np.clip((v / dist * self.n).sum(-1), 0, 1) * np.clip(1 - dist[..., 0] / reach, 0, 1) * power
        self.rgb = np.where((self.flat | ~self.a)[..., None], self.rgb, self.rgb + lit[..., None] * (rgb(colour) * 0.55 + self.rgb * 0.7))

    def shade_all(self, f): self.rgb = np.where(self.flat[..., None], self.rgb, self.rgb * f)

    def image(self, colours=44):
        a = self.a.reshape(self.h, SS, self.w, SS).mean((1, 3))
        c = (np.clip(self.rgb, 0, 255) * self.a[..., None]).reshape(self.h, SS, self.w, SS, 3).sum((1, 3)) / np.maximum(self.a.reshape(self.h, SS, self.w, SS).sum((1, 3)), 1)[..., None]
        solid = a >= 0.5
        small = Image.fromarray(c.round().astype('uint8'))
        if solid.any():  # palette from visible pixels only
            pal = Image.fromarray(c[solid].round().astype('uint8')[None]).quantize(colours, Image.Quantize.MEDIANCUT)
            small = small.quantize(palette=pal, dither=Image.Dither.NONE).convert('RGB')
        out = np.dstack([np.array(small), np.where(solid, 255, 0)]).astype('uint8')
        edge = ndi.binary_dilation(solid) & ~solid  # one-pixel outline
        out[edge] = (6, 5, 14, 255)
        out[~(solid | edge)] = 0
        return Image.fromarray(out)


# ── The Conductor: 144 x 168, facing right ──────────────────────────────────
def lantern(s, x, y, state):
    """Hangs from (x, y)."""
    glass, core, glow = {'dark': ('#15141f', '#2a2938', None), 'trap': ('#e0202c', '#ffd0b0', '#ff3830')}.get(state, ('#ffb030', '#fffce0', '#ffb84a'))
    s.ink([(x - 4, y + 6), (x - 3, y + 1), (x, y - 1), (x + 3, y + 1), (x + 4, y + 6)], '#a86c1c', 1.2)
    s.shape([(x - 7, y + 9), (x - 4, y + 4), (x + 4, y + 4), (x + 7, y + 9)], 'brass', 3)
    s.flatshape([(x - 6, y + 9), (x + 6, y + 9), (x + 6, y + 23), (x - 6, y + 23)], glass)
    s.flatshape([(x, y + 10), (x + 3.5, y + 17), (x, y + 22), (x - 3.5, y + 17)], core, curve=True)
    for dx in (-6.5, 5.5): s.ink([(x + dx + .5, y + 9), (x + dx + .5, y + 24)], '#6e4014', 1.4)
    s.ink([(x, y + 9), (x, y + 13)], '#6e4014', 1)
    s.shape([(x - 8, y + 23), (x + 8, y + 23), (x + 6, y + 28), (x - 6, y + 28)], 'brass', 3)
    return glow


def bone_hand(s, x, y, down=True):
    k = 1 if down else -1
    for i in range(4): s.limb((x - 3 + i * 2.1, y), (x - 3.6 + i * 2.3, y + k * (5 + (i in (1, 2)) * 1.2)), 1.3, 1, 'bone', round_=1.4)
    s.ell(x, y, 4, 3, 'bone')


def conductor(state, phase):
    s = Sprite(144, 168)
    up = state in ('signal', 'trap')
    fan = (76, -14, 34, 1.5)
    # red lining, legs, boots
    s.shape([(54, 92), (100, 92), (116, 152), (106, 158), (76, 146), (46, 158), (36, 150)], 'red', 6, folds=(76, 20, 30, 1.4), lift=-.18)
    s.limb((67, 98), (62, 150), 7.5, 5.5, 'black'); s.limb((85, 98), (91, 150), 7.5, 5.5, 'black')
    s.shape([(54, 150), (68, 148), (70, 163), (52, 163), (50, 158)], 'black', 4, lift=.12); s.shape([(84, 148), (97, 148), (106, 158), (107, 163), (84, 163)], 'black', 4, lift=.12)
    s.ink([(54, 151), (68, 150)], '#a86c1c', 1); s.ink([(85, 150), (97, 150)], '#a86c1c', 1)
    # far arm with the ticket tongs
    s.limb((102, 54), (117, 78), 9, 7, 'navy'); s.limb((117, 78), (124, 98), 7, 6, 'navy')
    s.shape([(117, 93), (131, 91), (133, 101), (119, 104)], 'red', 4); s.ink([(118, 95), (131, 92.5)], '#f8d458', 1.2)
    s.limb((125, 110), (140, 121), 2.4, 1.2, 'iron', round_=2); s.limb((125, 112), (139, 129), 2.4, 1.2, 'iron', round_=2)
    s.limb((125, 111), (114, 121), 1.8, 2.4, 'iron', round_=2); s.ell(126, 111, 3, 3, 'brass')
    bone_hand(s, 126, 105)
    # coat panels, hanging open and torn
    s.shape([(50, 60), (76, 58), (74, 100), (68, 128), (62, 160), (56, 150), (50, 163), (44, 152), (36, 161), (33, 148), (24, 154), (38, 104)], 'navy', 8, folds=fan)
    s.shape([(78, 58), (102, 60), (113, 102), (129, 151), (119, 150), (116, 161), (107, 150), (100, 162), (94, 130), (80, 100)], 'navy', 8, folds=fan)
    s.ink([(74, 100), (68, 128), (62.5, 156)], '#dca02c', 1.3); s.ink([(80, 100), (93.5, 130), (100, 158)], '#dca02c', 1.3)
    # chest
    s.shape([(51, 50), (76, 45), (102, 50), (100, 78), (96, 102), (77, 105), (57, 102), (53, 78)], 'navy', 10, folds=(76, -40, 40, .6))
    s.shape([(68, 48), (85, 48), (83, 102), (71, 102)], 'navy', 3, lift=.1)
    for y in (60, 69, 78, 87):
        s.ink([(64, y + 1), (89, y + 1)], '#a86c1c', 1); s.ell(65, y + 1, 2.3, 2.3, 'brass', line=False, lift=.14); s.ell(88, y + 1, 2.3, 2.3, 'brass', line=False, lift=.14)
    s.shape([(55, 95), (98, 95), (99, 102), (54, 102)], 'brown', 3); s.shape([(71, 93), (83, 93), (83, 104), (71, 104)], 'brass', 3, lift=.1); s.dot(75, 97, '#38200e', 4, 3)
    s.ink([(83, 100), (90, 109), (98, 100)], '#f8d458', 1.1)
    # shoulder cape and collar
    s.shape([(42, 62), (49, 48), (64, 43), (76, 42), (90, 43), (104, 48), (111, 62), (107, 71), (98, 64), (88, 69), (76, 63), (64, 69), (55, 64), (46, 71)], 'navy', 7, folds=(76, 6, 22, 1.1), curve=True, lift=.06)
    s.ink([(47, 69), (55, 63), (64, 67.5), (76, 61.5), (88, 67.5), (98, 63), (106, 69)], '#dca02c', 1.2)
    s.shape([(60, 46), (62, 31), (74, 42), (78, 42), (91, 31), (93, 46), (77, 54)], 'red', 4, lift=-.04); s.ink([(62.5, 33), (62, 45), (77, 52.5), (91.5, 45), (90.5, 33)], '#dca02c', 1.1)
    for x in (48, 105):
        s.ell(x, 49, 8, 4.2, 'brass', lift=.05)
        for i in range(5): s.ink([(x - 6 + i * 3, 52), (x - 6.5 + i * 3.2, 57)], '#dca02c' if i % 2 else '#a86c1c', 1.2)
    # head
    if phase == 0:
        s.shape([(66, 36), (89, 36), (87, 45), (82, 49), (74, 49), (69, 45)], 'bone', 5, lift=-.04)
        s.ell(77.5, 27, 13, 12.5, 'bone', lift=.06)
        s.ell(73, 29.5, 3.7, 4.2, 'black', lift=-.3); s.ell(84, 29.5, 3.5, 4.2, 'black', lift=-.3)
        for x in (73, 84): s.dot(x - 1, 29, '#ff4030', 2.2, 2.2, glow=True); s.dot(x, 29, '#ffe8a0', 1, 1, glow=True)
        s.flatshape([(79, 33.5), (81.2, 38), (77.4, 38)], '#2a1822')
        s.ink([(70.5, 41.5), (86, 41.5)], '#2a1822', 1.1)
        for x in (72, 75, 78, 81, 84): s.ink([(x, 39.5), (x, 44.5)], '#74605c', .8)
        s.ink([(68, 35), (71, 39)], '#74605c', 1); s.ink([(66, 21), (69, 25), (68, 28)], '#74605c', .9)
        s.shape([(58, 14), (64, 5), (78, 1.5), (92, 4), (99, 13), (94, 20), (62, 20)], 'navy', 6, curve=True)
        s.shape([(62, 15), (94, 15), (94, 21), (62, 21)], 'red', 4); s.ink([(62, 15.5), (94, 15.5)], '#f8d458', 1.1)
        s.shape([(61, 20), (94, 20), (101, 25), (90, 24.5), (77, 23.5), (64, 25.5)], 'black', 3, lift=.14)
        s.shape([(80, 6), (84, 10), (82, 16), (78, 16), (76, 10)], 'brass', 2.5, lift=.16)
    else:  # the cap is gone; ghost fire pours out of the collar
        s.shape([(64, 46), (60, 32), (65, 22), (62, 10), (71, 16), (74, 1), (82, 13), (91, 3), (90, 17), (97, 22), (93, 34), (90, 46), (77, 52)], 'ghost', 8, curve=True, line=False, lift=.1)
        s.shape([(69, 45), (67, 33), (73, 23), (77, 14), (83, 23), (88, 32), (85, 45), (77, 49)], 'ghost', 9, curve=True, line=False, lift=.2)
        s.flatshape([(68, 28), (76, 33), (69, 35)], '#062430'); s.flatshape([(87, 28), (80, 33), (86, 35)], '#062430')
        s.dot(71, 31, '#ff4030', 3, 2, glow=True); s.dot(82, 31, '#ff4030', 3, 2, glow=True)
        s.flatshape([(70, 40), (74, 38), (77, 41), (81, 38), (85, 40), (80, 45), (74, 45)], '#062430')
        s.shape([(63, 47), (77, 54), (92, 47), (90, 44), (77, 50), (65, 44)], 'red', 3)
        for y0, y1 in ((112, 134), (70, 84)): s.ink([(104 if y0 > 100 else 56, y0), (110 if y0 > 100 else 61, y1)], '#2cbcb0', 1.6, glow=True)
        s.ink([(44, 116), (40, 138)], '#2cbcb0', 1.4, glow=True)
    # near arm and lantern
    if up:
        s.limb((49, 57), (31, 49), 9.5, 7.5, 'navy', lift=.05); s.limb((31, 49), (23, 29), 7.5, 6, 'navy', lift=.05)
        s.shape([(15, 30), (29, 25), (31, 34), (18, 38)], 'red', 4); s.ink([(16, 32), (29, 27)], '#f8d458', 1.2)
        bone_hand(s, 20, 21, down=False)
        lx, ly = 14, 23
    else:
        s.limb((49, 58), (34, 82), 9.5, 7.5, 'navy', lift=.05); s.limb((34, 82), (27, 101), 7.5, 6, 'navy', lift=.05)
        s.shape([(19, 96), (33, 98), (31, 107), (18, 105)], 'red', 4); s.ink([(20, 98), (33, 100)], '#f8d458', 1.2)
        lx, ly = 23, 116
    glow = lantern(s, lx, ly, 'dark' if state == 'dark' else state)
    if not up: bone_hand(s, 25, 109)
    if glow: s.lamp(lx + 2, ly + 16, glow, 1.25 if up else .85, 92 if up else 62, z=16)
    if phase: s.lamp(77, 34, '#40e8d0', .8, 48, z=14)
    if state == 'dark': s.shade_all(.8)
    return s.image(56)


def conductor_down():
    s = Sprite(144, 168)
    s.shape([(18, 160), (30, 145), (52, 148), (70, 138), (92, 146), (112, 142), (128, 158), (120, 164), (24, 165)], 'navy', 9, folds=(74, 90, 26, 2.2), curve=True)
    s.shape([(56, 160), (66, 150), (80, 153), (90, 161)], 'red', 4); s.ink([(30, 160), (54, 152), (66, 158)], '#dca02c', 1.2)
    for x, y in ((74, 146), (82, 148), (90, 150)): s.ell(x, y, 2, 2, 'brass', line=False)
    s.shape([(98, 146), (103, 134), (118, 131), (131, 137), (130, 147)], 'navy', 5, curve=True); s.shape([(98, 144), (130, 143), (130, 149), (98, 150)], 'red', 3)
    s.shape([(96, 149), (130, 148), (137, 154), (118, 152), (100, 154)], 'black', 2, lift=.14); s.shape([(114, 133), (118, 137), (116, 143), (112, 143), (110, 137)], 'brass', 2)
    s.turn = (72, 16, 148, 2, 2); lantern(s, 16, 136, 'dark')
    return s.image(40)


# ── Parts for player-made bosses ────────────────────────────────────────────
# Every part is drawn on the Conductor's 144 x 168 frame around the same neck and hands,
# so any body, head and guard fit together when their images are stacked.
CLOTH = dict(navy=('navy', 'red'), red=('red', 'black'), green=('green', 'brown'), purple=('purple', 'black'), black=('black', 'red'), white=('white', 'purple'))


def claw_hand(s, x, y, down=True, mat='bone'):
    k = 1 if down else -1
    for i in range(4): s.shape([(x - 5 + i * 2.8, y), (x - 2.4 + i * 2.8, y), (x - 4.6 + i * 3.2, y + k * 10)], mat, 1.6)
    s.ell(x, y, 5, 4, mat)


def body(kind, colour, up):
    s = Sprite(144, 168)
    main, second = CLOTH[colour]
    fan = (76, -14, 34, 1.5)
    if kind == 'coat':
        s.limb((67, 98), (62, 150), 7.5, 5.5, 'black'); s.limb((85, 98), (91, 150), 7.5, 5.5, 'black')
        for q in ([(54, 148), (69, 148), (70, 163), (50, 163)], [(84, 148), (98, 148), (107, 163), (84, 163)]): s.shape(q, 'black', 4, lift=.12)
        s.limb((102, 54), (117, 78), 9, 7, main); s.limb((117, 78), (125, 99), 7, 6, main); claw_hand(s, 126, 106)
        s.shape([(50, 60), (76, 58), (73, 104), (66, 158), (54, 150), (46, 161), (38, 149), (26, 154), (38, 104)], main, 8, folds=fan)
        s.shape([(78, 58), (102, 60), (113, 102), (127, 152), (116, 150), (110, 161), (102, 150), (92, 158), (80, 104)], main, 8, folds=fan)
        s.shape([(52, 50), (76, 45), (102, 50), (99, 78), (95, 100), (77, 104), (58, 100), (53, 78)], main, 10, folds=(76, -40, 40, .6))
        s.shape([(66, 46), (77, 60), (89, 46), (84, 100), (70, 100)], second, 4); s.shape([(56, 92), (98, 92), (98, 99), (55, 99)], 'brown', 3); s.shape([(71, 90), (83, 90), (83, 101), (71, 101)], 'brass', 3, lift=.1)
        s.shape([(56, 50), (56, 30), (72, 46), (77, 56), (83, 46), (98, 30), (99, 50), (84, 66), (77, 72), (70, 66)], main, 4, lift=.1)
    elif kind == 'armour':
        s.shape([(46, 56), (108, 56), (124, 152), (112, 146), (104, 158), (76, 148), (48, 158), (40, 146), (28, 152)], main, 8, folds=fan, lift=-.12)
        for a, b, f in (((66, 98), (61, 150), -1), ((87, 98), (92, 150), 1)): s.limb(a, b, 9, 7, 'iron'); s.ell((a[0] + b[0]) / 2, 124, 8, 7, 'iron', lift=.1); s.shape([(b[0] - 9, 146), (b[0] + 9, 146), (b[0] + 10 + f * 3, 163), (b[0] - 10 + f * 3, 163)], 'iron', 4)
        s.shape([(121, 92), (127, 92), (131, 160), (127, 167), (122, 160)], 'iron', 3, lift=.16); s.limb((112, 92), (136, 92), 2.4, 2.4, 'brass')
        s.limb((104, 56), (118, 78), 9, 8, 'iron'); s.limb((118, 78), (125, 94), 8, 7, 'iron'); s.ell(125, 100, 6, 6, 'iron'); s.limb((124, 78), (124, 90), 1.8, 1.8, 'brown')
        s.shape([(56, 92), (98, 92), (106, 120), (92, 116), (77, 124), (62, 116), (48, 120)], 'iron', 5, folds=(77, 40, 20, 1))
        s.shape([(52, 50), (77, 45), (102, 50), (101, 74), (94, 96), (77, 100), (60, 96), (53, 74)], 'iron', 12, lift=.04)
        s.ink([(77, 50), (77, 97)], '#98a6bc', 1.4); s.ink([(55, 76), (77, 84), (99, 76)], '#23283a', 1.4)
        s.shape([(66, 56), (77, 52), (88, 56), (86, 70), (77, 78), (68, 70)], main, 4, lift=.08); s.ell(77, 64, 4, 4, 'brass', lift=.1)
        for x, d in ((44, -1), (108, 1)): s.ell(x, 54, 15, 11, 'iron', lift=.06); s.ell(x + d * 2, 50, 11, 7, main, lift=.06); s.shape([(x - 4, 45), (x + d * 6, 27), (x + 5, 46)], 'iron', 3, lift=.1)
        s.shape([(62, 50), (64, 40), (90, 40), (92, 50), (77, 56)], 'iron', 4)
    elif kind == 'robe':
        s.shape([(56, 70), (98, 70), (108, 120), (116, 148), (106, 144), (101, 160), (92, 146), (85, 166), (76, 148), (66, 163), (60, 146), (49, 158), (46, 142), (34, 148), (46, 116)], main, 10, folds=(76, 0, 30, 2), lift=-.02)
        s.limb((133, 30), (120, 158), 1.9, 1.9, 'brown'); s.shape([(133, 28), (118, 20), (98, 24), (90, 36), (104, 31), (120, 34), (131, 40)], 'iron', 3, lift=.16)  # scythe
        s.shape([(98, 52), (112, 60), (126, 82), (134, 106), (124, 104), (116, 114), (110, 98), (98, 78)], main, 7, folds=(100, 30, 18, 1.4)); claw_hand(s, 126, 98)
        s.shape([(50, 56), (62, 47), (77, 45), (92, 47), (104, 56), (100, 84), (92, 102), (77, 106), (62, 102), (54, 84)], main, 10, folds=(76, 10, 26, 1.4))
        s.shape([(68, 48), (86, 48), (84, 104), (90, 140), (77, 152), (65, 140), (70, 104)], second, 4); s.ink([(68, 50), (70, 104), (65, 140)], '#dca02c', 1.2); s.ink([(86, 50), (84, 104), (90, 140)], '#dca02c', 1.2)
        for i, x in enumerate((61, 67, 73, 79, 85, 91)): s.ell(x, 74 + [0, 4, 6, 6, 4, 0][i], 2.6, 2.6, 'bone', line=False, lift=.1)
        s.shape([(46, 62), (54, 47), (77, 41), (100, 47), (108, 62), (92, 66), (77, 72), (62, 66)], main, 6, folds=(76, 14, 22, 1.2), lift=.08)
    else:  # beast
        fur = main
        s.shape([(92, 116), (112, 128), (126, 146), (140, 148), (134, 160), (114, 156), (94, 138)], fur, 5, lift=-.08)
        for d in (-1, 1):
            c0 = 77 + d * 15; s.limb((c0, 104), (c0 + d * 12, 128), 13, 9, fur); s.limb((c0 + d * 12, 128), (c0 + d * 4, 150), 8, 5, fur); s.shape([(c0 - 8, 150), (c0 + 10, 150), (c0 + 13, 163), (c0 - 12, 163)], fur, 4)
            for i in range(4): s.shape([(c0 - 12 + i * 6, 158), (c0 - 8 + i * 6, 158), (c0 - 11 + i * 6, 166)], 'bone', 1.6)
        s.limb((106, 56), (122, 80), 13, 9, fur); s.limb((122, 80), (126, 100), 9, 7, fur); claw_hand(s, 126, 108)
        s.shape([(44, 58), (56, 44), (77, 40), (98, 44), (110, 58), (106, 86), (98, 116), (77, 124), (56, 116), (48, 86)], fur, 16, folds=(76, -20, 44, 1))
        s.shape([(62, 60), (77, 54), (92, 60), (90, 90), (84, 114), (77, 118), (70, 114), (64, 90)], 'bone', 8, folds=(77, 0, 40, .8), lift=-.12)
        for x, y, d in ((44, 50, -1), (38, 60, -1), (52, 42, -1), (110, 50, 1), (116, 60, 1), (102, 42, 1)): s.shape([(x - 5, y + 7), (x + d * 9, y - 9), (x + 6, y + 6)], fur, 3, lift=.1)
        s.ink([(58, 92), (70, 98)], '#c03430', 1.6); s.ink([(58, 98), (68, 103)], '#c03430', 1.6)
        for x in (64, 71, 77, 83, 90): s.shape([(x - 4, 52), (x + 4, 52), (x, 64)], second, 3)
    # near arm; the hand lands where the guard is held
    sleeve = 'iron' if kind == 'armour' else main
    big = 3 if kind == 'beast' else 0
    if up: s.limb((49, 57), (31, 49), 9.5 + big, 7.5 + big, sleeve, lift=.05); s.limb((31, 49), (23, 28), 7.5 + big, 6, sleeve, lift=.05); claw_hand(s, 20, 20, down=False)
    else: s.limb((49, 58), (34, 82), 9.5 + big, 7.5 + big, sleeve, lift=.05); s.limb((34, 82), (27, 102), 7.5 + big, 6, sleeve, lift=.05); claw_hand(s, 25, 109)
    if kind == 'armour': s.ell(43, 54, 14, 11, 'iron', lift=.08); s.ell(41, 50, 10, 7, main, lift=.08)
    return s.image(48)


def head(kind):
    s = Sprite(144, 168)
    def eyes(y=29, dx=5.5, colour='#ff4030', x=78):
        for d in (-1, 1): s.dot(x + d * dx - 1.5, y, colour, 3, 2.4, glow=True); s.dot(x + d * dx - .5, y + .6, '#fff0c0', 1, 1, glow=True)
    if kind == 'skull':
        s.shape([(66, 36), (89, 36), (87, 45), (82, 49), (74, 49), (69, 45)], 'bone', 5, lift=-.04); s.ell(77.5, 26, 14, 14, 'bone', lift=.06)
        s.ell(72.5, 29, 4, 4.4, 'black', lift=-.3); s.ell(84, 29, 3.8, 4.4, 'black', lift=-.3); eyes(28, 5.7)
        s.flatshape([(79, 33.5), (81.2, 38), (77.4, 38)], '#2a1822'); s.ink([(70.5, 41.5), (86, 41.5)], '#2a1822', 1.1)
        for x in (72, 75, 78, 81, 84): s.ink([(x, 39.5), (x, 44.5)], '#74605c', .8)
        s.shape([(63, 18), (63, 5), (69, 12), (73, 1), (78, 10), (83, 1), (87, 12), (93, 5), (93, 18), (78, 22)], 'brass', 4, lift=.06)
        for x in (69, 78, 87): s.ell(x, 16, 2, 2, 'red', line=False, lift=.2)
    elif kind == 'demon':
        for d in (-1, 1): s.shape([(78 + d * 6, 18), (78 + d * 18, 18), (78 + d * 27, 9), (78 + d * 25, -4 + 4), (78 + d * 34, 10), (78 + d * 24, 25), (78 + d * 12, 28)], 'bone', 4, lift=-.04)
        s.shape([(64, 20), (78, 12), (92, 20), (93, 32), (86, 45), (78, 51), (70, 45), (63, 32)], 'red', 9, lift=.08)
        s.shape([(66, 25), (77, 30), (77, 33), (67, 31)], 'black', 2); s.shape([(90, 25), (79, 30), (79, 33), (89, 31)], 'black', 2); eyes(28.5, 5.6, '#ffd040')
        s.flatshape([(69, 38), (87, 38), (83, 45), (73, 45)], '#1a0408')
        for x in (70, 74, 79, 83): s.flatshape([(x, 38), (x + 3, 38), (x + 1.5, 42)], '#fffdf0')
    elif kind == 'hood':
        s.shape([(58, 48), (56, 26), (64, 10), (80, 2), (94, 10), (101, 28), (98, 48), (78, 56)], 'black', 9, curve=True, folds=(78, -10, 22, 1.3), lift=.1)
        s.flatshape([(66, 44), (64, 28), (70, 17), (80, 13), (89, 19), (93, 30), (90, 44), (78, 51)], '#04030a', curve=True); eyes(28, 6, '#84f0d0', x=79)
    elif kind == 'raven':
        for x, y, x1, y1 in ((66, 16, 56, 4), (72, 12, 66, -1 + 1), (64, 24, 51, 16), (63, 32, 51, 29)): s.shape([(x, y - 3), (x1, y1), (x + 3, y + 6)], 'black', 3, lift=.1)
        s.ell(77, 27, 14, 15, 'black', lift=.14); s.shape([(66, 38), (90, 38), (94, 52), (78, 57), (61, 52)], 'black', 5, folds=(78, 0, 40, 1.2), lift=.12)
        s.shape([(82, 24), (98, 27), (112, 37), (117, 46), (104, 41), (84, 38)], 'orange', 5, lift=.02); s.ink([(84, 32), (100, 34), (113, 42)], '#381008', 1)
        s.ell(80, 25, 4.4, 4.4, 'brass', lift=.1); s.dot(79, 24, '#1a0408', 3, 3, glow=True)
    elif kind == 'wolf':
        for a in ([(66, 20), (62, 0), (77, 13)], [(82, 13), (93, 0), (92, 21)]): s.shape(a, 'grey', 4)
        s.shape([(62, 24), (72, 12), (86, 12), (96, 24), (97, 36), (101, 48), (88, 46), (78, 53), (66, 46), (55, 48), (60, 36)], 'grey', 9, folds=(78, -6, 34, 1))
        s.shape([(72, 30), (85, 30), (88, 41), (84, 50), (74, 50), (70, 41)], 'white', 5, lift=-.02); s.ell(79, 34, 4, 3, 'black'); eyes(24.5, 7, '#ff5030')
        s.ink([(72, 43), (79, 41), (86, 43)], '#1c1c2a', 1.2)
        for x in (73, 82): s.flatshape([(x, 43), (x + 3, 43), (x + 1.5, 48)], '#fffdf0')
    elif kind == 'helm':
        s.shape([(74, 10), (70, 0), (84, 2), (100, 12), (106, 30), (96, 22), (86, 14)], 'red', 4, folds=(78, 30, 20, 1))
        s.shape([(63, 28), (66, 13), (78, 7), (90, 13), (93, 28), (92, 44), (78, 53), (64, 44)], 'iron', 10, lift=.06); s.shape([(76, 7), (80, 7), (81, 50), (75, 50)], 'brass', 2, lift=.05)
        s.flatshape([(65, 26), (91, 26), (90, 31.5), (66, 31.5)], '#04030a'); eyes(27, 6)
        for x in (68, 72, 84, 88): s.ink([(x, 36), (x, 43)], '#0e1018', 1.3)
    elif kind == 'rex':
        s.shape([(58, 50), (56, 26), (64, 14), (78, 9), (92, 12), (104, 19), (119, 24), (122, 33), (112, 37), (94, 37), (90, 44), (88, 54), (72, 57)], 'green', 10, lift=.08)
        s.shape([(84, 41), (98, 42), (114, 42), (117, 46), (106, 51), (90, 52), (82, 48)], 'green', 5, lift=-.02); s.flatshape([(88, 37), (117, 36), (113, 43), (88, 43)], '#2a0614')
        for xx in range(91, 117, 5): s.flatshape([(xx, 36), (xx + 4, 36), (xx + 2, 41.5)], '#fffdf0'); s.flatshape([(xx + 1, 44), (xx + 4, 44), (xx + 2.5, 40)], '#e8dcc0')
        for xx, yy in ((60, 18), (66, 11), (74, 7), (82, 6)): s.shape([(xx - 3, yy + 5), (xx - 5, yy - 5), (xx + 5, yy + 3)], 'bone', 2)
        s.shape([(80, 17), (96, 18), (93, 24), (82, 25)], 'green', 3, lift=-.16); s.dot(86, 21.5, '#ffb030', 4.5, 3, glow=True); s.dot(88, 21.5, '#1a0408', 1.2, 3, glow=True); s.dot(114, 26, '#08201a', 2.4, 1.6)
        for xx, yy in ((66, 30), (71, 38), (65, 42), (76, 32), (78, 44)): s.dot(xx, yy, '#20642e', 3, 2)
    else:
        s.shape([(64, 46), (60, 32), (65, 22), (62, 10), (71, 16), (74, 1), (82, 13), (91, 3), (90, 17), (97, 22), (93, 34), (90, 46), (77, 52)], 'orange', 8, curve=True, line=False, lift=.1)
        s.shape([(69, 45), (67, 33), (73, 23), (77, 14), (83, 23), (88, 32), (85, 45), (77, 49)], 'blond', 9, curve=True, line=False, lift=.2)
        s.flatshape([(68, 28), (76, 33), (69, 35)], '#381008'); s.flatshape([(87, 28), (80, 33), (86, 35)], '#381008'); s.flatshape([(70, 40), (74, 38), (77, 41), (81, 38), (85, 40), (80, 45), (74, 45)], '#381008')
    return s.image(36)


def guard(kind, state):
    s = Sprite(144, 168)
    x, y = (14, 23) if state in ('signal', 'trap') else (23, 116)
    broken, trap = state == 'dark', state == 'trap'
    if kind == 'lantern': lantern(s, x, y, state); return s.image(24)
    cy = y + 15
    if kind == 'mirror':
        s.limb((x, y - 3), (x, cy), 2, 2, 'brass'); s.ell(x, cy, 12.5, 14, 'brass', round_=4)
        s.flatshape([(x + 9 * np.cos(t), cy + 10.5 * np.sin(t)) for t in np.linspace(0, 6.28, 30)], '#1a1a30' if broken else '#e0304c' if trap else '#a8e8ff')
        if broken: [s.ink([(x, cy), (x + 9 * np.cos(t), cy + 10 * np.sin(t))], '#78acf0', 1) for t in (.4, 1.6, 2.9, 4.0, 5.2)]
        else: s.ink([(x - 5, cy + 4), (x + 3, cy - 6)], '#ffffff', 2, glow=True); s.ink([(x - 1, cy + 6), (x + 5, cy - 1)], '#ffffff', 1.2, glow=True)
    elif kind == 'heart':
        s.shape([(x, cy + 12), (x - 10, cy + 1), (x - 8, cy - 8), (x - 1, cy - 5), (x + 7, cy - 9), (x + 10, cy)], 'black' if broken else 'red', 7, curve=True, lift=0 if broken else .2 if state != 'low' else .08)
        if state == 'signal': s.flatshape([(x - 3, cy - 2), (x + 2, cy - 3), (x + 2, cy + 4), (x - 1, cy + 5)], '#ffe8a0', curve=True)
        if trap: s.flatshape([(x - 3, cy - 2), (x + 2, cy - 3), (x + 2, cy + 4), (x - 1, cy + 5)], '#d060ff', curve=True)
        for a, b in (((x - 12, cy - 4), (x + 11, cy + 7)), ((x + 12, cy - 5), (x - 9, cy + 9)), ((x, y - 3), (x, cy - 5))): s.limb(a, b, 1.5, 1.5, 'green' if not broken else 'brown', lift=.06)
        for a, b in ((-13, -9), (13, -10), (13, 9), (-12, 11), (-4, -9), (5, 11)): s.shape([(x + a * .6 - 2, cy + b * .6), (x + a, cy + b), (x + a * .6 + 2, cy + b * .6)], 'green' if not broken else 'brown', 1.6)
        if broken: s.ink([(x - 2, cy - 8), (x + 2, cy - 1), (x - 2, cy + 4), (x + 1, cy + 11)], '#ff4030', 1.4)
    else:
        for i in (-4, 0, 4): s.limb((x + i, y - 2), (x + i * 1.6, cy - 6), 1.3, 1.3, 'red')
        s.ell(x, cy, 11.5, 11.5, 'pink' if broken else 'bone', lift=.1)
        if broken: s.ink([(x - 9, cy + 1), (x - 3, cy + 4), (x + 4, cy + 4), (x + 9, cy)], '#340a28', 1.8); [s.ink([(x + d, cy + 4), (x + d * 1.2, cy + 8)], '#340a28', 1.2) for d in (-5, 0, 5)]
        else:
            s.ell(x + 2, cy, 6.5, 6.5, 'red' if trap else 'blond' if state == 'signal' else 'teal', lift=.12); s.flatshape([(x + 2, cy - 5), (x + 4, cy), (x + 2, cy + 5), (x, cy)], '#07060e'); s.dot(x + 3, cy - 4, '#ffffff', 2, 2, glow=True)
            for a, b in (((x - 10, cy - 3), (x - 5, cy - 1)), ((x - 8, cy + 6), (x - 4, cy + 3))): s.ink([a, b], '#c03430', 1)
    return s.image(24)


def aura():
    """Fire that stands behind any boss once it is half dead."""
    s = Sprite(144, 168)
    for mat, grow, low in (('purple', 1, 0), ('pink', .74, 6), ('orange', .48, 12)):
        for x, base, tall, lean in ((22, 132, 62, -5), (132, 132, 60, 5), (36, 112, 78, -6), (118, 112, 80, 6), (50, 90, 74, -5), (104, 90, 72, 5), (64, 76, 66, -2), (91, 76, 68, 3)):
            t, w = tall * grow, 14 * grow + 2
            s.shape([(x - w, base + low), (x - w * .8, base - t * .4), (x + lean - 2, base - t * .7), (x + lean * 2, base - t), (x + lean + w * .5, base - t * .6), (x + w, base - t * .3), (x + w * .8, base + low), (x, base + 8 + low)], mat, 8, curve=True, line=False, lift=.12)
    return s.image(24)


def sky(W, H, floor, stops, colours, seed, stars=70):
    rng = np.random.default_rng(seed); y, x = np.mgrid[0:H, 0:W].astype(float)
    cols = np.array([rgb(c) for c in colours])
    img = np.stack([np.interp(y, stops, cols[:, i]) for i in range(3)], -1)
    for _ in range(stars): img[rng.integers(0, 60), rng.integers(0, W)] = rng.choice([110, 170, 230])
    return img, x, y, rng


def over(img, s, colours=48):
    small = np.array(s.image(colours)).astype(float); m = small[..., 3:] / 255
    return img * (1 - m) + small[..., :3] * m


def forest():
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 50, 90, 118], ('#04121c', '#0c3440', '#2c6a60', '#8cb488'), 11)
    d = np.hypot(x - 310, y - 40); img += np.clip(1 - d / 90, 0, 1)[..., None] ** 2 * np.array([90, 150, 120]); img[d < 19] = rgb('#e8f4c8'); img[(d < 19) & (np.hypot(x - 302, y - 35) < 17)] *= .93
    for base, col, n, wid in ((40, '#1c5450', 34, 3), (24, '#103a3e', 22, 5)):  # far trunks
        for px in rng.uniform(-5, W + 5, n):
            bend = rng.uniform(-6, 6)
            for yy in range(int(base * rng.uniform(.2, 1)), F): c = int(px + bend * np.sin(yy / 40)); img[yy, max(0, c):max(0, c + wid)] = rgb(col)
        haze = np.clip((y - 80) / 40, 0, 1)[..., None] * (y < F)[..., None] * .4; img = img * (1 - haze) + haze * rgb('#8cb488')
    t = Sprite(W, H)
    for px, r in ((18, 11), (128, 7), (246, 8), (398, 12)):
        t.shape([(px - r * 1.9, 124), (px - r, 100), (px - r * .8, 40), (px - r * 1.1, -6), (px + r * 1.1, -6), (px + r * .8, 40), (px + r, 100), (px + r * 2, 124), (px, 120)], 'brown', r, folds=(px, -60, 60, 1.4), lift=-.18)
        for q, yy in ((-1, 26), (1, 48), (1, 10)): t.limb((px + q * r * .6, yy + 14), (px + q * (r + 24), yy), 3.4, 1.4, 'brown', lift=-.18); t.limb((px + q * (r + 12), yy + 6), (px + q * (r + 18), yy - 12), 1.8, .8, 'brown', lift=-.18)
        t.ell(px, 66, r * .36, 5, 'black', lift=-.2)
    for px, r in ((160, 12), (196, 7), (280, 9)): t.ell(px, 122, r * 1.5, r * .8, 'grey', lift=-.1)
    for px, k in ((150, 1), (212, .8), (265, 1.1), (352, .9), (72, .8)):
        t.limb((px, 126), (px, 126 - 9 * k), 1.8, 1.5, 'bone'); t.shape([(px - 7 * k, 118 - 2 * k), (px, 109 - 3 * k), (px + 7 * k, 118 - 2 * k), (px, 120 - 2 * k)], 'teal', 4, lift=.22)
    g = ndi.gaussian_filter(rng.random((H, W)), (1, 3)); g = (g - g.min()) / np.ptp(g)
    ground = np.array([44, 82, 66]) * (.55 + .7 * g + .25 * np.clip((y - F) / 58, 0, 1))[..., None]
    path = np.exp(-((x - 210 - 20 * np.sin(y / 12)) / (30 + (y - F) * 2.2)) ** 2)[..., None]; ground = ground * (1 - path * .6) + path * .6 * np.array([104, 96, 88]) * (.6 + .6 * g)[..., None]
    img = np.where((y >= F)[..., None], ground, img); img = over(img, t)
    for px in (150, 212, 265, 352, 72): img += (np.clip(1 - np.hypot(x - px, y - 116) / 20, 0, 1) ** 2)[..., None] * np.array([30, 110, 100])
    for i in range(700): gx, gy = int(rng.integers(0, W)), int(rng.integers(F, H - 1)); img[gy - 2:gy + 1, gx] = np.array([70, 124, 84]) * rng.uniform(.6, 1.25)
    return dithered(img, 96)


def crypt():
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 118], ('#0e0c1c', '#2c2a48'), 7, 0)
    row = np.floor(y / 9); col = np.floor((x + (row % 2) * 9) / 18); tone = (np.sin(row * 12.9 + col * 78.2) * 43758.5) % 1
    wall = np.array([66, 64, 100]) * (.62 + .22 * tone + .25 * y / F)[..., None]; seam = (y % 9 < 1) | ((x + (row % 2) * 9) % 18 < 1); wall[seam] *= .55
    img = wall
    for cx in (87, 217, 347):  # tall windows of moonlight
        inside = (np.abs(x - cx) < 21) & (y > 44) & (y < 104) | (np.hypot(x - cx, y - 44) < 21)
        edge = ndi.binary_dilation(inside, iterations=4) & ~inside; img[edge] = np.array([92, 90, 130]); img[inside] = (np.array([40, 64, 130]) + np.clip(1 - np.hypot(x - cx - 4, y - 50) / 60, 0, 1)[..., None] * np.array([90, 120, 130]))[inside]
        img[inside & ((np.abs(x - cx) < 1.2) | (np.abs((y - 30) % 17) < 1.2))] = rgb('#141226')
    s = Sprite(W, H)
    for px in (22, 152, 282, 402):
        s.shape([(px - 9, 10), (px + 9, 10), (px + 8, 112), (px - 8, 112)], 'grey', 8, lift=-.16)
        for yy, r in ((8, 14), (112, 13), (118, 15)): s.shape([(px - r, yy - 4), (px + r, yy - 4), (px + r - 1, yy + 4), (px - r + 1, yy + 4)], 'grey', 4, lift=-.1)
        s.ell(px, 32, 6, 7, 'bone', lift=-.08); s.dot(px - 4, 31, '#0e0c1c', 3, 3); s.dot(px + 1, 31, '#0e0c1c', 3, 3); s.dot(px - 2, 37, '#0e0c1c', 4, 1)
    fires = [(152, 64), (282, 64)]
    torch = Sprite(W, H)
    for px, yy in fires: torch.shape([(px - 7, yy), (px + 7, yy), (px + 3, yy + 9), (px - 3, yy + 9)], 'iron', 3); torch.shape([(px - 6, yy), (px - 4, yy - 9), (px, yy - 17), (px + 4, yy - 9), (px + 6, yy)], 'orange', 4, curve=True, line=False, lift=.2); torch.flatshape([(px - 3, yy), (px, yy - 10), (px + 3, yy)], '#fff0a0', curve=True)
    s.shape([(186, 106), (248, 106), (252, 124), (182, 124)], 'grey', 5, lift=-.12); s.shape([(182, 98), (252, 98), (254, 107), (180, 107)], 'grey', 3, lift=-.02); s.ell(217, 115, 5, 5, 'bone', lift=-.08)
    fy = np.clip(y - F + 3, 1, None); depth = 150 / fy; u, v = (x - W / 2) * depth / 24, depth * 1.7
    slab = (np.floor(u) * 7 + np.floor(v) * 13) % 5; fl = np.array([72, 68, 98]) * (.55 + .08 * slab + .42 * np.clip((y - F) / 58, 0, 1))[..., None]
    joint = (np.abs(u - np.round(u)) < .05) | (np.abs(v - np.round(v)) < .06); fl[joint] *= .6
    fl += sum(np.exp(-((x - px) / 34) ** 2) for px, _ in fires)[..., None] * np.array([70, 36, 12]); img = np.where((y >= F)[..., None], fl, img)
    for px, yy in fires: img += (np.clip(1 - np.hypot(x - px, y - yy + 6) / 60, 0, 1) ** 2)[..., None] * np.array([170, 84, 26])
    out = dithered(over(img, s), 96).convert('RGBA'); out.alpha_composite(torch.image(16)); return out.convert('RGB')


def glow(img, x, y, cx, cy, reach, colour, power=1.0):
    return img + (np.clip(1 - np.hypot(x - cx, y - cy) / reach, 0, 1) ** 2)[..., None] * np.array(colour) * power


def noise(rng, shape, blur):
    g = ndi.gaussian_filter(rng.random(shape), blur); return (g - g.min()) / np.ptp(g)


def factory():
    """The assembly line, Mid-Michigan: furnace light, girders, car shells on hooks."""
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 60, 118], ('#120c14', '#2c1a22', '#50281e'), 21, 0)
    rib = (x % 14 < 1.4); img[rib & (y < F)] *= .7; img[(y % 37 < 1.5) & (y < F)] *= .6
    for cx in (52, 122, 262, 332):  # tall broken windows
        for wy in range(24, 78, 11):
            for wx in range(-22, 22, 11):
                pane = (x >= cx + wx) & (x < cx + wx + 9) & (y >= wy) & (y < wy + 9); r = rng.random()
                img[pane] = rgb('#e88a3c' if r < .5 else '#9c4a2c' if r < .8 else '#160e18')
    fires = [(192, 100), (386, 100)]
    s = Sprite(W, H)
    for fx, fy in fires:
        s.shape([(fx - 27, 70), (fx - 20, 58), (fx + 20, 58), (fx + 27, 70), (fx + 27, 122), (fx - 27, 122)], 'iron', 9, lift=-.12)
        s.flatshape([(fx - 16, 114), (fx - 16, 92), (fx - 9, 82), (fx + 9, 82), (fx + 16, 92), (fx + 16, 114)], '#f8a030')
        s.flatshape([(fx - 11, 114), (fx - 9, 100), (fx - 3, 104), (fx, 92), (fx + 5, 103), (fx + 10, 98), (fx + 11, 114)], '#fff0a0')
        for k in (-10, -3, 4, 11): s.ink([(fx + k, 84), (fx + k, 114)], '#1c0e14', 1.4)
        s.shape([(fx - 8, -6), (fx + 8, -6), (fx + 8, 60), (fx - 8, 60)], 'iron', 7, lift=-.18)
    s.shape([(-5, 10), (W + 5, 10), (W + 5, 17), (-5, 17)], 'iron', 3, lift=-.08); s.ink([(0, 13.5), (W, 13.5)], '#0e1018', 1)
    for px in (18, 152, 286):  # girders
        s.shape([(px - 7, -5), (px + 7, -5), (px + 7, 122), (px - 7, 122)], 'red', 4, lift=-.24)
        for yy in range(4, 118, 15): s.ink([(px - 5, yy), (px + 5, yy + 12)], '#2a0614', 1.4); s.ink([(px + 5, yy), (px - 5, yy + 12)], '#2a0614', 1.4)
    for cx, m in ((92, 'teal'), (238, 'grey'), (340, 'teal')):  # car shells riding the line
        for q in (-15, 15): s.ink([(cx + q, 16), (cx + q * .8, 36)], '#646f8a', 1.4)
        s.shape([(cx - 30, 52), (cx - 27, 44), (cx - 15, 42), (cx - 9, 34), (cx + 11, 34), (cx + 18, 42), (cx + 29, 45), (cx + 31, 54), (cx + 21, 55), (cx + 15, 49), (cx + 9, 55), (cx - 10, 55), (cx - 16, 49), (cx - 22, 55)], m, 5, lift=-.14)
        s.flatshape([(cx - 11, 42), (cx - 7, 36), (cx, 36), (cx, 42)], '#160e18'); s.flatshape([(cx + 2, 42), (cx + 2, 36), (cx + 9, 36), (cx + 14, 42)], '#160e18')
    s.shape([(222, 104), (272, 104), (272, 122), (222, 122)], 'brown', 4, lift=-.1); s.ink([(222, 110), (272, 110)], '#1c0e0c', 1); s.shape([(300, 108), (322, 108), (320, 122), (302, 122)], 'iron', 6)
    fy = np.clip(y - F + 3, 1, None); depth = 150 / fy; u, v = (x - W / 2) * depth / 30, depth * 1.4
    g = noise(rng, (H, W), 2); fl = np.array([66, 54, 60]) * (.5 + .4 * g + .4 * np.clip((y - F) / 58, 0, 1))[..., None]
    fl[(np.abs(u - np.round(u)) < .04) | (np.abs(v - np.round(v)) < .05)] *= .6
    band = (y > F + 6) & (y < F + 13); fl[band] = np.where((((x + y) // 9) % 2 == 0)[..., None], np.array([200, 150, 40.]), np.array([34, 28, 34.]))[band] * (.6 + .5 * g[band])[:, None]
    fl += sum(np.exp(-((x - px) / 32) ** 2) * (.7 + .3 * np.sin(y * 1.7)) for px, _ in fires)[..., None] * np.array([120, 56, 14]) * .8
    img = np.where((y >= F)[..., None], fl, img); img = over(img, s)
    for px, yy in fires: img = glow(img, x, y, px, yy, 72, (170, 84, 26))
    for _ in range(70): img[rng.integers(20, 116), rng.integers(150, W)] = rgb('#f8a844')
    return dithered(img, 96)


def swamp():
    """Louisiana: cypress knees, hanging moss, black water and a few honest lights."""
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 45, 90, 118], ('#0c1024', '#2a2850', '#6e4a68', '#c88468'), 31, 50)
    img = glow(img, x, y, 250, 112, 130, (110, 60, 30))
    for base, col in ((70, '#54405e'), (88, '#30294a')):
        n = noise(rng, (1, W), (0, 7))[0]; top = base - n * 34; img[(y > top) & (y < F)] = rgb(col)
    s = Sprite(W, H)
    # a stilt house with its lamp still lit
    for q in (300, 312, 330, 342): s.limb((q, 98), (q, 126), 1.5, 1.5, 'brown', lift=-.1)
    s.shape([(296, 76), (346, 76), (346, 100), (296, 100)], 'brown', 4, lift=-.1)
    for yy in (82, 88, 94): s.ink([(297, yy), (345, yy)], '#1c0e0c', .8)
    s.shape([(290, 78), (300, 62), (342, 62), (352, 78)], 'red', 4, lift=-.24); s.shape([(290, 100), (352, 100), (352, 104), (290, 104)], 'brown', 2)
    s.flatshape([(305, 82), (315, 82), (315, 92), (305, 92)], '#ffe08c'); s.ink([(310, 82), (310, 92)], '#3a1e14', 1); s.flatshape([(328, 82), (337, 82), (337, 100), (328, 100)], '#160a0c')
    for px, r in ((30, 12), (146, 9), (222, 7), (392, 13)):  # cypress, flared at the foot
        s.shape([(px - r * 2.3, 130), (px - r * 1.1, 104), (px - r * .7, 60), (px - r * .8, -6), (px + r * .8, -6), (px + r * .7, 60), (px + r * 1.1, 104), (px + r * 2.3, 130)], 'brown', r, folds=(px, -50, 70, 1.8), lift=-.12)
        for q, yy in ((-1, 30), (1, 18)):
            ex = px + q * (r + 34); s.limb((px, yy + 10), (ex, yy), 3.6, 1.4, 'brown', lift=-.12)
            for k in np.linspace(.35, 1, 5):
                mx, my = px + (ex - px) * k, yy + 10 - 10 * k; ln = rng.uniform(16, 36); s.shape([(mx - 3.4, my), (mx + 3.4, my), (mx + 1.6, my + ln * .6), (mx, my + ln), (mx - 2, my + ln * .5)], 'green', 3, line=False, lift=-.06)
    for px, k in ((84, 12), (178, 9), (190, 14), (258, 8), (362, 10)): s.shape([(px - 4, 124), (px - 1.5, 124 - k), (px + 1.5, 124 - k), (px + 4, 124)], 'brown', 3, lift=-.08)
    g = noise(rng, (H, W), (1, 9)); water = np.array([34, 44, 62]) * (.7 + .5 * g)[..., None] + np.exp(-((x - 250) / 90) ** 2)[..., None] * np.array([90, 50, 34]) * (np.clip(1.1 - (y - F) / 40, 0, 1) * (np.sin(y * 1.5 + 5 * g) > -.2))[..., None]
    bank = y > F + 22 + 5 * np.sin(x / 31) + 3 * np.sin(x / 11); mud = np.array([70, 64, 48]) * (.55 + .7 * noise(rng, (H, W), (1, 3)))[..., None]
    img = np.where((y >= F)[..., None], np.where(bank[..., None], mud, water), img); img = over(img, s)
    img = glow(img, x, y, 310, 87, 34, (150, 100, 40)); img += (np.exp(-((x - 310) / 6) ** 2) * (y > F) * ~bank * (np.sin(y * 2.4) > -.3))[..., None] * np.array([130, 92, 36])
    for _ in range(26): a, b = int(rng.integers(60, 122)), int(rng.integers(0, W)); img[a, b] = rgb('#e8f890'); img = glow(img, x, y, b, a, 6, (60, 80, 20))
    for _ in range(600):
        gx, gy = int(rng.integers(0, W)), int(rng.integers(F + 20, H - 1))
        if bank[gy, gx]: img[gy - 2:gy + 1, gx] = np.array([92, 118, 60]) * rng.uniform(.55, 1.2)
    return dithered(img, 96)


def canyon():
    """The western fiefdoms at sundown, among bones the size of buildings."""
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 40, 80, 118], ('#241448', '#7c2c60', '#e0623c', '#ffd078'), 41, 30)
    img = glow(img, x, y, 296, 92, 120, (90, 70, 30)); img[np.hypot(x - 296, y - 88) < 24] = rgb('#fff0b0')
    c = np.clip((noise(rng, (H, W), (1.8, 18)) - .56) * 5, 0, 1)[..., None] * (y < 80)[..., None] * .55; img = img * (1 - c) + c * np.array([250, 130, 96])
    for col, dark, bits in (('#a4445a', '#8c3650', ((-10, 60, 78), (120, 46, 84), (205, 34, 90), (330, 70, 74))), ('#6c2844', '#541c38', ((-20, 90, 58), (150, 60, 80), (352, 90, 52)))):
        for px, w, top in bits:  # mesas in layers of rock
            left, right = px + np.clip((y - top) * .28, 0, 14) * -1 + 3 * np.sin(y / 5), px + w + np.clip((y - top) * .28, 0, 14) + 3 * np.sin(y / 6 + 2)
            m = (x > left) & (x < right) & (y > top) & (y < F); img[m] = rgb(col); img[m & (((y - top) // 5) % 3 == 1)] = rgb(dark); img[m & (x < left + 3)] = rgb(col) * 1.3
    s = Sprite(W, H)
    for k, px in enumerate(range(176, 292, 21)):  # a rib cage half buried
        t = 62 + abs(k - 2.4) * 7; s.shape([(px, 124), (px - 4, 104), (px + 2, t + 10), (px + 17, t), (px + 21, t + 3), (px + 8, t + 14), (px + 4, 104), (px + 8, 124)], 'bone', 4, curve=False, lift=-.1)
    s.shape([(340, 124), (334, 108), (342, 92), (360, 84), (384, 88), (410, 102), (416, 113), (400, 117), (386, 114), (376, 124)], 'bone', 9, lift=-.08); s.ell(360, 101, 6, 6, 'black', lift=-.3); s.ell(392, 101, 3.5, 2.5, 'black', lift=-.3)
    for xx in range(384, 412, 6): s.shape([(xx, 114), (xx + 5, 114), (xx + 2, 123)], 'bone', 2)
    for px, k in ((58, 1), (140, .7), (318, .6)):  # cactus
        s.limb((px, 126), (px, 126 - 44 * k), 5 * k, 4.6 * k, 'green', lift=-.12)
        for q, yy in ((-1, 24), (1, 30)): s.limb((px, 126 - yy * k), (px + q * 12 * k, 126 - yy * k), 3 * k, 3 * k, 'green', lift=-.12); s.limb((px + q * 12 * k, 126 - yy * k), (px + q * 12 * k, 126 - (yy + 14) * k), 3 * k, 2.6 * k, 'green', lift=-.12)
    g = noise(rng, (H, W), (1, 5)); sand = np.array([176, 98, 66]) * (.5 + .45 * g + .22 * np.clip((y - F) / 58, 0, 1))[..., None] + np.exp(-((x - 296) / 60) ** 2)[..., None] * np.array([46, 34, 10])
    crack = np.abs(noise(rng, (H, W), (2, 5)) - .5) < .012; sand[crack] *= .6
    img = np.where((y >= F)[..., None], sand, img); img = over(img, s)
    for _ in range(90): a, b = int(rng.integers(F + 4, H - 2)), int(rng.integers(0, W - 3)); img[a, b:b + 3] *= .6; img[a - 1, b:b + 2] = img[a - 1, b:b + 2] * 1.25
    return dithered(img, 96)


def city():
    """New York, the dead zone. The lights are on. Nobody is home."""
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 50, 95, 118], ('#04060e', '#0c1c2c', '#1c4a50', '#4c8c7c'), 51, 40)
    seam = 300 + 8 * np.sin(y / 7) + 4 * np.sin(y / 2.3); wide = np.clip(7 - np.abs(y - 34) / 6, 0, 7)  # a rip in the sky
    img += (np.exp(-np.abs(x - seam) / 26) * np.clip(1 - np.abs(y - 34) / 56, 0, 1))[..., None] * np.array([120, 50, 150]); img[np.abs(x - seam) < wide] = rgb('#f0b0ff'); img[np.abs(x - seam) < wide - 2.5] = rgb('#fff4ff')
    for base, col, lit, step in ((44, '#143440', .05, 26), (62, '#0a1c28', .34, 34)):
        px = -6
        while px < W:
            bw, top = int(rng.integers(step - 9, step + 9)), int(base + rng.integers(-24, 20)); lean = rng.uniform(-.14, .14) if rng.random() < .45 else 0
            for yy in range(top, F):
                a = int(px + lean * (F - yy)); jag = int(rng.integers(0, 5)) if yy < top + 5 else 0; img[yy, max(0, a + jag):max(0, a + bw - jag)] = rgb(col); img[yy, max(0, a):max(0, a + 2)] = rgb(col) * 1.6
                if (yy - top) % 5 == 4:
                    for wx in range(a + 4, a + bw - 4, 4):
                        if 0 <= wx < W - 1 and rng.random() < lit: img[yy:yy + 2, wx:wx + 2] = rgb('#d8f8a0' if rng.random() < .85 else '#f8b850')
            px += bw + int(rng.integers(1, 6))
    haze = np.clip((y - 84) / 34, 0, 1)[..., None] * (y < F)[..., None] * .5; img = img * (1 - haze) + haze * rgb('#4c8c7c')
    s = Sprite(W, H)
    for px, q in ((160, 1), (330, -1)):  # street lamps, one bowing
        s.limb((px, 124), (px, 50), 2.2, 1.7, 'iron', lift=-.1); s.limb((px, 50), (px + q * 18, 44), 1.6, 1.4, 'iron', lift=-.1); s.shape([(px + q * 14, 43), (px + q * 26, 43), (px + q * 24, 48), (px + q * 16, 48)], 'iron', 2); s.flatshape([(px + q * 16, 48), (px + q * 24, 48), (px + q * 22, 50), (px + q * 18, 50)], '#e8ffc0')
    for cx, m in ((226, 'blond'), (384, 'grey')):  # stopped cars
        s.shape([(cx - 28, 118), (cx - 27, 109), (cx - 14, 106), (cx - 8, 97), (cx + 12, 97), (cx + 19, 106), (cx + 28, 109), (cx + 29, 118)], m, 6, lift=-.22); s.flatshape([(cx - 10, 106), (cx - 6, 99), (cx + 1, 99), (cx + 1, 106)], '#04060e'); s.flatshape([(cx + 3, 106), (cx + 3, 99), (cx + 10, 99), (cx + 14, 106)], '#04060e')
        for q in (-17, 17): s.ell(cx + q, 118, 5.5, 5.5, 'black')
    for px in (120, 280): s.shape([(px - 8, 122), (px - 4, 114), (px + 5, 116), (px + 10, 122)], 'grey', 4, lift=-.2)
    fy = np.clip(y - F + 3, 1, None); depth = 150 / fy; g = noise(rng, (H, W), (1, 2)); road = np.array([48, 56, 66]) * (.55 + .4 * g + .35 * np.clip((y - F) / 58, 0, 1))[..., None]
    u = (x - W / 2) * depth / 40; road[(np.abs(u) < .12) & ((depth * 1.2) % 2 < 1.1)] = np.array([170, 150, 70]); road[np.abs(noise(rng, (H, W), (3, 7)) - .5) < .012] *= .45
    for px in (178, 312): road += (np.exp(-((x - px) / 20) ** 2) * (.6 + .4 * np.sin(y * 1.9)))[..., None] * np.array([50, 66, 34])
    road += (np.exp(-((x - 300) / 9) ** 2) * (np.sin(y * 2.2) > 0))[..., None] * np.array([70, 34, 86])
    img = np.where((y >= F)[..., None], road, img); img = over(img, s)
    for px in (180, 310): img = glow(img, x, y, px, 50, 26, (110, 130, 60))
    return dithered(img, 96)


def carriage():
    """Aboard. Red velvet, brass lamps, and Kimeria going past outside."""
    W, H, F = 420, 176, 118
    img, x, y, rng = sky(W, H, F, [0, 118], ('#1c0c14', '#4a1c22'), 61, 0)
    img[(x % 20 < 1.2) & (y > 88) & (y < F)] *= .6
    s = Sprite(W, H)
    outside = np.stack([np.interp(y, [24, 50, 78], [c[i] for c in ([10, 14, 44], [52, 40, 110], [190, 90, 130])]) for i in range(3)], -1)
    ridge = 66 - 9 * np.abs(np.sin(x / 23)) - 5 * np.abs(np.sin(x / 9 + 1)); outside[y > ridge] = rgb('#1a1238')
    for _ in range(90): outside[int(rng.integers(24, 52)), int(rng.integers(0, W))] = [230, 220, 255]
    for mx, my, r, c in ((116, 40, 9, '#f0c0ff'), (318, 36, 13, '#a8f0e0'), (340, 48, 5, '#ffd0a0')): outside[np.hypot(x - mx, y - my) < r] = rgb(c)
    for cx in range(48, W, 90):  # windows with a blind and curtains
        inside = (np.abs(x - cx) < 31) & (y > 26) & (y < 80); edge = (np.abs(x - cx) < 35) & (y > 22) & (y < 84) & ~inside; img[inside] = outside[inside]; img[edge] = np.array([150, 96, 40]) * (1.2 - (y[edge] - 22) / 90)[:, None]
        for q in (-1, 1): s.shape([(cx + q * 34, 24), (cx + q * 14, 24), (cx + q * 18, 44), (cx + q * 27, 62), (cx + q * 25, 84), (cx + q * 34, 84)], 'red', 5, folds=(cx + q * 24, -30, 60, 1.6), lift=-.1); s.ink([(cx + q * 20, 61), (cx + q * 34, 59)], '#f8d458', 1.8)
        s.shape([(cx - 38, 19), (cx + 38, 19), (cx + 38, 25), (cx - 38, 25)], 'brass', 3, lift=-.1)
    s.shape([(-5, -6), (W + 5, -6), (W + 5, 11), (-5, 11)], 'brown', 7, lift=-.1); s.ink([(0, 12), (W, 12)], '#dca02c', 1.4); s.shape([(-5, 85), (W + 5, 85), (W + 5, 90), (-5, 90)], 'brown', 2, lift=.02)
    lamps = [(93, 48), (183, 48), (273, 48), (363, 48)]
    for lx, ly in lamps: s.limb((lx, ly + 14), (lx, ly + 4), 1.6, 1.6, 'brass'); s.ell(lx, ly + 15, 3, 3, 'brass'); s.flatshape([(lx - 5, ly + 4), (lx - 6, ly - 4), (lx, ly - 9), (lx + 6, ly - 4), (lx + 5, ly + 4)], '#ffe8a0', curve=True)
    for px in (138, 228, 318, 408):  # seats, all empty, all facing the same way
        s.shape([(px - 24, 122), (px - 25, 92), (px - 20, 86), (px + 2, 86), (px + 6, 92), (px + 6, 108), (px + 24, 109), (px + 26, 122)], 'red', 6, lift=-.12); s.ink([(px - 22, 89), (px + 3, 89)], '#f8d458', 1.2)
        for q in (-14, -6): s.dot(px + q, 98, '#f8d458', 1.4, 1.4)
        for q in (-20, 21): s.limb((px + q, 121), (px + q, 126), 1.6, 1.6, 'brass')
    g = noise(rng, (H, W), (1, 3)); fl = np.array([84, 46, 34]) * (.6 + .3 * g + .3 * np.clip((y - F) / 58, 0, 1))[..., None]; fy = np.clip(y - F + 3, 1, None); u = (x - W / 2) * (150 / fy) / 20; fl[np.abs(u - np.round(u)) < .05] *= .6
    rug = (y > F + 13) & (y < F + 49); fl[rug] = np.array([124, 28, 44]) * (.75 + .4 * g[rug])[:, None]; d = np.abs((x % 36) - 18) / 18 + np.abs(y - F - 31) / 12; fl[rug & (np.abs(d - .85) < .1)] = rgb('#c89038'); fl[((y > F + 15) & (y < F + 17)) | ((y > F + 45) & (y < F + 47))] = rgb('#c89038')
    img = np.where((y >= F)[..., None], fl, img); img = over(img, s, 64)
    for px, yy in lamps: img = glow(img, x, y, px, yy, 44, (150, 96, 40))
    return dithered(img, 96)


# ── Heroes: 96 x 76 frames, facing left, standing at x=66 ───────────────────
HERO = (96, 76)
# outfit, trousers, hair, hair style, cape, robe?
CLASSES = dict(
    barbarian=('brown', 'brown', 'orange', 'wild', None, 0), fighter=('red', 'iron', 'brown', 'short', 'red', 0),
    paladin=('white', 'iron', 'blond', 'short', 'blue', 0), ranger=('green', 'brown', 'brown', 'hood', 'green', 0),
    monk=('orange', 'orange', 'black', 'tail', None, 0), rogue=('purple', 'black', 'black', 'hood', 'black', 0),
    bard=('pink', 'purple', 'blond', 'long', 'purple', 0), cleric=('white', 'white', 'brown', 'long', 'red', 1),
    druid=('green', 'brown', 'brown', 'long', 'brown', 1), sorcerer=('red', 'black', 'pink', 'wild', None, 1),
    wizard=('blue', 'blue', 'white', 'long', 'blue', 1), warlock=('purple', 'black', 'black', 'short', 'black', 1),
    summoner=('purple', 'purple', 'black', 'long', 'teal', 1), tinker=('orange', 'blue', 'orange', 'short', None, 0),
)


def hero(cls, pose):
    out, legs, hairc, style, cape, robe = CLASSES[cls]
    skin = 'skin2' if cls in ('monk', 'warlock', 'ranger', 'sorcerer') else 'skin'
    s = Sprite(*HERO, turn=(82, 66, 72, -31, -9) if pose == 'down' else None)
    atk = pose == 'attack'
    lean = -2 if atk else 0
    metal = cls in ('fighter', 'paladin')
    bare = cls in ('barbarian', 'monk')
    if cape: s.shape([(64 + lean, 41), (74 + lean, 42), (80, 54), (85 + atk * 3, 70), (78, 68), (73, 71), (66, 62)], cape, 5, folds=(68, 26, 16, 1), lift=-.04)
    if cls == 'ranger':
        s.shape([(74, 34), (81, 38), (75, 55), (69, 52)], 'brown', 3)
        for i in range(3): s.ink([(75 + i * 2, 36 + i), (77 + i * 2, 29 + i)], '#ccd2de', 1); s.dot(76.5 + i * 2, 28 + i, '#c03430', 2, 2)
    if cls == 'tinker':
        s.shape([(70, 40), (83, 40), (84, 58), (70, 58)], 'brass', 4); s.limb((74, 40), (74, 31), 2, 2, 'iron'); s.limb((80, 40), (80, 34), 2, 2, 'iron'); s.ell(78, 50, 3, 3, 'ghost', lift=.2)
    # legs
    fx, nx = (72, 54) if atk else (70, 61)
    if not robe:
        s.limb((68 + lean, 56), (fx, 67), 4, 3.2, legs, lift=-.1); s.limb((63 + lean, 56), (nx, 67), 4.2, 3.4, legs)
        boot = 'iron' if metal else 'brown'
        s.shape([(fx - 5, 66), (fx + 3, 65), (fx + 4, 72), (fx - 7, 72)], boot, 3, lift=-.06); s.shape([(nx - 5, 65), (nx + 4, 65), (nx + 4, 73), (nx - 7, 73)], boot, 3)
    # body
    if robe:
        s.shape([(60 + lean, 41), (72 + lean, 41), (74, 56), (79, 72), (66, 74), (53 - atk * 2, 73), (57, 56)], out, 6, folds=(66, 18, 18, 1))
        trim = {'cleric': '#e8643c', 'wizard': '#f8d458', 'druid': '#b88048', 'warlock': '#c03430', 'sorcerer': '#f8d458', 'summoner': '#f8d458'}[cls]
        s.ink([(54 - atk * 2, 71), (66, 72.3), (78, 70.5)], trim, 1.4); s.ink([(63 + lean, 43), (62, 71)], trim, 1.3)
    else:
        s.shape([(59 + lean, 41), (72 + lean, 41), (73 + lean, 50), (71 + lean, 59), (60 + lean, 59), (58 + lean, 50)], skin if bare else out, 6)
    if cls == 'barbarian': s.shape([(57 + lean, 42), (66 + lean, 38), (75 + lean, 42), (73 + lean, 47), (68 + lean, 45), (63 + lean, 48), (58 + lean, 46)], 'grey', 4, folds=(66, 30, 20, 1)); s.ink([(60 + lean, 46), (71 + lean, 57)], '#603620', 2)
    if cls == 'monk': s.shape([(62 + lean, 40), (73 + lean, 41), (72 + lean, 59), (66 + lean, 59)], out, 5)
    if metal: s.shape([(58 + lean, 42), (72 + lean, 41), (72 + lean, 52), (65 + lean, 55), (58 + lean, 52)], 'iron' if cls == 'fighter' else 'white', 6, lift=.08); s.ink([(64 + lean, 43), (63 + lean, 53)], '#f8d458', 1.2)
    if cls == 'rogue': s.ink([(59 + lean, 43), (72 + lean, 56)], '#b88048', 1.8); s.dot(64 + lean, 48, '#dce8f0', 1, 3); s.dot(68 + lean, 52, '#dce8f0', 1, 3)
    if cls == 'tinker': s.shape([(59 + lean, 47), (67 + lean, 47), (67 + lean, 63), (58 + lean, 63)], 'brown', 3, lift=.06)
    if cls == 'cleric': s.shape([(60 + lean, 42), (67 + lean, 42), (66, 71), (58, 71)], 'red', 3); s.ell(63 + lean, 50, 2.4, 2.4, 'brass', lift=.2)
    if cls == 'bard': s.ink([(61 + lean, 43), (64 + lean, 47), (60 + lean, 50)], '#ffffff', 1.6)
    s.shape([(58 + lean, 56), (73 + lean, 56), (73 + lean, 60), (58 + lean, 60)], {'fighter': 'brown', 'paladin': 'brass', 'monk': 'red', 'rogue': 'red'}.get(cls, 'brown'), 2); s.dot(61 + lean, 57, '#f8d458', 2, 2)
    # head
    hx, hy = 64 + lean * 1.5, 31
    if style in ('long', 'wild'): s.shape([(hx, 22), (hx + 10, 24), (hx + 12, 34), (hx + 11, 46), (hx + 6, 47), (hx + 2, 40)], hairc, 4, folds=(hx + 6, 10, 26, .8))
    if style == 'tail': s.shape([(hx + 7, 24), (hx + 14, 30), (hx + 13, 45), (hx + 9, 40), (hx + 8, 31)], hairc, 3)
    s.ell(hx, hy, 9.4, 9.6, skin, lift=.08)
    s.dot(hx - 6.5, hy, '#1a1024', 2, 4); s.dot(hx - .5, hy, '#1a1024', 2, 4); s.dot(hx - 6.5, hy, '#ffffff', 1, 1); s.dot(hx - .5, hy, '#ffffff', 1, 1)
    s.dot(hx - 4.5, hy + 6, '#86402e', 3, 1)
    if style in ('short', 'long', 'wild', 'tail'):
        s.shape([(hx - 10, 30), (hx - 9, 22), (hx - 1, 19), (hx + 8, 21), (hx + 11, 30), (hx + 8, 38), (hx + 4, 32), (hx + 2, 26), (hx - 2, 29), (hx - 4, 26), (hx - 7, 29)], hairc, 5, lift=.06)
    if style == 'wild':
        for a, b, c_ in ((-9, -14, 20), (-3, -5, 12), (4, 6, 11), (10, 15, 17)): s.shape([(hx + a - 3, 24), (hx + b, c_), (hx + a + 4, 23)], hairc, 3, line=False, lift=.1)
    if style == 'hood':
        s.shape([(hx - 10, 37), (hx - 12, 26), (hx - 5, 18), (hx + 5, 17), (hx + 12, 24), (hx + 13, 38), (hx + 6, 43), (hx + 4, 34), (hx + 2, 26), (hx - 5, 25), (hx - 9, 30)], 'green' if cls == 'ranger' else 'purple', 5, folds=(hx, 8, 16, .8), lift=.03)
    if cls == 'rogue': s.shape([(hx - 9, hy + 3), (hx + 5, hy + 3), (hx + 5, hy + 10), (hx - 6, hy + 10)], 'red', 3); s.shape([(hx + 6, 38), (hx + 20, 36), (hx + 25, 41), (hx + 15, 42), (hx + 7, 43)], 'red', 3)
    if metal:
        m = 'iron' if cls == 'fighter' else 'white'
        s.shape([(hx - 10, 27), (hx - 8, 19), (hx, 16), (hx + 8, 19), (hx + 11, 28), (hx + 10, 39), (hx + 5, 40), (hx + 4, 28)], m, 6, lift=.08); s.ink([(hx - 10, 27), (hx + 4, 27.5)], '#f8d458', 1.5)
        if cls == 'fighter': s.shape([(hx - 2, 17), (hx + 3, 8), (hx + 13, 8), (hx + 19, 17), (hx + 17, 25), (hx + 11, 17), (hx + 5, 17)], 'red', 4, curve=True, folds=(hx, 30, 18, .8))
        else: s.shape([(hx + 5, 25), (hx + 9, 11), (hx + 18, 6), (hx + 16, 18), (hx + 9, 27)], 'white', 4, folds=(hx + 5, 32, 20, 1), lift=.1)
        s.ell(67 + lean, 43, 5, 4, m, lift=.1)
    if cls == 'barbarian':
        for d in (-1, 1): s.shape([(hx + d * 7, 22), (hx + d * 12, 18), (hx + d * 12, 10), (hx + d * 16, 17), (hx + d * 12, 25)], 'bone', 2.5)
        s.shape([(hx - 9, 25), (hx - 7, 18), (hx, 15), (hx + 7, 18), (hx + 9, 25)], 'iron', 5); s.ink([(hx - 6, hy + 5), (hx - 3, hy + 5)], '#c03430', 1.2)
    if cls == 'monk': s.ink([(hx - 9.5, 26.5), (hx + 10, 26)], '#e8643c', 2.4); s.shape([(hx + 9, 25), (hx + 19, 22), (hx + 22, 27), (hx + 10, 28)], 'red', 2)
    if cls == 'bard': s.shape([(hx - 12, 23), (hx - 6, 16), (hx + 5, 14), (hx + 13, 20), (hx + 11, 24), (hx, 22)], 'purple', 4); s.shape([(hx + 5, 18), (hx + 12, 6), (hx + 22, 3), (hx + 18, 13), (hx + 9, 20)], 'white', 3, folds=(hx, 24, 24, 1)); s.ell(76, 56, 6, 7, 'brown', lift=.1); s.ell(75, 56, 2, 2, 'black'); s.limb((79, 50), (86, 40), 1.4, 1.4, 'brown')
    if cls == 'cleric': s.shape([(hx - 8, 23), (hx - 7, 11), (hx, 3), (hx + 8, 11), (hx + 9, 23)], 'white', 5, lift=.06); s.ink([(hx - 8, 21.5), (hx + 9, 21.5)], '#f8d458', 2); s.shape([(hx, 8), (hx + 3, 13), (hx, 18), (hx - 3, 13)], 'red', 2, lift=.15)
    if cls == 'druid':
        for d in (-1, 1): s.ink([(hx + d * 5, 21), (hx + d * 9, 13), (hx + d * 8, 4)], '#b88048', 2.2); s.ink([(hx + d * 9, 13), (hx + d * 15, 8)], '#b88048', 1.8)
        s.ink([(hx - 9, 24), (hx + 9, 23)], '#429038', 2.6); s.dot(hx - 4, 22, '#c8e884', 2, 2); s.dot(hx + 3, 22, '#c8e884', 2, 2)
    if cls in ('wizard', 'summoner'):
        hat = 'blue' if cls == 'wizard' else 'purple'
        s.shape([(hx - 7, 21), (hx - 2, 10), (hx + 7, 2), (hx + 15, 3), (hx + 11, 9), (hx + 11, 21)], hat, 5, folds=(hx + 4, 34, 12, .8)); s.shape([(hx - 17, 24), (hx - 7, 18), (hx + 10, 18), (hx + 18, 23), (hx + 9, 25), (hx - 6, 25)], hat, 3, lift=.05); s.ink([(hx - 8, 19), (hx + 11, 19)], '#f8d458' if cls == 'wizard' else '#84f0d0', 2)
        if cls == 'wizard': s.shape([(hx - 8, 36), (hx + 5, 36), (hx + 3, 45), (hx - 3, 54), (hx - 7, 45)], 'white', 4, folds=(hx - 1, 18, 26, .7))
    if cls == 'warlock':
        for d in (-1, 1): s.shape([(hx + d * 4, 21), (hx + d * 10, 19), (hx + d * 13, 11), (hx + d * 8, 4), (hx + d * 8, 12)], 'red', 2.5)
        s.shape([(hx - 9, 41), (hx - 15, 30), (hx - 4, 40), (hx + 6, 40), (hx + 17, 27), (hx + 12, 44)], 'red', 3, lift=-.05); s.dot(hx - 6.5, hy, '#ff4030', 2, 3, glow=True); s.dot(hx - .5, hy, '#ff4030', 2, 3, glow=True)
    if cls == 'summoner': s.ink([(68, 45), (65, 53), (69, 59), (65, 68)], '#84f0d0', 1.6, glow=True)  # the seam, stitched down the robe
    if cls == 'tinker': s.ink([(hx - 10, 24), (hx + 10, 23)], '#3a1e14', 2.4); s.ell(hx - 6, 23.5, 3.6, 3.6, 'brass'); s.ell(hx + 1.5, 23.5, 3.6, 3.6, 'brass'); s.dot(hx - 7, 22.5, '#84f0d0', 2, 2, glow=True); s.dot(hx + .5, 22.5, '#84f0d0', 2, 2, glow=True)
    # near arm, ending where the weapon is gripped
    gx, gy = GRIP[pose if pose != 'down' else 'stand']
    ex, ey = (55, 49) if atk else (56, 53)
    sleeve = skin if bare else (('iron' if cls == 'fighter' else 'white') if metal else out)
    s.limb((61 + lean, 45), (ex, ey), 4, 3.4, sleeve, lift=.05); s.limb((ex, ey), (gx + 2, gy), 3.3, 2.6, sleeve if not robe else out, lift=.05); s.ell(gx, gy, 2.9, 2.9, skin, lift=.1)
    return s.image(40)


def spirit():
    """The Summoner's bound spirit, on the hero's frame: it hovers up in front."""
    s = Sprite(*HERO)
    s.shape([(20, 21), (23, 12), (30, 8), (37, 12), (40, 21), (39, 30), (43, 38), (36, 35), (33, 43), (29, 35), (22, 39), (22, 30)], 'ghost', 8, curve=True, lift=.1)
    for x in (24.5, 31.5): s.flatshape([(x, 17), (x + 4, 18), (x + 3, 22), (x + .5, 21.5)], '#062430'); s.dot(x + 1, 19, '#fff0c0', 1.4, 1.4, glow=True)
    s.flatshape([(26, 26), (34, 26), (32, 30), (28, 30)], '#062430')
    for a, b in (((21, 24), (13, 27)), ((39, 23), (46, 19))): s.limb(a, b, 2.4, 1.2, 'ghost', lift=.1)
    return s.image(20)


def called(size):
    """A spirit called by spell, standing on the ground in front of the hero."""
    k = dict(small=.62, medium=.8, large=1, huge=1.22, mighty=1.42)[size]
    s = Sprite(*HERO)
    P = lambda pts: [(27 + x * k, 73 - y * k) for x, y in pts]
    big, vast = k >= 1, k > 1.2
    for d in (-1, 1):
        if big: s.shape(P([(d * 6, 40), (d * 12, 45), (d * 13, 54), (d * 8, 49), (d * 3, 44)]), 'bone', 3)
        s.limb(P([(d * 9, 28)])[0], P([(d * 17, 14)])[0], 4 * k, 3 * k, 'blue', lift=.06)
        if big:
            for i in (-1, 0, 1): s.shape(P([(d * 17 + i * 2.6 - 1.4, 13), (d * 17 + i * 2.6 + 1.4, 13), (d * 17 + i * 3, 6)]), 'bone', 1.5)
    s.shape(P([(-11, 0), (-13, 16), (-11, 32), (-6, 42), (0, 45), (6, 42), (11, 32), (13, 16), (11, 0), (6, 4), (2, 0), (-2, 5), (-6, 0)]), 'blue', 10 * k, folds=(27, 40, 26, .8), lift=.08)
    if vast: s.shape(P([(-7, 41), (-8, 50), (-4, 45), (0, 53), (4, 45), (8, 50), (7, 41)]), 'brass', 2.5, lift=.1)
    for x in (-6, 2): s.flatshape(P([(x, 34), (x + 4.5, 32), (x + 4, 28.5), (x + .5, 29)]), '#ffe894')
    s.flatshape(P([(-5, 24), (5, 24), (3, 19), (-3, 19)]), '#0a1440')
    if big: [s.flatshape(P([(x, 24), (x + 2.4, 24), (x + 1.2, 21)]), '#fffdf0') for x in (-4, -.8, 2)]
    return s.image(28)


# ── Sea monsters: 128 x 112, facing right, cut off at the waterline ─────────
SEA = (128, 112)
WATER = 98


def tube(s, pts, r1, r2, mat, n=26, **k):
    """A tapering arm or neck along a smooth open curve."""
    p = np.array(pts, float); p = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
    out = [0.5 * (2 * p[i] + (p[i + 1] - p[i - 1]) * t + (2 * p[i - 1] - 5 * p[i] + 4 * p[i + 1] - p[i + 2]) * t ** 2 + (3 * p[i] - p[i - 1] - 3 * p[i + 1] + p[i + 2]) * t ** 3)
           for i in range(1, len(p) - 2) for t in np.arange(n) / n]
    out = np.array(out + [p[-2]]); d = np.gradient(out, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-6
    side = np.stack([-d[:, 1], d[:, 0]], 1) * np.linspace(r1, r2, len(out))[:, None]
    s.shape(np.vstack([out + side, (out - side)[::-1]]), mat, max(r1, r2), **k)
    return out


def eye(s, x, y, r=2.4, colour='#ffd23c'):
    s.ell(x, y, r + 1.3, r + 1, 'black'); s.flatshape([(x - r, y), (x, y - r * .8), (x + r, y), (x, y + r * .8)], colour, curve=True); s.dot(x - .6, y - r * .8, '#0a0610', 1.4, r * 1.6)


def teeth(s, pts, size=4, down=True):
    for (x, y) in pts: s.flatshape([(x - size * .42, y), (x + size * .42, y), (x, y + (size if down else -size))], '#fffdf0')


def foam(s):
    """Hide whatever is under the water behind a ragged line of spray."""
    under = s.yy > WATER + 1.6 * np.sin(s.xx / 5) + 1.1 * np.sin(s.xx / 2.1)
    s.a &= ~under
    near = s.a & (s.yy > WATER - 5 + 1.5 * np.sin(s.xx / 3))
    s.rgb[near] = s.rgb[near] * .35 + rgb('#bfe4ec') * .65
    return s


def octopus(s):
    for pts, r in (([(40, 104), (18, 84), (10, 56), (22, 40), (31, 50)], 7), ([(56, 104), (36, 74), (38, 34), (52, 20), (60, 32)], 6)): tube(s, pts, r, 1.4, 'red', lift=-.24)
    s.shape([(44, 104), (38, 82), (42, 58), (58, 42), (78, 42), (93, 58), (95, 82), (88, 104)], 'red', 20, curve=True)
    for x, y, r in ((58, 56, 3), (70, 50, 2.2), (52, 70, 2.4), (80, 56, 2)): s.ell(x, y, r, r * .8, 'pink', line=False, lift=-.05)
    s.shape([(60, 74), (74, 78), (92, 72), (92, 67), (74, 71), (62, 68)], 'red', 4, lift=-.2)
    eye(s, 70, 78, 3.4); eye(s, 87, 76, 3)
    for pts, r in (([(84, 106), (104, 92), (116, 66), (108, 44), (97, 50)], 8), ([(66, 108), (82, 96), (100, 98), (118, 88), (123, 74)], 7), ([(44, 108), (28, 98), (22, 82), (30, 72)], 6)):
        path = tube(s, pts, r, 1.4, 'red', lift=.04)
        for q in path[8::9]: s.ell(q[0] + 1, q[1] + 1, 1.7, 1.4, 'pink', line=False, lift=.12)


def shark(s):
    s.shape([(4, 70), (12, 46), (18, 60), (26, 74), (16, 90)], 'iron', 4, lift=-.05)
    s.shape([(14, 80), (34, 62), (60, 52), (88, 46), (112, 50), (124, 60), (112, 68), (96, 74), (102, 84), (112, 88), (98, 98), (70, 104), (34, 98)], 'iron', 16, curve=True)
    s.shape([(48, 56), (54, 34), (62, 22), (70, 36), (74, 52)], 'iron', 5, lift=-.02)
    s.shape([(40, 90), (62, 84), (90, 84), (108, 89), (96, 97), (66, 104), (40, 100)], 'white', 9, curve=True, lift=-.08)
    s.flatshape([(118, 65), (98, 70), (90, 78), (98, 88), (110, 89), (100, 81), (104, 74)], '#5a0a1c')
    teeth(s, [(116, 65.5), (111, 67), (106, 69), (101, 71.5), (97, 75)], 5); teeth(s, [(108, 88.5), (103, 86), (99, 83)], 4.4, False)
    for i in range(4): s.ink([(74 - i * 5, 66), (71 - i * 5, 74), (73 - i * 5, 82)], '#0e1018', 1.1)
    s.ink([(84, 50), (90, 58)], '#dce8f0', 1); s.ink([(80, 53), (86, 60)], '#dce8f0', 1)
    eye(s, 101, 60, 2)
    s.shape([(58, 88), (46, 108), (72, 100), (74, 90)], 'iron', 4)


def fishman(s):
    s.ink([(98, 108), (112, 8)], '#6e4014', 2.6); s.shape([(109, 14), (108, 6), (114, -4), (117, 7), (115, 15)], 'iron', 2.5)
    s.shape([(60, 34), (44, 20), (38, 38), (32, 36), (36, 54), (30, 58), (44, 72)], 'teal', 3, lift=-.1)
    s.shape([(40, 108), (38, 76), (50, 58), (70, 56), (86, 66), (88, 84), (84, 108)], 'teal', 14, curve=True)
    s.shape([(56, 108), (56, 82), (68, 70), (80, 80), (80, 108)], 'bone', 9, curve=True, lift=-.14)
    for y in (82, 90): s.ink([(59, y), (68, y + 2), (78, y)], '#74605c', 1)
    s.limb((48, 70), (36, 92), 7, 5, 'teal'); s.limb((84, 72), (101, 84), 7, 5, 'teal', lift=.03); s.limb((101, 84), (106, 68), 5, 4.5, 'teal', lift=.06)
    for d in (-3, 0, 3): s.shape([(107, 66 + d - 1.4), (107, 66 + d + 1.4), (113, 65 + d)], 'bone', 1.4)
    s.shape([(48, 56), (46, 38), (58, 26), (76, 28), (94, 40), (96, 46), (80, 50), (92, 56), (76, 64), (58, 64)], 'teal', 11, curve=True, lift=.04)
    s.flatshape([(95, 46), (76, 49), (70, 54), (78, 57), (91, 56), (82, 52)], '#3a0818')
    teeth(s, [(92, 46.5), (87, 47.5), (82, 48.5), (77, 49.5)], 4); teeth(s, [(88, 56), (83, 55.5), (78, 56)], 3.6, False)
    eye(s, 76, 39, 3, '#ff5a3c')
    for i in range(3): s.ink([(58 - i * 3, 46), (56 - i * 3, 54)], '#04242a', 1.1)


def plesiosaur(s):
    s.shape([(2, 104), (8, 86), (30, 76), (56, 78), (76, 92), (80, 106)], 'green', 14, curve=True)
    tube(s, [(56, 100), (70, 80), (66, 52), (62, 28), (78, 14), (92, 16)], 13, 6, 'green')
    tube(s, [(66, 100), (77, 80), (73, 54), (69, 31), (80, 20)], 4, 2, 'bone', line=False, lift=-.1)
    s.shape([(80, 10), (92, 4), (108, 10), (122, 20), (120, 24), (104, 24), (118, 32), (104, 34), (88, 28), (80, 20)], 'green', 8, curve=True, lift=.05)
    s.flatshape([(120, 23.5), (102, 23), (96, 26), (104, 30), (116, 31.5), (106, 27)], '#5a0a1c')
    teeth(s, [(117, 23), (112, 23), (107, 23), (102, 23)], 4.4); teeth(s, [(113, 31), (108, 30.5), (103, 29.5)], 3.6, False)
    eye(s, 97, 13, 2.4)
    for x, y in ((16, 86), (28, 81), (42, 82), (59, 60), (56, 44)): s.ell(x, y, 3.4, 2.2, 'teal', line=False, lift=-.08)


def whale(s):
    s.shape([(2, 74), (0, 52), (12, 62), (24, 50), (24, 72), (16, 86)], 'black', 5, lift=.08)
    s.shape([(12, 86), (28, 66), (54, 50), (86, 46), (112, 56), (125, 70), (118, 78), (100, 80), (116, 88), (100, 100), (60, 106), (24, 100)], 'black', 18, curve=True, lift=.1)
    s.shape([(48, 56), (48, 30), (54, 10), (64, 28), (72, 50)], 'black', 6, lift=.1)
    s.shape([(46, 104), (62, 88), (84, 84), (112, 87), (102, 98), (72, 107)], 'white', 9, curve=True)
    s.flatshape([(90, 58), (98, 54), (107, 58), (103, 63), (94, 63)], '#f4f6fa', curve=True); s.shape([(26, 78), (40, 68), (52, 70), (44, 78), (32, 84)], 'grey', 5, curve=True, line=False)
    s.flatshape([(121, 76), (100, 78), (92, 82), (100, 87), (113, 88), (104, 82)], '#8c1a26')
    teeth(s, [(118, 76), (113, 77), (108, 78), (103, 79)], 4.2); teeth(s, [(110, 87.6), (105, 86.6), (100, 85.6)], 3.8, False)
    eye(s, 105, 68, 1.6, '#ff8c3c'); s.shape([(64, 88), (52, 108), (76, 106), (80, 92)], 'black', 5, lift=.1)


def elemental(s):
    s.shape([(18, 108), (28, 82), (36, 58), (48, 34), (62, 14), (74, 6), (84, 16), (80, 26), (92, 42), (98, 64), (104, 86), (116, 108)], 'blue', 22, curve=True, folds=(66, -10, 26, 1.6), lift=.06)
    tube(s, [(40, 66), (22, 58), (12, 38), (20, 24)], 10, 6, 'blue', lift=.04); tube(s, [(90, 62), (108, 64), (119, 48), (116, 32)], 11, 7, 'blue', lift=.08)
    for x, y in ((20, 22), (116, 29)): s.ell(x, y, 8, 7, 'blue', lift=.14); s.ell(x - 1, y - 4, 5, 2.4, 'white', line=False)
    s.shape([(58, 20), (68, 4), (82, 6), (88, 16), (78, 14), (70, 20)], 'white', 4, curve=True, lift=-.05)
    for x in (62, 80): s.flatshape([(x - 5, 36), (x + 4, 39), (x + 3, 45), (x - 3, 44)], '#eaffff')
    s.flatshape([(62, 56), (72, 53), (84, 56), (80, 68), (72, 72), (65, 67)], '#0a1440', curve=True)
    for pts in ([(44, 100), (50, 80), (46, 66)], [(88, 102), (86, 86), (92, 74)], [(68, 104), (70, 90)]): s.ink(pts, '#c4e4ff', 1.6)


def turtle(s):
    s.shape([(0, 108), (2, 78), (18, 50), (46, 34), (72, 40), (88, 62), (92, 108)], 'brown', 22, curve=True, lift=-.02)
    for x, y, r in ((22, 74, 11), (44, 56, 12), (66, 66, 11), (40, 86, 12), (66, 92, 11)): s.shape([(x - r, y), (x - r * .5, y - r * .8), (x + r * .5, y - r * .8), (x + r, y), (x + r * .5, y + r * .8), (x - r * .5, y + r * .8)], 'green', 6, lift=-.06)
    for x, y in ((14, 54), (32, 38), (52, 30), (72, 38)): s.shape([(x - 5, y + 8), (x - 1, y - 10), (x + 6, y + 6)], 'bone', 3)
    tube(s, [(78, 94), (92, 78), (100, 66)], 14, 11, 'teal')
    s.shape([(88, 58), (94, 44), (108, 42), (122, 54), (127, 66), (121, 70), (106, 69), (118, 79), (102, 82), (90, 74)], 'teal', 11, curve=True, lift=.05)
    s.flatshape([(124, 69), (104, 68), (98, 72), (104, 78), (116, 78.5), (107, 73)], '#e85a1c'); s.flatshape([(118, 69), (105, 69.5), (102, 72), (107, 73)], '#ffd070')
    teeth(s, [(121, 68), (115, 68), (109, 68)], 5); eye(s, 107, 55, 3)
    for a, b in (((92, 48), (78, 36)), ((100, 43), (92, 28))): s.limb(a, b, 3.4, 1, 'bone')


def seamonster(kind):
    s = Sprite(*SEA)
    dict(octopus=octopus, shark=shark, fishman=fishman, plesiosaur=plesiosaur, whale=whale, elemental=elemental, turtle=turtle)[kind](s)
    s.lamp(128, 60, '#ffb84a', .5, 120, 24)  # the lamp on the deck
    return foam(s).image(40)


# ── Land monsters: the same frame, standing on its bottom edge ──────────────
def beast_legs(s, mat, legs, r=6, claw='bone'):
    for x, top, foot, far in legs:
        s.limb((x, top), (foot, 101), r, r * .62, mat, lift=-.16 if far else .02); s.ell(foot + 3, 105, r * 1.05, r * .55, mat, lift=-.16 if far else .02)
        if claw:
            for d in (2, 5, 8): s.shape([(foot + d, 104), (foot + d + 2, 104), (foot + d + 3, 109)], claw, 1.2)


def wolf(s):
    tube(s, [(22, 60), (10, 66), (4, 82), (8, 94)], 7, 2.5, 'grey', lift=-.08)
    beast_legs(s, 'grey', ((34, 72, 28, 1), (84, 74, 92, 1)))
    s.shape([(16, 66), (24, 50), (48, 48), (72, 42), (92, 46), (96, 66), (84, 80), (56, 80), (30, 82)], 'grey', 15, curve=True)
    for x, y in ((62, 42), (70, 37), (79, 35), (87, 36)): s.shape([(x - 5, y + 10), (x - 3, y - 6), (x + 7, y + 8)], 'grey', 3, lift=-.1)
    beast_legs(s, 'grey', ((26, 72, 18, 0), (78, 74, 80, 0)))
    s.shape([(80, 60), (82, 40), (94, 32), (106, 36), (122, 46), (121, 52), (108, 54), (116, 60), (104, 64), (92, 66)], 'grey', 9, curve=True, lift=.05)
    s.flatshape([(121, 51), (106, 52), (100, 55), (105, 60), (114, 60)], '#5a0a1c'); teeth(s, [(118, 51.5), (113, 52), (108, 52.5)], 4.5); teeth(s, [(112, 60), (107, 60)], 3.4, False)
    for x in (86, 95): s.shape([(x, 38), (x + 2, 20), (x + 9, 34)], 'grey', 3, lift=-.05)
    eye(s, 102, 43, 2, '#ffe23c'); s.ell(121, 46, 2.4, 2, 'black', line=False)


def bear(s, mat='brown', owl=False):
    beast_legs(s, mat, ((42, 82, 38, 1), (76, 82, 80, 1)), 10)
    s.shape([(26, 100), (22, 72), (32, 44), (52, 28), (74, 30), (88, 48), (90, 76), (82, 100)], mat, 24, curve=True)
    s.shape([(56, 96), (54, 70), (64, 54), (80, 58), (84, 78), (78, 98)], 'blond' if owl else mat, 12, curve=True, lift=-.02 if owl else .1, line=False)
    beast_legs(s, mat, ((38, 88, 34, 0), (72, 90, 74, 0)), 10)
    for a, b, far in (((78, 50), (106, 36), 1), ((66, 56), (100, 64), 0)):
        s.limb(a, b, 10, 8, mat, lift=-.08 if far else .06)
        for d in (-6, -1, 4): s.shape([(b[0] + 5, b[1] + d - 1.6), (b[0] + 5, b[1] + d + 1.8), (b[0] + 15, b[1] + d + 2)], 'bone', 1.8)
    s.ell(64, 24, 18, 15, mat, lift=.05)
    if owl:
        for x in (50, 74): s.shape([(x - 4, 16), (x + (-6 if x < 60 else 8), -1), (x + 7, 12)], mat, 3)
        for x in (60, 76): s.ell(x, 22, 7, 7, 'blond', lift=.05); eye(s, x, 22, 3.6, '#ff9a2c')
        s.shape([(64, 26), (74, 26), (80, 34), (70, 40)], 'orange', 3, lift=.1)
        for x, y in ((38, 60), (34, 74), (42, 84), (48, 48)): s.ink([(x, y), (x + 4, y + 5), (x + 8, y)], '#3a1e14', 1.3)
    else:
        for x in (50, 74): s.ell(x, 12, 5, 5, mat)
        s.shape([(68, 22), (84, 22), (90, 28), (84, 36), (70, 38)], mat, 6, curve=True, lift=.12); s.ell(89, 25, 3, 2.4, 'black', line=False)
        s.flatshape([(88, 31), (74, 30), (72, 37), (82, 40)], '#5a0a1c'); teeth(s, [(85, 31), (80, 31), (76, 31)], 4.4); eye(s, 68, 20, 1.8, '#ffe23c')


def owlbear(s): bear(s, 'brown', True)


def spider(s):
    for x0, x1, x2, up in ((50, 20, 6, 34), (56, 34, 22, 22), (66, 88, 104, 22), (72, 104, 122, 34)): s.limb((x0, 66), (x1, up), 4.5, 3.2, 'black', lift=.06); s.limb((x1, up), (x2, 106), 3.2, 1.2, 'black', lift=.06)
    s.ell(36, 60, 28, 25, 'black', lift=.12)
    for pts in ([(28, 44), (36, 52), (44, 44)], [(26, 56), (36, 64), (46, 56)], [(28, 70), (36, 76), (44, 70)]): s.ink(pts, '#c03430', 2.6)
    s.ell(72, 68, 18, 14, 'black', lift=.16)
    for x0, x1, x2, up in ((60, 40, 32, 46), (68, 58, 52, 40), (76, 94, 92, 40), (82, 112, 112, 50)): s.limb((x0, 76), (x1, up), 5, 3.6, 'black', lift=.2); s.limb((x1, up), (x2, 108), 3.6, 1.2, 'black', lift=.2)
    for x, y, r in ((80, 62, 3), (87, 64, 2.4), (75, 58, 1.8), (83, 56, 1.8), (81, 70, 1.6), (88, 70, 1.4)): s.ell(x, y, r + .6, r + .6, 'red', lift=.4)
    for x in (78, 87): s.shape([(x - 3, 77), (x + 3, 77), (x + 2, 92)], 'bone', 2.4)


def rat(s):
    tube(s, [(26, 88), (10, 84), (2, 96), (14, 104)], 3.4, 1, 'pink')
    beast_legs(s, 'brown', ((44, 88, 40, 1), (80, 88, 84, 1)), 4)
    s.shape([(20, 96), (22, 74), (40, 60), (64, 60), (84, 68), (92, 84), (80, 98), (44, 102)], 'brown', 18, curve=True)
    s.shape([(78, 88), (80, 68), (94, 64), (112, 76), (122, 86), (110, 92), (92, 94)], 'brown', 9, curve=True, lift=.05)
    beast_legs(s, 'brown', ((36, 92, 32, 0), (76, 92, 78, 0)), 4.4)
    for x, y in ((84, 62), (94, 60)): s.ell(x, y, 7, 7, 'pink')
    eye(s, 101, 74, 1.8, '#ff4030'); s.ell(121, 85, 2.6, 2.2, 'pink'); teeth(s, [(115, 90), (112, 90.6)], 6)
    for d in (-3, 1, 5): s.ink([(114, 84), (127, 82 + d)], '#e8ecec', .7)


def boar(s):
    beast_legs(s, 'brown', ((36, 82, 34, 1), (80, 82, 82, 1)), 7, None)
    s.shape([(10, 84), (14, 58), (36, 44), (64, 38), (90, 46), (98, 72), (84, 92), (44, 94), (20, 94)], 'brown', 20, curve=True, lift=-.04)
    for i in range(9): x = 30 + i * 7; y = 46 - 9 * np.sin(i / 8 * np.pi); s.shape([(x - 4, y + 6), (x - 3, y - 9), (x + 5, y + 5)], 'black', 2, lift=.1)
    beast_legs(s, 'brown', ((28, 84, 24, 0), (72, 86, 72, 0)), 7.4, None)
    s.shape([(76, 78), (80, 54), (96, 50), (112, 66), (124, 76), (122, 88), (106, 92), (88, 92)], 'brown', 12, curve=True, lift=.04)
    s.ell(121, 81, 5, 7, 'pink'); [s.dot(x, 79, '#340a28', 1.6, 3) for x in (118.6, 121.6)]
    s.shape([(82, 56), (78, 40), (94, 50)], 'brown', 3); eye(s, 98, 66, 2, '#ff4030')
    for x in (104, 113): s.shape([(x, 90), (x + 6, 90), (x + 9, 74), (x + 11, 68), (x + 5, 78)], 'bone', 2.4, lift=.1)


def scorpion(s):
    path = tube(s, [(30, 84), (10, 70), (8, 40), (28, 18), (52, 16)], 10, 6, 'red', lift=-.1)
    for q in path[10::14]: s.ell(q[0], q[1], 8.4, 8, 'red', lift=-.02)
    s.ell(57, 17, 9, 8, 'red', lift=.05); s.shape([(62, 12), (78, 20), (80, 34), (72, 26), (60, 24)], 'bone', 3)
    for x0, x1, x2 in ((40, 26, 18), (54, 44, 38), (66, 62, 60), (76, 82, 86)): s.limb((x0, 84), (x1, 72), 4, 3, 'red', lift=-.08); s.limb((x1, 72), (x2, 107), 3, 1.2, 'red', lift=-.08)
    s.shape([(22, 92), (28, 76), (52, 70), (80, 74), (92, 84), (84, 98), (50, 102)], 'red', 13, curve=True)
    for x in (36, 48, 60, 72): s.ink([(x, 73), (x - 3, 86), (x, 99)], '#2a0614', 1.2)
    for (ax, ay), (bx, by) in (((82, 78), (98, 56)), ((84, 92), (106, 86))):
        s.limb((ax, ay), (bx, by), 5, 5, 'red', lift=.05); s.shape([(bx - 4, by + 8), (bx - 5, by - 8), (bx + 8, by - 15), (bx + 21, by - 11), (bx + 9, by - 4), (bx + 20, by + 3), (bx + 8, by + 10)], 'red', 6, curve=True, lift=.1)
    for x in (82, 88): s.dot(x, 82, '#ffd23c', 2.4, 2.4, glow=True)


def triceratops(s):
    tube(s, [(26, 72), (10, 82), (1, 98)], 11, 2, 'green', lift=-.06)
    beast_legs(s, 'green', ((38, 84, 38, 1), (74, 84, 76, 1)), 9)
    s.shape([(10, 82), (18, 54), (44, 38), (72, 42), (86, 60), (84, 86), (54, 96), (24, 96)], 'green', 24, curve=True)
    beast_legs(s, 'green', ((28, 86, 26, 0), (68, 88, 66, 0)), 10)
    s.shape([(72, 82), (62, 58), (66, 32), (82, 20), (96, 28), (100, 52), (94, 78)], 'orange', 10, curve=True, lift=-.08)
    for x, y in ((63, 58), (62, 44), (68, 30), (80, 20), (93, 24)): s.ell(x, y, 3.4, 3.4, 'bone')
    s.shape([(82, 76), (84, 54), (98, 48), (114, 60), (126, 76), (118, 86), (100, 90)], 'green', 11, curve=True, lift=.05)
    s.shape([(118, 72), (127, 76), (124, 90), (114, 86)], 'bone', 4)
    for x, y, tx, ty in ((94, 52, 116, 22), (102, 54, 127, 32)): s.shape([(x - 4, y + 3), (tx, ty), (x + 5, y + 6)], 'bone', 3.4, lift=.06)
    s.shape([(111, 62), (119, 50), (119, 68)], 'bone', 2.6); eye(s, 101, 66, 2.2)


def rex(s):
    tube(s, [(40, 62), (18, 62), (4, 48), (0, 32)], 15, 2, 'green', lift=-.05)
    s.limb((58, 74), (68, 90), 11, 7, 'green', lift=-.14); s.limb((68, 90), (62, 104), 6, 5, 'green', lift=-.14); s.ell(68, 106, 9, 4, 'green', lift=-.14)
    s.shape([(24, 70), (34, 50), (58, 38), (76, 30), (88, 42), (84, 62), (66, 80), (40, 84)], 'green', 19, curve=True)
    s.shape([(46, 82), (66, 74), (80, 56), (86, 46), (87, 60), (72, 80)], 'bone', 6, curve=True, line=False, lift=-.12)
    s.limb((46, 72), (38, 90), 14, 8, 'green', lift=.04); s.limb((38, 90), (42, 104), 7, 5, 'green', lift=.04); s.ell(48, 106, 11, 4.4, 'green', lift=.04)
    for x in (52, 56, 60): s.shape([(x - 2, 104), (x + 2, 104), (x + 3, 110)], 'bone', 1.4)
    s.limb((80, 62), (91, 68), 4, 3, 'green', lift=.08); [s.shape([(92, 67 + d), (92, 69 + d), (98, 71 + d)], 'bone', 1.2) for d in (-1, 2)]
    s.shape([(68, 44), (66, 22), (78, 8), (98, 6), (120, 14), (127, 26), (122, 32), (100, 32), (118, 42), (108, 48), (88, 48)], 'green', 12, curve=True, lift=.05)
    s.flatshape([(124, 31), (100, 30), (91, 34), (98, 41), (114, 43)], '#5a0a1c'); teeth(s, [(120, 31), (115, 31), (110, 31), (105, 31), (100, 31)], 6); teeth(s, [(112, 43), (107, 42.4), (102, 41.6)], 5, False)
    eye(s, 92, 17, 2.8, '#ff8c2c'); s.ink([(86, 11), (99, 13)], '#08201a', 2)
    for x, y in ((40, 54), (50, 50), (60, 46), (30, 62)): s.ink([(x, y), (x + 3, y + 9)], '#103e26', 2)


def dragon(s):
    s.shape([(46, 52), (30, 26), (6, 2), (12, 24), (2, 36), (16, 42), (14, 56), (30, 54), (40, 66)], 'red', 6, lift=-.16)
    tube(s, [(36, 82), (16, 86), (4, 100), (20, 107)], 11, 2, 'red', lift=-.05)
    beast_legs(s, 'red', ((44, 84, 44, 1), (76, 84, 80, 1)), 8)
    s.shape([(20, 88), (28, 64), (52, 54), (76, 54), (88, 70), (82, 90), (50, 98)], 'red', 19, curve=True)
    s.shape([(46, 94), (66, 86), (82, 68), (90, 76), (80, 94), (60, 99)], 'orange', 7, curve=True, line=False, lift=-.04)
    beast_legs(s, 'red', ((36, 86, 32, 0), (70, 88, 70, 0)), 9)
    tube(s, [(72, 74), (90, 60), (86, 38), (96, 22)], 14, 9, 'red', lift=.03)
    s.shape([(60, 58), (54, 26), (38, -2), (64, 8), (78, 4), (78, 22), (88, 30), (76, 44), (74, 60)], 'red', 6, lift=-.03)
    for a in ((40, 2), (76, 8), (84, 31)): s.ink([(64, 56), a], '#560d1e', 2)
    s.shape([(86, 28), (88, 12), (100, 8), (116, 16), (127, 26), (122, 31), (108, 31), (118, 39), (104, 42), (92, 38)], 'red', 9, curve=True, lift=.07)
    s.flatshape([(124, 30), (104, 29), (98, 33), (104, 38), (114, 39)], '#ffb030'); teeth(s, [(120, 30), (115, 30), (110, 30)], 4.6)
    for p in ([(90, 14), (76, -1), (97, 9)], [(98, 9), (90, -4), (105, 9)]): s.shape(p, 'bone', 2.6)
    eye(s, 104, 19, 2.4)


def landmonster(kind):
    s = Sprite(*SEA)
    dict(wolf=wolf, bear=bear, owlbear=owlbear, spider=spider, rat=rat, boar=boar, scorpion=scorpion, triceratops=triceratops, rex=rex, dragon=dragon)[kind](s)
    s.lamp(128, 40, '#c8d4ff', .35, 130, 26)
    return s.image(40)


def ocean():
    """Night water, a drowned skyline far off, and the salvage barge the party stands on."""
    W, H, F = 420, 176, 84
    img, x, y, rng = sky(W, H, F, [0, 34, 64, 84], ('#070a1c', '#141c42', '#2c3c66', '#5a6484'), 47, 90)
    img = glow(img, x, y, 96, 26, 74, (90, 100, 140))
    s = Sprite(W, H); s.ell(96, 26, 11, 11, 'white', line=False, lift=.1)
    bx = 168
    while bx < 420:  # towers standing in the sea
        w, h = int(rng.integers(8, 19)), int(rng.integers(10, 40)); lean = rng.uniform(-4, 4)
        s.flatshape([(bx, F + 2), (bx + lean, F - h), (bx + w * .6 + lean, F - h + rng.uniform(-6, 5)), (bx + w + lean, F - h + 5), (bx + w, F + 2)], '#1b2342'); bx += w + int(rng.integers(2, 22))
    for q, r in ((210, 72), (301, 66), (382, 70)): s.dot(q, r, '#ffcf70', 1.4, 1.4, glow=True)
    n = noise(rng, (H, W), (1.2, 10)); depth = np.clip((y - F) / 90, 0, 1)
    water = np.stack([18 + 8 * depth, 40 - 4 * depth, 74 - 14 * depth], -1) * (.6 + .85 * n)[..., None]
    crest = (np.sin(np.maximum(y - F, 0) ** .8 * 1.9 + n * 7 + x / 40) > .87) & (y > F + 3); water[crest] += np.array([40, 62, 74]) * (1 - .4 * depth[crest])[..., None]
    water += (np.exp(-((x - 96) / (8 + (y - F) * .28)) ** 2) * (np.sin(y * 2.1 + n * 8) > .1))[..., None] * np.array([84, 92, 108])
    img = np.where((y >= F)[..., None], water, img)
    # the barge
    s.shape([(196, 128), (424, 124), (424, 180), (214, 180)], 'brown', 7, lift=-.16)
    for yy in np.linspace(133, 172, 6): s.ink([(200 + (yy - 128) * .35, yy), (424, yy - 3)], '#1c0e0c', 1)
    for _ in range(22): a, b = rng.uniform(214, 412), rng.integers(0, 5); s.ink([(a, 134 + b * 7.6), (a + 1, 140 + b * 7.6)], '#1c0e0c', .9)
    s.shape([(192, 124), (424, 120), (424, 127), (194, 132)], 'iron', 3, lift=-.08)
    for q in (214, 262, 330, 396): s.ell(q, 132, 8, 8, 'black', lift=.06); s.ell(q, 132, 3.6, 3.6, 'iron', lift=-.2)  # tyres along the side
    s.limb((404, 126), (404, 56), 2, 1.6, 'brown'); s.limb((404, 60), (392, 58), 1.4, 1.2, 'iron'); s.ell(391, 65, 5, 6, 'orange', lift=.3); s.flatshape([(388, 63), (394, 63), (394, 68), (388, 68)], '#fff4c0')
    img = over(img, s); img = glow(img, x, y, 391, 65, 92, (120, 74, 26))
    return dithered(img, 96)


GRIP = dict(stand=(48, 51), attack=(42, 47))


# ── Weapons, drawn on the hero's frame. u runs up the blade, v across it. ───
def weapon(s, wid, x, y, deg, shield=True):
    a = np.radians(deg)
    P = lambda *uv: [(x + u * np.sin(a) + v * np.cos(a), y - u * np.cos(a) + v * np.sin(a)) for u, v in uv]
    def rod(u0, u1, r, mat): s.limb(*P((u0, 0), (u1, 0)), r, r, mat, round_=2)
    def blade(n, w, mat='iron'): s.shape(P((3, -w), (n - w * 2, -w), (n, 0), (n - w * 2, w), (3, w)), mat, w + .6, lift=.16); s.ink(P((5, 0), (n - w * 2.4, 0)), '#ffffff', .8)
    def guard(w, mat='brass'): s.limb(*P((3, -w), (3, w)), 1.6, 1.6, mat); rod(-5, 2, 1.5, 'brown'); s.ell(*P((-6, 0))[0], 2, 2, mat)
    if wid == 'greatsword': blade(42, 3.6); guard(8)
    elif wid == 'longsword': blade(32, 2.6); guard(6)
    elif wid == 'shortsword': blade(22, 2.3); guard(5)
    elif wid == 'dagger': blade(15, 2); guard(4, 'red')
    elif wid == 'rapier': s.limb(*P((2, 0), (34, 0)), 1.5, .8, 'iron', lift=.2); s.ell(*P((3, 0))[0], 4, 4, 'brass'); rod(-5, 1, 1.4, 'black')
    elif wid == 'scimitar': s.shape(P((3, -2), (14, -1), (25, -8), (31, -15), (28, -3), (17, 5), (3, 2)), 'iron', 3, lift=.16); guard(5)
    elif wid in ('greataxe', 'handaxe'):
        n = 36 if wid == 'greataxe' else 21
        rod(-9 if n > 30 else -5, n, 1.7, 'brown'); k = 1 if n > 30 else .7
        for d in ((-1, 1) if n > 30 else (-1,)): s.shape(P((n - 4, d * 1), (n + 3 * k, d * 11 * k), (n - 7 * k, d * 15 * k), (n - 17 * k, d * 11 * k), (n - 11 * k, d * 1)), 'iron', 4, lift=.12); s.ink(P((n + 2 * k, d * 11 * k), (n - 7 * k, d * 14 * k), (n - 16 * k, d * 11 * k)), '#ffffff', 1)
    elif wid == 'warhammer': rod(-7, 27, 1.8, 'brown'); s.shape(P((21, -9), (32, -9), (32, 9), (21, 9)), 'iron', 4, lift=.08); s.ink(P((21, -5), (32, -5)), '#dca02c', 1.5); s.ink(P((21, 5), (32, 5)), '#dca02c', 1.5)
    elif wid == 'mace':
        rod(-6, 22, 1.8, 'brown')
        for i in range(8): t = i * np.pi / 4; c0 = P((26, 0))[0]; s.limb(c0, (c0[0] + 9 * np.cos(t), c0[1] + 9 * np.sin(t)), 2.2, .6, 'iron', lift=.1)
        s.ell(*P((26, 0))[0], 6, 6, 'iron', lift=.12)
    elif wid == 'club': s.limb(*P((-6, 0), (26, 0)), 1.8, 5, 'brown', lift=.06); [s.dot(*P((u, v))[0], '#dce8f0', 1.6, 1.6) for u, v in ((20, -3), (24, 2), (28, -2), (17, 2))]
    elif wid == 'sling': s.ink(P((0, 0), (9, -5), (19, -3)), '#b88048', 1.4); s.ink(P((0, 0), (9, 4), (19, 3)), '#b88048', 1.4); s.ell(*P((21, 0))[0], 5, 4, 'brown'); s.ell(*P((22, 0))[0], 3, 3, 'grey', lift=.2)
    elif wid == 'fists': s.ell(x, y, 4, 4, 'red', lift=.06); s.ink([(x - 3, y - 1), (x + 3, y - 1)], '#ffa868', 1)
    elif wid == 'spear': rod(-18, 34, 1.4, 'brown'); s.shape(P((33, -3.6), (46, 0), (33, 3.6), (30, 0)), 'iron', 3, lift=.18); s.shape(P((31, -2), (24, -6), (28, 0), (24, 5), (31, 2)), 'red', 2)
    elif wid == 'longbow':
        t = np.linspace(-1, 1, 15)
        arc = [(x - 6 * (1 - q * q) + 5 * abs(q) ** 3, y + 24 * q) for q in t]
        for p, q in zip(arc, arc[1:]): s.limb(p, q, 1.5, 1.5, 'brown', line=False, lift=.12)
        s.ink([arc[0], (x + 7, y), arc[-1]], '#ccd2de', .8); s.ink([(x + 7, y), (x - 17, y)], '#e0b47c', 1.2); s.flatshape([(x - 21, y), (x - 15, y - 2.6), (x - 15, y + 2.6)], '#dce8f0'); s.dot(x + 4, y - 2, '#c03430', 4, 4)
    elif wid == 'crossbow':
        s.limb((x + 7, y + 1), (x - 15, y - 1), 2.4, 1.8, 'brown'); s.ink([(x - 11, y - 12), (x - 14, y - 6), (x - 14, y + 4), (x - 11, y + 10)], '#98a6bc', 2.2)
        s.ink([(x - 11, y - 12), (x - 1, y - 1), (x - 11, y + 10)], '#ccd2de', .8); s.ink([(x, y - 2), (x - 20, y - 3)], '#dce8f0', 1.2)


WEAPONS = 'greataxe greatsword longsword handaxe scimitar warhammer mace club sling fists spear rapier shortsword dagger longbow crossbow'.split()
SKIN_GRIP = 2.6


def held(wid, pose):
    s = Sprite(*HERO)
    x, y = GRIP[pose]
    weapon(s, wid, x, y, -24 if pose == 'stand' else -108)
    if wid not in ('fists',): s.ell(x, y, SKIN_GRIP, SKIN_GRIP, 'brown', lift=.1)  # glove over the handle
    return s.image(24)


def icon(wid):
    """The weapon alone, centred in a 48 x 48 box."""
    s = Sprite(80, 80)
    if wid in ('longbow', 'crossbow'): s.turn = (-20, 44, 40, 0, 0)
    if wid == 'fists':
        s.shape([(42, 34), (56, 36), (56, 50), (42, 52)], 'red', 5); s.ell(35, 43, 11, 10, 'skin', lift=.06)
        for i in range(4): s.limb((27, 36 + i * 5), (34, 36 + i * 5), 2.8, 2.6, 'skin', lift=.1)
        s.limb((33, 51), (42, 47), 3, 3, 'skin', lift=.12); s.ink([(47, 35), (47, 51)], '#ffa868', 1.2)
    else: weapon(s, wid, 44 if wid in ('longbow', 'crossbow') else 30, 40 if wid in ('longbow', 'crossbow') else 50, 43)
    im = s.image(24)
    x0, y0, x1, y1 = im.getbbox()
    x, y = (x0 + x1) // 2 - 24, (y0 + y1) // 2 - 24
    return im.crop((x, y, x + 48, y + 48))


# ── The station: 420 x 176 ──────────────────────────────────────────────────
def dithered(img, colours):
    h, w = img.shape[:2]
    b = np.tile(BAYER, (h // 4 + 1, w // 4 + 1))[:h, :w, None]
    im = Image.fromarray(np.clip(img + b * 13, 0, 255).astype('uint8'))
    return im.quantize(colours, Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')


def platform():
    W, H, F = 420, 176, 118  # F = where the floor starts
    rng = np.random.default_rng(5)
    y, x = np.mgrid[0:H, 0:W].astype(float)
    stops = np.array([0, 40, 78, 104, 118]); cols = np.array([rgb(c) for c in ('#070a24', '#141a4c', '#3c2a6c', '#8c3c68', '#e07850')])
    img = np.stack([np.interp(y, stops, cols[:, i]) for i in range(3)], -1)
    for _ in range(90): img[rng.integers(0, 60), rng.integers(0, W)] = rng.choice([150, 220, 255])
    # moon and clouds
    mx, my = 318, 34
    d = np.hypot(x - mx, y - my)
    img += np.clip(1 - d / 80, 0, 1)[..., None] ** 2 * np.array([120, 120, 170])
    moon = d < 21
    crater = ndi.gaussian_filter(rng.random((H, W)), 3); crater = (crater - crater.min()) / np.ptp(crater)
    img[moon] = (np.array([250, 240, 206]) * (0.72 + 0.28 * np.clip(1.1 - (x - mx + y - my + 30) / 70, 0, 1) + 0.0)[..., None] - (crater > .56)[..., None] * 34)[moon]
    cloud = ndi.gaussian_filter(rng.random((H, W)), (2.2, 15)); cloud = (cloud - cloud.min()) / np.ptp(cloud)
    c = np.clip((cloud - .54) * 5, 0, 1) * np.clip((y - 14) / 30, 0, 1)
    img = img * (1 - c[..., None] * .62) + c[..., None] * .62 * np.array([92, 62, 124])
    # two rows of broken towers
    for base, col, lit, step in ((62, '#4a2c5e', .05, 17), (80, '#1e1638', .16, 24)):
        px = -4
        while px < W:
            bw, top = int(rng.integers(step - 7, step + 8)), int(base + rng.integers(-16, 15))
            edge = top + (rng.integers(0, 3, bw).cumsum() % 7 if rng.random() < .6 else np.zeros(bw, int))
            for i in range(bw):
                if 0 <= px + i < W: img[edge[i]:F, px + i] = rgb(col) * (1.16 if i < 2 else 1)
            for wy in range(top + 9, F - 4, 5):
                for wx in range(px + 3, px + bw - 3, 4):
                    if 0 <= wx < W - 1 and rng.random() < lit: img[wy:wy + 2, wx:wx + 2] = rgb('#f8b850' if rng.random() < .8 else '#78e0d0')
            px += bw + int(rng.integers(0, 4))
    haze = np.clip((y - 88) / 30, 0, 1) * (y < F)
    img = img * (1 - haze[..., None] * .42) + haze[..., None] * .42 * rgb('#b85a6c')

    # ironwork: posts, brackets, roof edge
    iron = Sprite(W, H)
    iron.shape([(-5, -6), (W + 5, -6), (W + 5, 9), (-5, 9)], 'black', 5)
    for i in range(0, W, 12): iron.shape([(i, 8), (i + 12, 8), (i + 9, 14), (i + 6, 17), (i + 3, 14)], 'black', 3, lift=.06)
    iron.ink([(0, 8.5), (W, 8.5)], '#6e4014', 1.2)
    for px in (22, 152, 282, 402):
        iron.limb((px, 0), (px, 122), 4.6, 4.6, 'iron', lift=-.1)
        for yy, r in ((26, 7), (92, 7), (117, 9)): iron.shape([(px - r, yy - 2), (px + r, yy - 2), (px + r - 1, yy + 3), (px - r + 1, yy + 3)], 'iron', 3, lift=-.02)
        for q in (-1, 1):
            t = np.linspace(0, np.pi / 2, 9); arc = [(px + q * (4 + 26 * np.sin(k)), 14 + 26 * np.cos(k) - 4) for k in t]
            for a, b in zip(arc, arc[1:]): iron.limb(a, b, 1.9, 1.9, 'iron', line=False, lift=-.14)
            iron.ell(px + q * 13, 19, 4, 4, 'iron', lift=-.2)
    # clock and hanging lamps
    iron.limb((217, 10), (217, 24), 1.2, 1.2, 'iron'); iron.ell(217, 35, 13, 13, 'brass', round_=4); iron.ell(217, 35, 10, 10, 'bone', lift=.16)
    for k in range(12): iron.dot(216.5 + 8 * np.cos(k * np.pi / 6), 34.5 + 8 * np.sin(k * np.pi / 6), '#38200e')
    iron.ink([(217, 35), (217, 28)], '#1c0e0c', 1.4); iron.ink([(217, 35), (221, 38)], '#1c0e0c', 1.4)
    lamps = [(87, 34), (347, 34)]
    for lx, ly in lamps:
        iron.limb((lx, 10), (lx, ly - 6), .9, .9, 'iron'); iron.shape([(lx - 8, ly), (lx - 3, ly - 7), (lx + 3, ly - 7), (lx + 8, ly)], 'iron', 3); iron.flatshape([(lx - 4, ly), (lx + 4, ly), (lx + 2, ly + 4), (lx - 2, ly + 4)], '#fff0b0')
    # bench, trunk, signal box
    for bx in (232,):
        for yy in (98, 103, 109): iron.limb((bx, yy), (bx + 32, yy), 1.7, 1.7, 'brown')
        for q in (3, 29): iron.limb((bx + q, 97), (bx + q, 121), 1.4, 1.4, 'iron')
    iron.shape([(180, 107), (202, 107), (202, 122), (180, 122)], 'brown', 4); iron.ink([(180, 112), (202, 112)], '#dca02c', 1.2); iron.dot(189, 111, '#f8d458', 4, 4)
    iron.shape([(184, 98), (198, 98), (199, 107), (183, 107)], 'red', 3, lift=-.1); iron.ink([(188, 98), (188, 107)], '#38200e', 1)

    # floor: slabs in perspective, with a yellow line and the lamps reflected in the wet
    fy = np.clip(y - F + 3, 1, None)
    depth = 150 / fy
    u, v = (x - W / 2) * depth / 24, depth * 1.7
    slab = (np.floor(u) * 7 + np.floor(v) * 13) % 5
    floor = np.array([62, 58, 92]) * (0.62 + 0.06 * slab + 0.42 * np.clip((y - F) / 58, 0, 1))[..., None]
    joint = (np.abs(u - np.round(u)) < .035 * np.clip(depth / 9, .5, 3)) | (np.abs(v - np.round(v)) < .05 * np.clip(depth / 9, .6, 3))
    floor = np.where(joint[..., None], floor * .56, floor)
    grit = rng.random((H, W)); floor = np.where((grit > .985)[..., None], floor * 1.4, floor); floor = np.where((grit < .02)[..., None], floor * .7, floor)
    warm = sum(np.exp(-((x - lx) / 26) ** 2) for lx, _ in lamps) * np.clip((y - F) / 16, 0, 1) * (0.72 + .28 * np.sin(y * 1.9 + np.sin(x / 5)))
    floor += warm[..., None] * np.array([96, 62, 26]) * .8
    floor += (np.exp(-((x - mx) / 20) ** 2) * .3 * (np.sin(y * 2.3) > .1))[..., None] * np.array([120, 120, 170])
    img = np.where((y >= F)[..., None], floor, img)
    img[F:F + 1], img[F + 1:F + 3] = rgb('#c8a050'), rgb('#7c5a34')
    img[F + 3] = rgb('#17132c')

    small = np.array(iron.image(48)).astype(float)
    m = small[..., 3:] / 255
    img = img * (1 - m) + small[..., :3] * m
    for lx, ly in lamps:  # soft cones of light
        dy = y - ly
        cone = np.clip(1 - np.abs(x - lx) / (6 + dy * .42 + 1e-6), 0, 1) * (dy > 2) * np.clip(1 - dy / 110, 0, 1)
        img += cone[..., None] * np.array([92, 66, 30]) + (np.clip(1 - np.hypot(x - lx, y - ly - 2) / 16, 0, 1) ** 2)[..., None] * np.array([150, 110, 50])
    return dithered(img, 96)


def express():
    s = Sprite(330, 128)
    s.shape([(-9, 14), (252, 14), (282, 20), (304, 42), (318, 78), (322, 104), (-9, 104)], 'teal', 14, lift=-.1)
    s.shape([(-9, 10), (246, 10), (262, 17), (-9, 17)], 'iron', 3); s.shape([(-9, 76), (317, 76), (320, 86), (-9, 86)], 'red', 4); s.ink([(-9, 75.5), (316, 75.5)], '#f8d458', 1.6); s.ink([(-9, 86.5), (320, 86.5)], '#f8d458', 1.6)
    for i in range(7):
        x = 6 + i * 35
        s.shape([(x - 2, 28), (x + 27, 28), (x + 27, 64), (x - 2, 64)], 'brass', 3); s.flatshape([(x, 30), (x + 25, 30), (x + 25, 62), (x, 62)], '#ffc850'); s.flatshape([(x, 30), (x + 25, 30), (x + 25, 40), (x, 40)], '#ffe894')
        if i % 3 != 1:  # the passengers are looking at you
            s.flatshape([(x + 4, 62), (x + 5, 52), (x + 9, 48), (x + 8, 41), (x + 13, 36), (x + 18, 41), (x + 17, 48), (x + 21, 52), (x + 22, 62)], '#1a1030', curve=True)
            s.dot(x + 11, 42, '#ff4030', 2, 2, glow=True); s.dot(x + 15, 42, '#ff4030', 2, 2, glow=True)
        s.ink([(x + 12.5, 29), (x + 12.5, 34)], '#a86c1c', 1.4)
    s.shape([(254, 30), (276, 30), (294, 60), (254, 60)], 'brass', 3); s.flatshape([(257, 32), (274, 32), (289, 58), (257, 58)], '#84f0d0'); s.flatshape([(257, 32), (274, 32), (278, 39), (257, 39)], '#ecfff0')
    s.shape([(286, 104), (322, 98), (329, 118), (270, 118)], 'iron', 5)
    for i in range(5): s.ink([(288 + i * 8, 102), (284 + i * 10, 117)], '#0e1018', 1.4)
    s.shape([(-9, 102), (290, 102), (284, 112), (-9, 112)], 'black', 4)
    for i in range(9): s.ell(12 + i * 32, 113, 11, 11, 'iron', round_=4); s.ell(12 + i * 32, 113, 4, 4, 'brass'); s.ink([(12 + i * 32, 113), (28 + i * 32, 109)], '#646f8a', 2)
    s.ell(309, 90, 9, 9, 'brass', round_=3); m = s.xx, s.yy; s.flatshape([(309 + 6.5 * np.cos(t), 90 + 6.5 * np.sin(t)) for t in np.linspace(0, 6.28, 24)], '#fffce0')
    s.lamp(312, 88, '#ffd870', .9, 60, z=14)
    return s.image(64)


# ── Hit effects: strips of four 64 x 64 frames ──────────────────────────────
BURST = dict(fire='orange', cold='blue', holy='blond', dark='purple', storm='white', venom='green', arcane='pink')


def effect(kind):
    strip = Image.new('RGBA', (256, 64))
    rng = np.random.default_rng(3)
    spots = [(rng.uniform(0, 6.28), rng.uniform(.5, 1), rng.uniform(.6, 1.3)) for _ in range(14)]
    for f in range(4):
        s = Sprite(64, 64)
        if kind == 'slash':
            for (x0, y0, x1, y1), late in (((58, 4, 6, 60), 0), ((60, 26, 22, 62), 1)):
                k = f - late
                if 0 <= k <= 2:
                    a, b = [(0, .6), (.05, 1), (.45, 1)][k]; w = [3.4, 5, 2.2][k]
                    p, q = np.array((x0, y0)) + (np.array((x1, y1)) - (x0, y0)) * a, np.array((x0, y0)) + (np.array((x1, y1)) - (x0, y0)) * b
                    n = np.array((-(y1 - y0), x1 - x0)) / np.hypot(x1 - x0, y1 - y0); c = (p + q) / 2
                    s.flatshape([p, c + n * w, q, c - n * w], '#78acf0'); s.flatshape([p, c + n * w * .5, q, c - n * w * .5], '#ffffff')
        elif kind in ('pierce', 'blunt'):
            n, rad = (8, [10, 22, 28, 30][f]) if kind == 'pierce' else (10, [12, 26, 31, 32][f])
            for col, k in (('#e8643c', 1), ('#f8d458', .74), ('#ffffff', .46)):
                if f == 3 and col == '#ffffff': continue
                s.flatshape([(32 + (rad if i % 2 else rad * (.24 if kind == 'pierce' else .52)) * k * np.cos(i * np.pi / n), 32 + (rad if i % 2 else rad * (.24 if kind == 'pierce' else .52)) * k * np.sin(i * np.pi / n)) for i in range(n * 2)], col)
        else:
            pal = R[BURST[kind]]; hexes = ['#%02x%02x%02x' % tuple(int(v) for v in c) for c in pal]
            if f < 3:
                for col, k in ((hexes[2], 1), (hexes[3], .8), (hexes[4], .56), ('#ffffff', .3)):
                    r = [13, 23, 25][f] * k
                    s.flatshape([(32 + r * (1 + .16 * np.sin(t * 5 + f * 2)) * np.cos(t), 32 + r * (1 + .16 * np.sin(t * 5 + f * 2)) * np.sin(t)) for t in np.linspace(0, 6.28, 40)], col)
            for ang, sp, size in spots:
                r = (8 + f * 8) * sp + 6; x, y = 32 + r * np.cos(ang), 32 + r * np.sin(ang) - (f * 2 if kind == 'fire' else 0); z = size * (4.4 - f)
                s.flatshape([(x, y - z), (x + z * .6, y), (x, y + z), (x - z * .6, y)], hexes[4 if f < 2 else 3])
            if kind == 'cold' or kind == 'storm':
                for i in range(6): a = i * np.pi / 3 + .3; s.ink([(32, 32), (32 + (12 + f * 6) * np.cos(a), 32 + (12 + f * 6) * np.sin(a))], hexes[5], 1.6)
            if f == 3 and kind != 'cold':  # hollow out the last frame
                hole = np.hypot(s.xx - 32, s.yy - 32) < 17; s.a[hole] = False
        strip.paste(s.image(16), (f * 64, 0))
    return strip


def jobs():
    for phase in (0, 1):
        for state in ('low', 'signal', 'trap', 'dark'): yield f'conductor-{phase + 1}-{state}', conductor, (state, phase)
    yield 'conductor-down', conductor_down, ()
    for cls in CLASSES:
        for pose in ('stand', 'attack', 'down'): yield f'hero-{cls}-{pose}', hero, (cls, pose)
    yield 'spirit', spirit, ()
    for size in ('small', 'medium', 'large', 'huge', 'mighty'): yield f'called-{size}', called, (size,)
    for wid in WEAPONS:
        for pose in ('stand', 'attack'): yield f'weapon-{wid}-{pose}', held, (wid, pose)
        yield f'icon-{wid}', icon, (wid,)
    for kind in ('slash', 'pierce', 'blunt', *BURST): yield f'fx-{kind}', effect, (kind,)
    yield 'platform', platform, ()
    yield 'express', express, ()
    yield 'forest', forest, ()
    yield 'crypt', crypt, ()
    for scene in (factory, swamp, canyon, city, carriage): yield scene.__name__, scene, ()
    for kind in ('coat', 'armour', 'robe', 'beast'):
        for colour in CLOTH:
            for up in (False, True): yield f'body-{kind}-{colour}-{"up" if up else "low"}', body, (kind, colour, up)
    for kind in ('skull', 'demon', 'hood', 'raven', 'wolf', 'helm', 'flame', 'rex'): yield f'head-{kind}', head, (kind,)
    for kind in ('lantern', 'mirror', 'heart', 'eye'):
        for state in ('low', 'signal', 'trap', 'dark'): yield f'guard-{kind}-{state}', guard, (kind, state)
    yield 'aura', aura, ()
    for kind in ('octopus', 'shark', 'fishman', 'plesiosaur', 'whale', 'elemental', 'turtle'): yield f'sea-{kind}', seamonster, (kind,)
    yield 'ocean', ocean, ()
    for kind in ('wolf', 'bear', 'owlbear', 'spider', 'rat', 'boar', 'scorpion', 'triceratops', 'rex', 'dragon'): yield f'land-{kind}', landmonster, (kind,)


def draw(job):
    name, fn, args = job
    fn(*args).save(OUT / f'{name}.webp', lossless=True, method=6)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor() as pool: list(pool.map(draw, [j for j in jobs() if j[0].startswith(tuple(sys.argv[2:]) or '')]))
    files = list(OUT.glob('*.webp'))
    print(len(files), 'images,', sum(f.stat().st_size for f in files) // 1024, 'KB')
