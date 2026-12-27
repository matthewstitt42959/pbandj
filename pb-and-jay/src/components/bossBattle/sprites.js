// Pixel art drawn in code: each sprite is a list of [x, y, w, h, colour] blocks.
const HERO_COLOURS = {
  barbarian: '#c2552d', fighter: '#c23b3b', paladin: '#d9c34a', ranger: '#4f8f3a', monk: '#d98a2b', rogue: '#6b4fa3',
  bard: '#c24f93', cleric: '#e8e4da', druid: '#6f8f3a', sorcerer: '#d1495b', wizard: '#3c5fd0', warlock: '#7a35a8',
  summoner: '#2f9a94', tinker: '#b0793a',
};
const HATS = ['wizard', 'sorcerer', 'warlock', 'summoner'];

export const HERO_SIZE = [20, 24];
export function heroSprite(cls, pose = 'stand') {
  const main = HERO_COLOURS[cls] ?? '#c23b3b';
  const skin = '#e0a878', dark = '#1b1626', hair = '#5a3620', steel = '#cfd6e6';
  if (pose === 'down') {
    return [[1, 20, 5, 3, skin], [1, 19, 5, 1, hair], [0, 20, 1, 3, hair], [6, 19, 8, 4, main], [14, 20, 5, 3, dark], [6, 22, 8, 1, dark]];
  }
  const out = [
    [7, 4, 7, 6, skin], [7, 3, 7, 2, hair], [12, 4, 3, 5, hair], [8, 6, 1, 2, dark], // face looks left
    [6, 10, 9, 7, main], [6, 15, 9, 1, dark], [13, 11, 2, 5, dark],
    [7, 17, 3, 5, dark], [11, 17, 3, 5, dark], [6, 21, 4, 2, main], [11, 21, 3, 2, main],
  ];
  if (HATS.includes(cls)) out.push([5, 3, 11, 1, main], [7, 1, 7, 2, main], [9, 0, 4, 1, main]);
  if (pose === 'attack') out.push([2, 11, 5, 2, skin], [1, 3, 1, 10, steel], [0, 11, 3, 1, '#8a6a3a']);
  else if (pose === 'defend') out.push([4, 11, 3, 2, skin], [3, 8, 2, 9, steel], [4, 9, 1, 7, main]);
  else out.push([4, 12, 3, 2, skin], [3, 6, 1, 9, steel], [2, 13, 3, 1, '#8a6a3a']);
  return out;
}

export const CONDUCTOR_SIZE = [44, 48];
export function conductorSprite({ raised, dark, phase, down }) {
  const coat = '#232a52', edge = '#3a4684', deep = '#141833', brass = '#d8a93a', bone = '#d9d3c0', ink = '#05060d';
  const glow = dark ? '#3a3a44' : raised === 'trap' ? '#ff5a36' : '#ffd866';
  const hot = dark ? '#22222a' : '#fff6cf';
  if (down) {
    return [[4, 42, 30, 5, coat], [4, 42, 30, 1, edge], [8, 40, 12, 2, deep], [30, 40, 8, 3, deep], [36, 43, 4, 3, brass], [14, 44, 2, 1, brass], [20, 44, 2, 1, brass]];
  }
  const out = [
    // long coat, widening to the floor
    [12, 16, 18, 8, coat], [11, 22, 20, 8, coat], [9, 30, 24, 8, coat], [7, 38, 28, 7, coat], [6, 44, 5, 3, coat], [14, 44, 6, 2, coat], [24, 44, 5, 4, coat], [31, 44, 5, 2, coat],
    [12, 16, 1, 8, edge], [11, 22, 1, 8, edge], [9, 30, 1, 8, edge], [7, 38, 1, 7, edge],
    [20, 18, 2, 27, deep], [27, 24, 2, 20, deep], [14, 32, 1, 12, deep],
    [18, 19, 1, 1, brass], [23, 19, 1, 1, brass], [18, 24, 1, 1, brass], [23, 24, 1, 1, brass], [18, 29, 1, 1, brass], [23, 29, 1, 1, brass],
    [10, 15, 6, 2, brass], [26, 15, 6, 2, brass], // epaulettes
    [16, 13, 10, 4, deep], // collar
  ];
  if (phase === 0) {
    out.push(
      [16, 7, 10, 8, bone], [16, 13, 10, 2, '#a9a28d'], [18, 9, 2, 3, ink], [23, 9, 2, 3, ink], [19, 13, 5, 1, ink], [21, 11, 1, 1, ink],
      [14, 5, 14, 2, deep], [15, 1, 12, 4, coat], [15, 4, 12, 1, brass], [20, 2, 2, 2, brass], [15, 1, 12, 1, edge],
    );
  } else {
    // cap gone: nothing under it but smoke and two lights
    out.push([18, 9, 7, 5, ink], [17, 5, 3, 4, '#1a1d38'], [22, 3, 4, 6, '#1a1d38'], [19, 1, 2, 4, '#11142b'], [19, 10, 1, 1, '#ff5a36'], [23, 10, 1, 1, '#ff5a36']);
  }
  // ticket punch in his far hand
  out.push([31, 18, 3, 9, coat], [32, 26, 3, 3, bone], [33, 29, 5, 1, '#aab2c8'], [33, 31, 5, 1, '#aab2c8'], [33, 29, 1, 3, '#aab2c8']);
  if (raised) {
    out.push([8, 8, 3, 11, coat], [8, 6, 3, 3, bone], [9, 4, 1, 2, brass], [6, 0, 7, 1, brass], [6, 1, 7, 5, glow], [8, 2, 3, 3, hot], [6, 6, 7, 1, brass]);
  } else {
    out.push([9, 18, 3, 9, coat], [8, 26, 3, 3, bone], [8, 29, 1, 1, brass], [5, 30, 7, 1, brass], [5, 31, 7, 6, glow], [7, 32, 3, 3, hot], [5, 37, 7, 1, brass]);
  }
  return out;
}
