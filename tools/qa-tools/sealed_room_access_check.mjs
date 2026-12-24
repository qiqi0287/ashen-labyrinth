// Verify that the two sealed armory vaults are reachable only through their own armory doors.
// Uses the same 3 m layout edge grid as the game and the runtime seal data from sealedRooms.js.
import { readFile, writeFile } from 'node:fs/promises';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES } from '../../game/play/sealedRooms.js';

const layout = JSON.parse(await readFile('tools/dania-maze/data/maze_layout_v2.json', 'utf8'));
const RES = 0.5, N = Math.round(96 / RES);
const WALL_HALF = 0.25, RAW_R = 0.16;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const key = (e) => e.join(':');

// Layout edge to a wall segment (only used for sealing closed edges).
function edgeSeg([type, ix, iy]) {
  return type === 'v' ? [ix * 3, iy * 3, ix * 3, (iy + 1) * 3] : [ix * 3, iy * 3, (ix + 1) * 3, iy * 3];
}
const sealKeys = new Set([...SEALED_ARMORY_ROOMS.flatMap((r) => r.sealEdges.map(key)), ...EXTRA_GATE_ZONES.flatMap((z) => z.sealEdges.map(key))]);
const armoryDoorKeys = new Set(SEALED_ARMORY_ROOMS.map((r) => {
  const d = layout.interactive_doors.find((x) => x.id === r.doorId);
  return d && d.edge ? key(d.edge) : null;
}).filter(Boolean));

function wallSegments({ closeArmoryDoors = false } = {}) {
  const segs = [];
  const add = (e) => segs.push(edgeSeg(e));
  for (let i = 0; i <= 32; i++) {
    const row = layout.walls.v[i];
    for (let j = 0; j < 32; j++) {
      const k = ['v', i, j].join(':');
      if ((row && row[j]) || sealKeys.has(k) || (closeArmoryDoors && armoryDoorKeys.has(k))) add(['v', i, j]);
    }
  }
  for (let j = 0; j <= 32; j++) {
    for (let i = 0; i < 32; i++) {
      const h = layout.walls.h[i];
      const k = ['h', i, j].join(':');
      if ((h && h[j]) || sealKeys.has(k) || (closeArmoryDoors && armoryDoorKeys.has(k))) add(['h', i, j]);
    }
  }
  return segs;
}
function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
  let t = L > 0 ? ((px - x1) * dx + (py - y1) * dy) / L : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
function run(segments, targets) {
  const blocked = (x, y) => {
    if (x < 0 || x > 96 || y < 0 || y > 96) return true;
    for (const s of segments) if (segDist(x, y, s[0], s[1], s[2], s[3]) < WALL_HALF + RAW_R) return true;
    return false;
  };
  const passable = new Uint8Array(N * N);
  for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) passable[iy * N + ix] = blocked((ix + 0.5) * RES, (iy + 0.5) * RES) ? 0 : 1;
  const nearest = (x, y) => {
    const cx = Math.floor(x / RES), cy = Math.floor(y / RES);
    if (passable[cy * N + cx]) return [cx, cy];
    let best = null, bd = Infinity;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const ix = cx + dx, iy = cy + dy;
      if (ix < 0 || iy < 0 || ix >= N || iy >= N || !passable[iy * N + ix]) continue;
      const d = Math.hypot((ix + 0.5) * RES - x, (iy + 0.5) * RES - y);
      if (d < bd) { bd = d; best = [ix, iy]; }
    }
    return best;
  };
  const start = nearest(9, 9);
  const dist = new Int32Array(N * N).fill(-1);
  const qx = new Int32Array(N * N), qy = new Int32Array(N * N);
  let head = 0, tail = 0;
  dist[start[1] * N + start[0]] = 0; qx[tail] = start[0]; qy[tail] = start[1]; tail++;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (head < tail) {
    const ix = qx[head], iy = qy[head]; head++;
    const base = dist[iy * N + ix];
    for (const [dx, dy] of dirs) {
      const nx = ix + dx, ny = iy + dy;
      if (nx < 0 || ny < 0 || nx >= N || ny >= N || !passable[ny * N + nx] || dist[ny * N + nx] !== -1) continue;
      dist[ny * N + nx] = base + 1; qx[tail] = nx; qy[tail] = ny; tail++;
    }
  }
  return Object.fromEntries(Object.entries(targets).map(([name, xy]) => {
    const c = nearest(xy[0], xy[1]);
    return [name, { target: xy, reachable: !!c && dist[c[1] * N + c[0]] >= 0, pathCells: c ? dist[c[1] * N + c[0]] : -1 }];
  }));
}
// The only remaining boundary gaps of each sealed room should be its armory door edge.
const openings = {};
for (const room of SEALED_ARMORY_ROOMS) {
  const [x0, x1, y0, y1] = layout.zones.find((z) => z.id === room.zone).rect_cells;
  const edges = [];
  for (let j = y0; j <= y1; j++) edges.push(['v', x0, j], ['v', x1 + 1, j]);
  for (let i = x0; i <= x1; i++) edges.push(['h', i, y0], ['h', i, y1 + 1]);
  const gaps = edges.filter((e) => {
    const k = key(e);
    const row = layout.walls[e[0]];
    const wall = e[0] === 'v' ? (row[e[1]] && row[e[1]][e[2]]) : (row[e[1]] && row[e[1]][e[2]]);
    return !wall && !sealKeys.has(k);
  });
  openings[room.zone] = gaps.map(key);
}
const targets = {
  spawn: [9, 9],
  armory_nw: [30, 71.2],
  armory_se: [63, 20.8],
  chest_bell: [21, 67.4],
  chest_workshop: [35.8, 29.2],
  evac: [48, 2.3],
};
const open = run(wallSegments({ closeArmoryDoors: false }), targets);
const closed = run(wallSegments({ closeArmoryDoors: true }), targets);
const report = {
  generatedAt: new Date().toISOString(),
  armoryRooms: SEALED_ARMORY_ROOMS.map((r) => ({ zone: r.zone, doorId: r.doorId, chestId: r.chestId, sealEdges: r.sealEdges.map(key), remainingBoundaryOpenings: openings[r.zone], expectedDoorEdge: (layout.interactive_doors.find((d) => d.id === r.doorId) || {}).edge })),
  withArmoryDoorsOpen: open,
  withArmoryDoorsClosed: closed,
  verdict: {
    onlyDoorOpenings: SEALED_ARMORY_ROOMS.every((r) => openings[r.zone].length === 1 && openings[r.zone][0] === layout.interactive_doors.find((d) => d.id === r.doorId).edge.join(':')),
    closedArmoryChestsUnreachable: !closed.armory_nw.reachable && !closed.armory_se.reachable,
    openArmoryChestsReachable: open.armory_nw.reachable && open.armory_se.reachable,
    otherChestsStillReachableWhenClosed: closed.chest_bell.reachable && closed.chest_workshop.reachable && closed.evac.reachable,
  },
};
console.log(JSON.stringify(report, null, 2));
await writeFile('docs/game/sealed_room_access_check.json', JSON.stringify(report, null, 2));
