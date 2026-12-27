// Draws the Boss Battle block-print art as SVG and saves it as WebP images.
//
// usage: node scripts/build-boss-art.cjs [output dir]
//
// Needs Playwright (for its browser) and python3 with Pillow. Neither is a
// dependency of the app: only the WebP files this writes are shipped.
// Everything is ink, bone and one rose, cut like a linocut: solid black shapes with
// tapered "gouge" marks, then roughened and scratched by the filters below.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = path.resolve(process.argv[2] ?? path.join(__dirname, '../src/assets/boss-battle'));
const INK = '#0d0b0c', BONE = '#e9e1d2', ROSE = '#c9696b', GREY = '#4a4545';

const p = (d, fill = INK) => `<path d="${d}" fill="${fill}"/>`;
const c = (x, y, r, fill = INK) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
/** One gouge: a thin leaf from a to b, `w` wide in the middle, bowed by `bend`. */
function cut(x1, y1, x2, y2, w = 4, bend = 0, fill = BONE) {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1;
  const nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
  const mx = (x1 + x2) / 2 + nx * bend, my = (y1 + y2) / 2 + ny * bend;
  return p(`M${x1} ${y1}Q${mx + nx * w} ${my + ny * w} ${x2} ${y2}Q${mx - nx * w} ${my - ny * w} ${x1} ${y1}Z`, fill);
}
/** Small seeded random so the art comes out the same every time. */
function rand(seed) { let a = seed; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; }

const FILTERS = `
<filter id="print" x="-5%" y="-5%" width="110%" height="110%">
  <feTurbulence type="fractalNoise" baseFrequency=".045" numOctaves="3" seed="4" result="wob"/>
  <feDisplacementMap in="SourceGraphic" in2="wob" scale="5" result="rough"/>
  <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="2" seed="9" result="n"/>
  <feColorMatrix in="n" values="0 0 0 0 .91  0 0 0 0 .88  0 0 0 0 .82  0 9 0 0 -6.75" result="specks"/>
  <feComposite in="specks" in2="rough" operator="in" result="wear"/>
  <feMerge><feMergeNode in="rough"/><feMergeNode in="wear"/></feMerge>
</filter>
<filter id="worn" x="-5%" y="-5%" width="110%" height="110%">
  <feTurbulence type="fractalNoise" baseFrequency=".03" numOctaves="4" seed="21" result="wob"/>
  <feDisplacementMap in="SourceGraphic" in2="wob" scale="9" result="rough"/>
  <feTurbulence type="fractalNoise" baseFrequency=".035 .05" numOctaves="6" seed="3" result="n"/>
  <feColorMatrix in="n" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 -9 0 0 6.9" result="mask"/>
  <feComposite in="rough" in2="mask" operator="in"/>
</filter>`;
const svg = (w, h, body, filter = 'print') => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${FILTERS}</defs><g filter="url(#${filter})">${body}</g></svg>`;

// ── The Conductor ───────────────────────────────────────────────────────────
function lantern(x, y, state) {
  const glass = state === 'dark' ? '#2a2526' : state === 'trap' ? ROSE : '#fff3cf';
  const rays = state === 'dark' || state === 'low' ? '' : Array.from({ length: 14 }, (_, i) => {
    const a = i / 14 * Math.PI * 2, r1 = 42, r2 = i % 2 ? 62 : 74;
    return cut(x + Math.cos(a) * r1, y + 30 + Math.sin(a) * r1, x + Math.cos(a) * r2, y + 30 + Math.sin(a) * r2, 3, 0, state === 'trap' ? ROSE : BONE);
  }).join('');
  return rays
    + `<path d="M${x - 15} ${y + 4}Q${x} ${y - 26} ${x + 15} ${y + 4}" fill="none" stroke="${INK}" stroke-width="5"/>`
    + p(`M${x - 20} ${y + 8}L${x - 11} ${y - 3}H${x + 11}L${x + 20} ${y + 8}Z`)
    + p(`M${x - 25} ${y + 6}H${x + 25}V${y + 60}H${x - 25}Z`)
    + p(`M${x - 17} ${y + 12}H${x + 17}V${y + 51}H${x - 17}Z`, glass)
    + (state === 'dark' ? cut(x - 10, y + 18, x + 6, y + 44, 2, 3, GREY) : p(`M${x} ${y + 17}Q${x + 13} ${y + 36} ${x} ${y + 47}Q${x - 13} ${y + 36} ${x} ${y + 17}Z`, state === 'trap' ? BONE : ROSE))
    + p(`M${x - 1.5} ${y + 10}h3v42h-3Z`) + p(`M${x - 28} ${y + 58}H${x + 28}V${y + 67}H${x - 28}Z`);
}

function conductor(state, phase) {
  const up = state === 'signal' || state === 'trap';
  const out = [];
  // coat: narrow shoulders, long fall, torn hem
  out.push(p('M176 168Q216 146 262 168L292 196Q300 280 326 372L346 470L328 452L320 486L300 456L288 492L268 460L252 494L232 462L214 494L196 460L176 490L162 458L142 484L132 452L112 468L134 368Q152 280 148 196Z'));
  // cape over the shoulders
  out.push(p('M150 180Q218 138 290 180Q316 210 318 262L300 246L290 268L272 244L254 262L238 240L220 258L202 240L184 262L168 244L150 268L140 246L122 262Q124 210 150 180Z'));
  // far arm and ticket punch
  out.push(p('M286 190Q326 214 330 268L344 318L322 326L304 272L278 232Z'));
  out.push(p('M322 316l22-6 6 16-8 14-18-4Z', BONE), cut(328, 322, 340, 336, 1.6, 0, INK), cut(334, 316, 344, 330, 1.6, 0, INK));
  out.push(p('M340 326L392 312L396 319L352 336L394 342L392 350L340 344Z'), cut(350, 327, 386, 317, 1.8), cut(352, 340, 386, 345, 1.5));
  // near arm and lantern
  if (up) {
    out.push(p('M160 184Q116 176 100 128L84 84L106 76L128 122Q146 150 184 160Z'), p('M82 88l-4-22 14-10 14 8 2 20Z', BONE), cut(88, 62, 90, 82, 1.6, 0, INK), cut(96, 60, 98, 80, 1.6, 0, INK));
    out.push(cut(96, 96, 122, 146, 4, -4), cut(112, 100, 138, 148, 2.5, -4));
    out.push(lantern(90, -2, state));
  } else {
    out.push(p('M154 188Q112 216 108 272L92 322L114 332L134 280L164 236Z'), p('M90 318l24 8 0 16-14 10-14-14Z', BONE), cut(94, 326, 98, 344, 1.6, 0, INK), cut(102, 328, 106, 344, 1.6, 0, INK));
    out.push(cut(112, 306, 128, 232, 4, -5), cut(104, 316, 116, 264, 2, -3));
    out.push(lantern(98, 352, state === 'dark' ? 'dark' : 'low'));
  }
  // gouges: folds of the cape and coat, lit from the lantern side
  for (const [a, b, d, e, w, k] of [
    [156, 186, 134, 238, 5, 6], [172, 178, 158, 238, 4, 5], [190, 172, 182, 234, 3.4, 3], [208, 170, 206, 228, 2.4, 2], [256, 176, 268, 232, 2.2, -3], [276, 184, 296, 236, 2.6, -4],
    [150, 276, 128, 440, 5.5, 4], [160, 270, 146, 448, 4.6, 4], [174, 268, 168, 452, 3.8, 2], [190, 264, 188, 446, 2.6, 1], [264, 274, 288, 446, 2.6, -3], [282, 280, 312, 436, 2.6, -4], [296, 300, 326, 440, 1.8, -3], [306, 222, 322, 286, 2.4, -4],
    [140, 398, 126, 446, 3, 2], [178, 396, 176, 462, 2, 1], [246, 330, 254, 462, 1.6, 0],
  ]) out.push(cut(a, b, d, e, w, k));
  // front opening, buttons, watch chain
  out.push(cut(219, 262, 226, 470, 3, 0));
  for (const y of [282, 312, 342, 372]) out.push(c(206, y, 4.6, ROSE), c(236, y, 4.6, ROSE));
  out.push(`<path d="M206 312Q222 336 236 312" fill="none" stroke="${BONE}" stroke-width="2.4"/>`);
  // collar
  out.push(p('M178 178L186 126L220 156L256 126L264 178L220 196Z'), cut(188, 134, 184, 176, 3, 2), cut(253, 134, 258, 174, 2, -2), cut(196, 142, 216, 160, 2, 0));
  if (phase === 0) {
    out.push(
      p('M190 86Q190 60 220 58Q250 60 250 86L247 108Q242 116 240 126Q236 146 220 148Q204 146 200 126Q198 116 193 108Z', BONE),
      p('M197 92Q206 84 215 93Q216 108 207 111Q197 110 197 92Z'), p('M225 93Q234 84 243 92Q243 110 233 111Q224 108 225 93Z'),
      c(207, 100, 2.6, ROSE), c(233, 100, 2.6, ROSE),
      p('M220 106L214 120L219 117L221 117L226 120Z'),
      p('M203 126Q220 133 237 126L234 138Q220 143 206 138Z'),
      ...[210, 215, 220, 225, 230].map(x => cut(x, 126, x, 141, 1.5, 0)),
      cut(195, 110, 203, 126, 2.2, 1, INK), cut(245, 110, 237, 126, 3.4, -1, INK), cut(248, 84, 244, 104, 3, 0, INK),
      // cap
      p('M178 46Q174 18 220 12Q268 18 262 46L254 64H186Z'), p('M184 58Q220 48 256 58L266 74Q220 60 174 74Z'),
      cut(184, 28, 218, 17, 4, 5), cut(182, 38, 202, 30, 2.6, 2), cut(180, 70, 218, 60, 1.8, 4), p('M186 50Q220 40 254 50V57Q220 47 186 57Z', ROSE),
      p('M220 24l5 9 10 2-7 7 1 10-9-5-9 5 1-10-7-7 10-2Z', BONE),
    );
  } else {
    // no head: smoke pouring from the collar, with something in it
    out.push(p('M192 146Q176 122 192 100Q204 84 194 62Q214 72 214 46Q214 22 240 10Q230 28 246 36Q272 44 262 20Q292 40 270 66Q258 80 262 98Q268 124 248 146L220 162Z'));
    out.push(p('M280 22Q300 14 296 -6Q318 10 302 26Q292 34 280 22Z'), p('M180 64Q164 58 168 40Q180 50 188 50Q192 60 180 64Z'), p('M312 -16Q322 -22 320 -34Q334 -22 324 -12Q316 -8 312 -16Z'), c(168, 24, 5), c(252, 0, 5));
    out.push(cut(198, 136, 204, 98, 4, -6), cut(208, 88, 224, 50, 3.4, -5), cut(226, 44, 232, 22, 2.2, -4), cut(244, 134, 246, 96, 2.6, 5), cut(256, 72, 272, 44, 2.4, 6), cut(212, 76, 222, 62, 1.6, 0));
    out.push(p('M202 106L218 114L204 120Z', ROSE), p('M240 106L224 114L238 120Z', ROSE), cut(206, 132, 236, 132, 3.4, 5, ROSE));
    out.push(cut(268, 210, 246, 300, 4, 8, ROSE), cut(160, 300, 196, 372, 4, -6, ROSE)); // torn open
  }
  return `<g transform="translate(20 78)">${out.join('')}</g>`;
}
const conductorDown = () => `<g transform="translate(20 78)">${[
  p('M70 470Q92 418 160 424Q210 392 276 418Q344 420 372 470L350 482L322 474L290 490L250 478L210 492L170 478L130 490L100 478Z'),
  cut(98, 458, 176, 430, 5, -8), cut(150, 466, 226, 416, 4, -8), cut(230, 470, 286, 430, 3, -6), cut(300, 466, 346, 450, 3, -4),
  p('M286 424Q300 392 338 396Q366 400 362 424L300 438Z'), p('M292 430Q326 416 368 424L374 434Q330 428 290 442Z'), cut(300, 408, 330, 401, 3, 3), p('M296 424Q328 410 361 417V423Q330 418 296 431Z', ROSE),
  c(200, 446, 4.6, ROSE), c(226, 452, 4.6, ROSE),
].join('')}<g transform="rotate(-78 60 470)">${lantern(52, 440, 'dark')}</g></g>`;

// ── Heroes: facing left, 220 x 280, hand at (62,150). Weapons are separate. ──
function hero(cls) {
  const bare = ['barbarian', 'monk'].includes(cls);
  const head = p('M94 62Q92 40 114 38Q136 40 134 64Q134 82 120 88Q106 92 98 80L90 72Z', BONE)
    + c(101, 62, 3.6) + p('M120 40Q142 46 134 74Q130 86 120 88Q126 66 114 54Z') + cut(97, 77, 106, 77, 1.4, 0, INK);
  const legs = p('M96 178L88 226L78 262H110L114 226L122 190Z') + p('M118 184L136 226L138 262H170L156 224L148 178Z')
    + cut(97, 194, 90, 240, 3.4, 2) + cut(132, 198, 146, 244, 2.4, -2) + p('M76 254H112V268H70Z') + p('M136 254H172V268H132Z') + cut(76, 262, 106, 262, 1.6) + cut(138, 262, 166, 262, 1.6);
  const cloak = bare ? '' : p('M112 88Q160 90 170 140Q182 196 196 248L178 238L170 254L154 236L142 250L128 200Z') + cut(150, 112, 182, 236, 3.4, -8) + cut(138, 116, 160, 232, 2.4, -6) + cut(162, 128, 190, 236, 1.6, -5);
  const torso = p('M92 98Q116 82 142 100Q152 140 146 192Q120 202 94 192Q86 140 92 98Z') + cut(96, 108, 98, 180, 3.8, 3) + cut(108, 112, 109, 176, 2.2, 2);
  const arm = bare
    ? p('M98 100Q82 112 78 134L56 146L62 160L90 150Q104 132 112 114Z', BONE) + cut(92, 116, 84, 144, 2, -3, INK) + cut(106, 112, 94, 142, 2.4, -3, INK)
    : p('M98 98Q80 110 76 132L58 142L62 160L92 150Q106 132 114 112Z') + cut(92, 108, 80, 136, 3, -4) + p('M50 142l14-4 6 14-12 8-10-6Z', BONE);
  const belt = p('M92 166Q120 176 148 166V177Q120 187 92 177Z', ROSE);
  const extras = {
    barbarian: [p('M84 106Q86 82 112 86Q146 82 160 108L150 104L148 122L136 108L128 126L118 108L106 124L100 106L88 122Z'), cut(98, 96, 94, 114, 2.4), cut(116, 94, 116, 114, 2), cut(134, 96, 140, 112, 2),
      p('M96 50Q92 24 118 24Q148 26 148 64L158 96L142 88L140 104L128 84Q134 56 112 50L100 58Z'), cut(110, 32, 134, 44, 2.4, -4), cut(140, 58, 146, 88, 2, -2), p('M95 68l12-3 0 4-12 3Z', ROSE), p('M98 78Q110 100 124 82L118 104L106 96Z')],
    fighter: [p('M90 74L88 46Q94 26 118 26Q142 30 140 60L136 92L118 88L112 62L92 60Z'), cut(98, 40, 116, 32, 3, -4), cut(128, 40, 132, 80, 2.6, -3), p('M114 28Q130 -2 164 18Q180 32 170 60Q160 34 122 34Z', ROSE), cut(130, 20, 162, 34, 2, -5, INK),
      p('M142 118Q166 108 190 120Q190 168 166 190Q142 168 142 118Z'), p('M148 124Q166 116 184 124Q184 162 166 180Q148 162 148 124Z', BONE), p('M162 118h8v66h-8Z'), p('M146 138h40v8h-40Z')],
    paladin: [p('M90 74L88 46Q94 26 118 26Q142 30 140 60L136 92L118 88L112 62L92 60Z'), cut(98, 40, 116, 32, 3, -4), p('M124 44Q150 34 170 4Q176 30 160 50Q148 64 128 60Z', BONE), cut(134, 48, 164, 20, 1.8, 3, INK), cut(136, 54, 164, 36, 1.8, 3, INK),
      p('M100 106H136L140 214L120 204L98 214Z', BONE), p('M115 120h7v22h16v7h-16v34h-7v-34h-14v-7h14Z', ROSE)],
    ranger: [p('M82 78Q82 28 118 22Q150 28 152 72L158 104Q124 86 96 100L104 78Q112 62 102 52Q90 60 82 78Z'), cut(94, 54, 116, 30, 3, -5), cut(136, 40, 146, 92, 2.8, -4), p('M146 84L176 62L192 86L162 150Z'), ...[0, 9, 18].map(i => cut(166 + i, 78 - i / 3, 178 + i, 34, 2.4, 0) + p(`M${176 + i} 40l6-14 6 6-4 14Z`, ROSE)), cut(158, 96, 166, 132, 2.4)],
    monk: [p('M120 40Q140 44 136 72L122 88Q128 60 116 44Z', BONE), cut(130, 50, 132, 74, 2.4, -2, INK), p('M92 98L142 176L128 184L90 122Z', BONE), cut(98, 114, 126, 166, 1.8, 0, INK), p('M140 168Q170 176 186 214Q164 200 142 184Z', ROSE), p('M94 48Q114 40 138 50V56Q114 46 94 55Z', ROSE), p('M136 50Q160 46 176 62Q156 58 138 58Z', ROSE)],
    rogue: [p('M82 78Q82 28 118 22Q150 28 152 72L158 104Q124 86 96 100L104 78Q112 62 102 52Q90 60 82 78Z'), cut(94, 54, 116, 30, 3, -5), cut(136, 40, 146, 92, 2.8, -4), p('M88 70Q106 74 126 68L124 92Q104 100 92 86Z', ROSE), p('M136 84Q170 84 196 112Q168 108 132 98Z', ROSE), cut(96, 122, 144, 160, 2.6), ...[0, 1, 2].map(i => cut(106 + i * 14, 128 + i * 11, 104 + i * 14, 146 + i * 11, 2.6))],
    bard: [p('M82 50Q100 26 144 36Q152 48 140 56Q112 46 86 58Z'), cut(94, 46, 134, 42, 2.4, -4), p('M136 42Q164 26 176 -4Q188 30 148 54Z', ROSE), cut(144, 44, 174, 12, 1.6, 4, INK), p('M144 132Q186 126 184 164Q180 196 148 190Q126 170 144 132Z', BONE), c(160, 162, 9), p('M140 140L98 104L104 96L148 132Z'), cut(150, 142, 172, 184, 1.4, 0, INK)],
    cleric: [p('M92 58Q92 14 116 4Q140 14 140 58L146 104L130 96L126 60Q112 46 92 58Z'), p('M116 14L127 34L116 54L105 34Z', ROSE), c(116, 34, 4, BONE), cut(132, 40, 138, 92, 2.6, -2), p('M106 100H132L138 214L120 208L100 216Z', BONE), cut(112, 112, 108, 204, 1.6, 0, INK), cut(128, 112, 130, 204, 1.6, 0, INK), `<path d="M106 100Q118 140 132 100" fill="none" stroke="${INK}" stroke-width="3"/>`, c(119, 132, 9, ROSE), c(119, 132, 4)],
    druid: [p('M82 78Q82 30 118 26Q150 30 150 72L158 104Q124 86 96 100L104 78Q112 62 102 52Q90 60 82 78Z'), cut(94, 54, 116, 34, 3, -5), `<g fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"><path d="M106 34Q84 14 90 -14M92 12L72 4M90 0L76 -14M132 34Q160 18 158 -12M154 14L176 8M157 0L172 -16"/></g>`, cut(94, 20, 90, -8, 1.8, -2), cut(152, 20, 157, -6, 1.8, 2), ...[0, 1, 2, 3].map(i => cut(150 + i * 9, 108 + i * 24, 168 + i * 8, 100 + i * 24, 5, 0, ROSE))],
    sorcerer: [p('M92 56Q80 26 104 26Q98 4 122 10Q136 -6 138 18Q160 14 150 40Q168 50 146 66L138 88L126 76Q134 54 112 50Z'), cut(102, 42, 110, 22, 3, -4, ROSE), cut(120, 38, 126, 14, 3, -3, ROSE), cut(136, 48, 148, 26, 3, -4, ROSE), p('M116 96L132 98L126 160L118 166Z', BONE), p('M158 128Q176 108 170 90Q192 108 182 134Q174 150 158 128Z', ROSE), p('M168 128Q176 118 174 108Q184 120 178 132Z', BONE)],
    wizard: [p('M64 58Q110 34 168 58Q176 66 160 68Q112 52 74 70Q58 68 64 58Z'), p('M88 56Q100 24 138 -12Q134 6 150 8Q138 24 146 54Q116 44 88 56Z'), cut(100, 46, 130, 6, 3.4, -5), p('M88 50Q116 38 146 48V56Q116 46 88 58Z', ROSE), p('M94 76Q90 116 112 142Q126 112 122 84Q108 92 94 76Z', BONE), cut(102, 92, 110, 128, 1.6, 0, INK), cut(112, 92, 114, 124, 1.4, 0, INK), cut(168, 118, 184, 232, 2.4, -4)],
    warlock: [p('M86 106L74 44Q92 74 104 88L138 86Q152 70 166 34L156 112Z'), cut(82, 62, 92, 98, 2.6, 1), cut(158, 56, 148, 98, 2.4, -1), p('M94 50Q80 34 88 12Q92 34 110 38Q134 38 142 10Q152 40 134 54Q114 44 94 50Z'), cut(88, 24, 98, 42, 1.8, 2), cut(144, 24, 134, 46, 1.8, -2), c(101, 62, 4, ROSE), p('M110 112L122 106L130 124L118 140L106 126Z', ROSE)],
    summoner: [p('M84 70Q82 26 118 20Q152 26 152 70L160 106Q126 88 94 102L104 78Q112 62 102 52Q90 58 84 70Z'), cut(94, 50, 116, 28, 3, -5), `<circle cx="118" cy="52" r="58" fill="none" stroke="${ROSE}" stroke-width="4" stroke-dasharray="36 9 8 9"/>`, ...[200, 260, 320, 20].map(a => c(118 + 58 * Math.cos(a * Math.PI / 180), 52 + 58 * Math.sin(a * Math.PI / 180), 6.5, BONE)), p('M108 118Q120 108 132 118Q120 130 108 118Z', BONE), c(120, 118, 4, ROSE)],
    tinker: [p('M92 50Q94 26 118 26Q142 28 140 56Q116 44 92 50Z'), cut(100, 38, 122, 32, 2.4, -3), p('M86 54h50v13h-50Z'), c(97, 60, 9.5), c(97, 60, 6, ROSE), c(116, 60, 8.5), c(116, 60, 5, ROSE), p('M146 96H190V180H146Z'), p('M152 72h10v30h-10ZM170 62h11v38h-11Z'), cut(154, 108, 154, 170, 2.4), cut(168, 104, 168, 172, 2), c(177, 122, 9, BONE), cut(177, 122, 182, 116, 1.4, 0, INK), p('M100 112H138V206H100Z', BONE), p('M106 150h26v18h-26Z')],
  }[cls].join('');
  const skirt = ['cleric', 'wizard', 'warlock', 'summoner', 'druid', 'sorcerer'].includes(cls) ? p('M92 170L76 264L92 256L104 268L118 256L132 268L146 256L168 264L148 170Z') + cut(96, 186, 86, 252, 3.4, 2) + cut(110, 188, 106, 254, 2.4, 1) + cut(136, 190, 148, 250, 2, -2) : '';
    return `<g transform="translate(10 24)">${cloak}${legs}${skirt}${torso}${belt}${head}${extras}${arm}</g>`;
}

// ── Weapons: 120 x 200, gripped at (60,150), pointing up. ───────────────────
const grip = p('M55 128h10v44h-10Z') + c(60, 175, 7) + cut(58, 134, 58, 166, 1.4);
const haft = p('M56 12h8v180h-8Z') + cut(58, 30, 58, 180, 1.4);
const blade = (w, top) => p(`M${60 - w} 126L${60 - w} ${top + 20}L60 ${top}L${60 + w} ${top + 20}L${60 + w} 126Z`) + p(`M${62 - w} 124L${62 - w} ${top + 21}L60 ${top + 6}V124Z`, BONE);
const guard = (w, fill = INK) => p(`M${60 - w} 124Q60 116 ${60 + w} 124V132Q60 126 ${60 - w} 132Z`, fill);
const WEAPONS = {
  greataxe: haft + p('M62 22Q104 8 112 50Q104 88 62 74Z') + p('M58 26Q22 14 12 48Q20 82 58 70Z') + p('M66 30Q98 18 105 50Q100 78 66 68Q84 50 66 30Z', BONE) + p('M54 32Q28 24 19 48Q26 72 54 64Q40 48 54 32Z', BONE),
  greatsword: blade(12, 0) + cut(66, 24, 66, 116, 1.6) + guard(32) + grip,
  longsword: blade(8, 14) + guard(24) + grip,
  handaxe: p('M56 60h8v122h-8Z') + cut(58, 80, 58, 172, 1.4) + p('M62 58Q22 48 14 84Q26 104 60 94Z') + p('M50 62Q26 60 20 84Q30 96 50 90Q42 76 50 62Z', BONE),
  scimitar: p('M54 126Q50 70 14 28Q72 44 68 126Z') + p('M57 124Q56 74 26 38Q60 58 61 124Z', BONE) + guard(18, ROSE) + grip,
  warhammer: haft + p('M22 22H98V62H22Z') + cut(28, 30, 84, 30, 3) + cut(30, 42, 60, 42, 2),
  mace: haft + c(60, 38, 25) + [0, 60, 120, 180, 240, 300].map(a => p('M52 16L60 -4L68 16Z').replace('<path', `<path transform="rotate(${a} 60 38)"`)).join('') + cut(46, 32, 56, 20, 4, -2) + cut(66, 52, 76, 40, 2.4, 2),
  club: p('M54 180L46 48Q50 24 64 24Q80 28 76 52L66 180Z') + cut(56, 40, 58, 150, 2.6, 1) + c(66, 60, 4, BONE) + c(58, 88, 3, BONE) + p('M50 60L38 54L50 50ZM76 78L90 74L75 68Z'),
  sling: `<path d="M56 150Q30 90 44 52M66 150Q86 92 72 52" fill="none" stroke="${INK}" stroke-width="5"/>` + p('M36 50Q58 74 82 50Q80 30 58 30Q38 32 36 50Z') + c(59, 42, 13, BONE) + cut(54, 40, 64, 48, 1.6, 0, INK),
  fists: c(60, 150, 13, BONE) + cut(52, 146, 70, 146, 2, 0, INK) + cut(52, 153, 70, 153, 2, 0, INK) + p('M50 158h22v18h-22Z', ROSE),
  spear: haft + p('M60 -8L76 34L60 50L44 34Z') + p('M59 2L48 33L59 43Z', BONE) + p('M52 50h16v8h-16Z', ROSE) + p('M54 58L44 86L58 66Z', ROSE),
  rapier: p('M57 126L60 4L63 126Z') + cut(60, 16, 60, 120, 1.8) + `<path d="M42 126Q60 104 78 126Q86 150 64 164" fill="none" stroke="${INK}" stroke-width="5"/>` + grip,
  shortsword: blade(8, 52) + guard(18) + grip,
  dagger: blade(6, 80) + guard(13, ROSE) + grip,
  longbow: `<path d="M74 2Q26 60 44 100Q50 150 28 152M74 2" fill="none"/><path d="M84 4Q22 60 40 108Q54 150 84 200" fill="none" stroke="${INK}" stroke-width="9"/><path d="M84 4Q22 60 40 108" fill="none" stroke="${BONE}" stroke-width="2"/><path d="M84 4V200" stroke="${INK}" stroke-width="2.4"/>` + p('M0 100h92v5h-92Z') + p('M-2 102l18-8v17Z') + p('M88 102l14-9v18Z', ROSE),
  crossbow: `<path d="M22 72Q8 118 22 164" fill="none" stroke="${INK}" stroke-width="9"/><path d="M22 72L74 118L22 164" fill="none" stroke="${INK}" stroke-width="2.4"/>` + p('M4 112H112L118 146H98L92 126H4Z') + cut(20, 117, 98, 117, 2.4) + cut(14, 84, 12, 128, 1.6, 5),
};

// ── The platform ────────────────────────────────────────────────────────────
function platform() {
  const r = rand(77);
  const out = [`<rect width="1600" height="800" fill="${INK}"/>`];
  // pale dawn behind a ruined skyline
  out.push(`<g filter="url(#worn)"><path d="M-40 250Q400 170 800 230T1640 200V640H-40Z" fill="${BONE}"/></g>`);
  let x = -20;
  let sky = 'M-20 640';
  while (x < 1620) {
    const w = 40 + r() * 90, h = 330 + r() * 160;
    sky += `V${h}L${x + w * 0.3} ${h - r() * 34}L${x + w * 0.45} ${h + 14}L${x + w * 0.7} ${h - r() * 22}L${x + w} ${h + r() * 20}`;
    x += w;
  }
  out.push(p(`${sky}V640Z`, '#5a5250'));
  for (let i = 0; i < 90; i++) { const wx = r() * 1600, wy = 420 + r() * 150; out.push(`<rect x="${wx}" y="${wy}" width="7" height="13" fill="${r() < 0.12 ? ROSE : BONE}" opacity=".7"/>`); }
  // station roof, posts and hanging clock
  out.push(p('M-20 0H1620V96L1560 74L1520 104L1330 86L1290 120L1240 88L960 98L930 78L880 112L620 92L560 118L520 90L220 104L180 80L130 112L-20 92Z'));
  out.push(`<g filter="url(#worn)"><circle cx="1330" cy="150" r="118" fill="${ROSE}"/></g>`);
  for (const px of [120, 560, 1000, 1470]) {
    out.push(p(`M${px} 60H${px + 30}V650H${px}Z`), p(`M${px + 2} 190Q${px - 10} 116 ${px - 84} 92H${px + 114}Q${px + 42} 116 ${px + 28} 190Z`), cut(px + 7, 200, px + 7, 620, 3), cut(px - 58, 102, px - 2, 158, 3, -10), cut(px + 88, 102, px + 32, 158, 2, 10), p(`M${px - 10} 612H${px + 40}V650H${px - 10}Z`));
  }
  out.push(p('M797 90h6v44h-6Z'), c(800, 176, 48), c(800, 176, 39, BONE), cut(800, 178, 800, 146, 3, 0, INK), cut(800, 176, 822, 188, 3, 0, INK), ...Array.from({ length: 12 }, (_, i) => { const a = i / 6 * Math.PI; return cut(800 + 31 * Math.cos(a), 176 + 31 * Math.sin(a), 800 + 37 * Math.cos(a), 176 + 37 * Math.sin(a), 1.6, 0, INK); }), cut(778, 150, 812, 204, 1.2, 4, INK));
  // platform floor: worn boards running away from us
  out.push(p('M-20 616H1620V820H-20Z', '#8f8478'), p('M-20 612H1620V624H-20Z', BONE));
  for (let i = -26; i <= 26; i++) out.push(cut(800 + i * 44, 626, 800 + i * 118, 800, 1.8 + r() * 2.4, 0, i % 5 ? '#4f4744' : INK));
  for (let i = 0; i < 70; i++) { const gx = r() * 1600, gy = 634 + r() * 150; out.push(cut(gx, gy, gx + 24 + r() * 90, gy + r() * 4, 1 + r() * 2, 0, r() < 0.25 ? BONE : '#4f4744')); }
  return out.join('');
}
function weeds(seed) {
  const r = rand(seed), out = [];
  for (let s = 0; s < 7; s++) {
    const x = 30 + s * 38 + r() * 20, top = 40 + r() * 130, lean = (r() - 0.5) * 70;
    out.push(`<path d="M${x} 330Q${x + lean * 0.2} 200 ${x + lean} ${top}" fill="none" stroke="${INK}" stroke-width="5"/>`);
    for (let i = 0; i < 9; i++) {
      const t = i / 9, bx = x + lean * t * t, by = 330 - (330 - top) * t, side = i % 2 ? 1 : -1;
      const ex = bx + side * (34 - t * 18), ey = by - 22;
      out.push(cut(bx, by, ex, ey, 3.4, side * 3, INK));
      if (t > 0.45) for (let k = 0; k < 4; k++) out.push(c(ex + (r() - 0.5) * 16, ey + (r() - 0.5) * 14, 3 + r() * 2.4, r() < 0.2 ? ROSE : BONE));
    }
    for (let k = 0; k < 8; k++) out.push(c(x + lean + (r() - 0.5) * 26, top + (r() - 0.4) * 22, 3 + r() * 3, r() < 0.2 ? ROSE : BONE));
  }
  return out.join('');
}
function express() {
  const out = [p('M0 60H880Q960 60 1010 130L1050 250V320H0Z'), p('M0 40H820V62H0Z'), p('M960 310L1120 350H900Z'), cut(20, 72, 860, 72, 3), cut(20, 250, 1020, 250, 5, 0, ROSE), cut(20, 266, 1000, 266, 2)];
  for (let i = 0; i < 8; i++) {
    const x = 26 + i * 104;
    out.push(p(`M${x} 104H${x + 76}V188H${x}Z`, BONE));
    if (i % 3 !== 1) out.push(p(`M${x + 22} 188V152Q${x + 24} 124 ${x + 38} 122Q${x + 54} 124 ${x + 56} 152V188Z`), c(x + 34, 140, 2.4, ROSE), c(x + 43, 140, 2.4, ROSE)); // passengers
    out.push(cut(x + 6, 184, x + 26, 108, 1.4, 0, INK));
  }
  out.push(p('M880 104H930L968 188H880Z', BONE), c(1010, 224, 26), c(1010, 224, 20, '#fff3cf'));
  for (let i = 0; i < 9; i++) out.push(c(60 + i * 112, 326, 32), c(60 + i * 112, 326, 20, GREY), c(60 + i * 112, 326, 7));
  for (let i = 0; i < 16; i++) out.push(cut(10 + i * 62, 214 + (i % 3) * 9, 90 + i * 58, 214 + (i % 3) * 9, 2));
  return out.join('');
}

const disc = fill => `<circle cx="320" cy="320" r="270" fill="${fill}"/>`;
const JOBS = {
  platform: [1600, 800, `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="800"><defs>${FILTERS}</defs><g filter="url(#print)">${platform()}</g></svg>`],
  disc: [640, 640, svg(640, 640, disc(BONE), 'worn')],
  'disc-trap': [640, 640, svg(640, 640, disc(ROSE), 'worn')],
  weeds: [320, 330, svg(320, 330, weeds(11))],
  express: [1130, 370, svg(1130, 370, express())],
  'conductor-down': [440, 580, svg(440, 580, conductorDown())],
};
for (const phase of [0, 1]) for (const state of ['low', 'signal', 'trap', 'dark']) JOBS[`conductor-${phase + 1}-${state}`] = [440, 580, svg(440, 580, conductor(state, phase))];
for (const cls of ['barbarian', 'fighter', 'paladin', 'ranger', 'monk', 'rogue', 'bard', 'cleric', 'druid', 'sorcerer', 'wizard', 'warlock', 'summoner', 'tinker']) JOBS[`hero-${cls}`] = [220, 300, svg(220, 300, hero(cls))];
for (const [id, body] of Object.entries(WEAPONS)) JOBS[`weapon-${id}`] = [140, 220, svg(140, 220, `<g transform="translate(10 12)">${body}</g>`)];

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'boss-art-'));
  const browser = await chromium.launch();
  const names = Object.keys(JOBS);
  await Promise.all([0, 1, 2, 3].map(async lane => {
    for (let i = lane; i < names.length; i += 4) {
      const [w, h, markup] = JOBS[names[i]];
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: names[i] === 'platform' ? 1 : 1.5 });
      await page.setContent(`<style>*{margin:0}svg{display:block}</style>${markup}`);
      await page.screenshot({ path: path.join(tmp, `${names[i]}.png`), omitBackground: true });
      await page.close();
    }
  }));
  await browser.close();
  fs.mkdirSync(OUT, { recursive: true });
  execFileSync('python3', ['-I', '-c', `
import sys, glob, os
from PIL import Image
for f in glob.glob(os.path.join(sys.argv[1], '*.png')):
    Image.open(f).save(os.path.join(sys.argv[2], os.path.basename(f)[:-4] + '.webp'), quality=60, alpha_quality=70, method=6)
`, tmp, OUT], { stdio: 'inherit' });
  fs.rmSync(tmp, { recursive: true });
  console.log(`${names.length} images written to ${OUT}`);
})();
