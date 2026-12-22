// Two existing 2x2 armory rooms are turned into door-sealed vaults at runtime.
// The maze GLB keeps its original open archways, so the game injects these wall
// segments (collision + visuals) and leaves only the armory shutter as an entrance.
// Edge coordinates use the maze layout system: ['v' | 'h', ix, iy] in 3 m cells.
// x0..x1/y0..y1 are layout metres (cells [9,10] x [23,24] etc.).
export const SEALED_ARMORY_ROOMS = [
  {
    zone: 'nw_t2',
    nameZh: '西北封闭军械室',
    doorId: 'S06',
    chestId: 'chest_armory_nw',
    boundsM: [27, 69, 33, 75],
    sealEdges: [
      ['v', 9, 23],
      ['v', 11, 24],
      ['h', 9, 25],
      ['h', 10, 25],
    ],
  },
  {
    zone: 'se_t2',
    nameZh: '东南封闭军械室',
    doorId: 'S07',
    chestId: 'chest_armory_se',
    boundsM: [60, 18, 66, 24],
    sealEdges: [
      ['v', 20, 6],
      ['v', 22, 6],
      ['h', 20, 6],
      ['h', 21, 6],
    ],
  },
];
