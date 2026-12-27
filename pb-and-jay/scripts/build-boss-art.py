"""Draw the Boss Battle pixel art (16-bit console style) and save it as WebP.

usage: python3 scripts/build-boss-art.py [output dir]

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
    summoner=('teal', 'teal', 'green', 'long', 'white', 1), tinker=('orange', 'blue', 'orange', 'short', None, 0),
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
    if cls == 'wizard':
        s.shape([(hx - 7, 21), (hx - 2, 10), (hx + 7, 2), (hx + 15, 3), (hx + 11, 9), (hx + 11, 21)], 'blue', 5, folds=(hx + 4, 34, 12, .8)); s.shape([(hx - 17, 24), (hx - 7, 18), (hx + 10, 18), (hx + 18, 23), (hx + 9, 25), (hx - 6, 25)], 'blue', 3, lift=.05); s.ink([(hx - 8, 19), (hx + 11, 19)], '#f8d458', 2)
        s.shape([(hx - 8, 36), (hx + 5, 36), (hx + 3, 45), (hx - 3, 54), (hx - 7, 45)], 'white', 4, folds=(hx - 1, 18, 26, .7))
    if cls == 'warlock':
        for d in (-1, 1): s.shape([(hx + d * 4, 21), (hx + d * 10, 19), (hx + d * 13, 11), (hx + d * 8, 4), (hx + d * 8, 12)], 'red', 2.5)
        s.shape([(hx - 9, 41), (hx - 15, 30), (hx - 4, 40), (hx + 6, 40), (hx + 17, 27), (hx + 12, 44)], 'red', 3, lift=-.05); s.dot(hx - 6.5, hy, '#ff4030', 2, 3, glow=True); s.dot(hx - .5, hy, '#ff4030', 2, 3, glow=True)
    if cls == 'summoner': s.limb((hx - 6, 22), (hx - 13, 8), 2.4, .8, 'bone'); s.ink([(hx - 9, 24), (hx + 9, 23)], '#f8d458', 2); s.dot(hx - 6, 22.5, '#84f0d0', 3, 3, glow=True)
    if cls == 'tinker': s.ink([(hx - 10, 24), (hx + 10, 23)], '#3a1e14', 2.4); s.ell(hx - 6, 23.5, 3.6, 3.6, 'brass'); s.ell(hx + 1.5, 23.5, 3.6, 3.6, 'brass'); s.dot(hx - 7, 22.5, '#84f0d0', 2, 2, glow=True); s.dot(hx + .5, 22.5, '#84f0d0', 2, 2, glow=True)
    # near arm, ending where the weapon is gripped
    gx, gy = GRIP[pose if pose != 'down' else 'stand']
    ex, ey = (55, 49) if atk else (56, 53)
    sleeve = skin if bare else (('iron' if cls == 'fighter' else 'white') if metal else out)
    s.limb((61 + lean, 45), (ex, ey), 4, 3.4, sleeve, lift=.05); s.limb((ex, ey), (gx + 2, gy), 3.3, 2.6, sleeve if not robe else out, lift=.05); s.ell(gx, gy, 2.9, 2.9, skin, lift=.1)
    return s.image(40)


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
    for wid in WEAPONS:
        for pose in ('stand', 'attack'): yield f'weapon-{wid}-{pose}', held, (wid, pose)
        yield f'icon-{wid}', icon, (wid,)
    for kind in ('slash', 'pierce', 'blunt', *BURST): yield f'fx-{kind}', effect, (kind,)
    yield 'platform', platform, ()
    yield 'express', express, ()


def draw(job):
    name, fn, args = job
    fn(*args).save(OUT / f'{name}.webp', lossless=True, method=6)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor() as pool: list(pool.map(draw, jobs()))
    files = list(OUT.glob('*.webp'))
    print(len(files), 'images,', sum(f.stat().st_size for f in files) // 1024, 'KB')
