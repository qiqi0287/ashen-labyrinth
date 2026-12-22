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

// S01–S05 were phase-2 shortcut shutters. Opening them never unlocked unique access
// (the plazas/hive were reachable elsewhere), so they are now permanent open passages
// instead of fake gates. Every door left interactive below controls real access.
export const PASS_THROUGH_DOOR_IDS = ['S01', 'S02', 'S03', 'S04', 'S05'];

// Boundary openings that are NOT controlled by an interactive door. Closing these turns
// the four open rooms and the Foundry annex into real rooms behind their existing gates.
// S05 (quench_court <-> e_plaza, h:23:19) stays open and is a pass-through passage.
export const EXTRA_GATE_ZONES = [
  {
    zone: 'bell_court',
    nameZh: '钟楼院',
    sealEdges: [
      ['v', 10, 21], // former east arch A01
      ['h', 7, 19],  // former existing open toward w_plaza
    ],
  },
  {
    zone: 'workshop_court',
    nameZh: '匠坊院',
    sealEdges: [
      ['v', 13, 9], // former east arch A02
    ],
  },
  {
    zone: 'quench_court',
    nameZh: '淬火井院',
    sealEdges: [
      ['v', 26, 20], // former east arch A03
    ],
  },
  {
    zone: 'muster_yard',
    nameZh: '堆场院',
    sealEdges: [
      ['v', 25, 5], // former east arch A04
      ['v', 22, 6], // former west open toward se_t2 (already part of the armory seal)
    ],
  },
  {
    zone: 'e_plaza',
    nameZh: '熔炉院（淬火井院侧翼）',
    sealEdges: [
      ['v', 22, 15],
      ['v', 27, 15],
      ['v', 22, 16],
      ['v', 27, 16],
      ['h', 23, 13],
      ['h', 24, 13],
      ['h', 25, 13],
      ['h', 26, 13],
    ],
  },
];
