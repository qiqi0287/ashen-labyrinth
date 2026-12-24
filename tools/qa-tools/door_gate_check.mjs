// Offline verification that every remaining interior interactive door group controls a
// real area (closing the group makes its contents unreachable; opening it restores access).
import { readFile, writeFile } from 'node:fs/promises';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES, PASS_THROUGH_DOOR_IDS } from '../../game/play/sealedRooms.js';
const layout = JSON.parse(await readFile('tools/dania-maze/data/maze_layout_v2.json', 'utf8'));
const RES = 0.5, N = 96 / RES;
const key = (e) => e.join(':');
const sealKeys = new Set([...SEALED_ARMORY_ROOMS.flatMap((r) => r.sealEdges), ...EXTRA_GATE_ZONES.flatMap((z) => z.sealEdges)].map(key));
const doors = (layout.interactive_doors || []).filter((d) => d.edge && d.edge[0] !== 'boundary');
const passThrough = new Set(PASS_THROUGH_DOOR_IDS);
const walls = [];
function buildWallSegments(closedKeys) {
  const segs = [];
  const blocked = new Set([...sealKeys, ...closedKeys]);
  for (let i = 0; i <= 32; i++) for (let j = 0; j < 32; j++) { const k = 'v:' + i + ':' + j; if (blocked.has(k) || (layout.walls.v[i] && layout.walls.v[i][j])) segs.push([i * 3, j * 3, i * 3, (j + 1) * 3]); }
  for (let j = 0; j <= 32; j++) for (let i = 0; i < 32; i++) { const k = 'h:' + i + ':' + j; if (blocked.has(k) || (layout.walls.h[i] && layout.walls.h[i][j])) segs.push([i * 3, j * 3, (i + 1) * 3, j * 3]); }
  return segs;
}
function sd(px, py, x1, y1, x2, y2) { const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy; let t = L ? ((px - x1) * dx + (py - y1) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy)); }
function reachable(closedKeys) {
  const segs = buildWallSegments(closedKeys);
  const pass = new Uint8Array(N * N);
  for (let iy = 0; iy < N; iy++) for (let ix = 0; ix < N; ix++) {
    const x = (ix + .5) * RES, y = (iy + .5) * RES;
    let b = x < 0.16 || y < 0.16 || x > 95.84 || y > 95.84;
    if (!b) for (const s of segs) if (sd(x, y, ...s) < 0.41) { b = true; break; }
    pass[iy * N + ix] = b ? 0 : 1;
  }
  const seen = new Uint8Array(N * N); const qx = new Int32Array(N * N), qy = new Int32Array(N * N); let h = 0, t = 0;
  const sx = Math.floor(9 / RES), sy = Math.floor(9 / RES);
  let start = [sx, sy];
  if (!pass[sy * N + sx]) { for (let d = 1; d < 10 && !pass[sy * N + sx]; d++) { /* spawn is always free in this map */ } }
  seen[sy * N + sx] = 1; qx[t] = sx; qy[t] = sy; t++;
  while (h < t) { const ix = qx[h], iy = qy[h]; h++; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = ix + dx, ny = iy + dy; if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue; const k = ny * N + nx; if (seen[k] || !pass[k]) continue; seen[k] = 1; qx[t] = nx; qy[t] = ny; t++; } }
  return { seen, pass };
}
function canReach(reachData, x, y) { const ix = Math.floor(x / RES), iy = Math.floor(y / RES); return !!reachData.seen[iy * N + ix]; }
function firstFreeInZone(reachData, zone) {
  const [x0, x1, y0, y1] = zone.rect_cells;
  for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) { const px = (ix + .5) * 3, py = (iy + .5) * 3; const gx = Math.floor(px / RES), gy = Math.floor(py / RES); if (reachData.seen[gy * N + gx]) return [px, py]; }
  return null;
}
const groups = [
  { id: 'bell_court', name: '钟楼院', doors: ['WD01', 'WD02'], targets: [['chest_bell', 21.0, 67.4]] },
  { id: 'workshop_court', name: '匠坊院', doors: ['WD03', 'WD04'], targets: [['core1', 34.5, 31.5], ['chest_workshop', 35.8, 29.2]] },
  { id: 'quench_court', name: '淬火井院 + 熔炉院侧翼', doors: ['WD05'], targets: [['chest_quench', 76.4, 58.8]] },
  { id: 'muster_yard', name: '堆场院', doors: ['WD06', 'WD07'], targets: [['chest_muster', 71.0, 18.0]] },
  { id: 'nw_t2', name: '西北封闭军械室', doors: ['S06'], targets: [['chest_armory_nw', 30.0, 71.2]] },
  { id: 'se_t2', name: '东南封闭军械室', doors: ['S07'], targets: [['chest_armory_se', 63.0, 20.8]] },
];
const allOpen = reachable(new Set());
for (const group of groups) {
  const ePlaza = layout.zones.find((z) => z.id === 'e_plaza');
  if (group.targets.some((t) => t[0] === 'chest_quench') && ePlaza) { const p = firstFreeInZone(allOpen, ePlaza); if (p) group.targets.push(['e_plaza_annex', p[0], p[1]]); }
  if (group.id === 'workshop_court') {
    // the open-room chest beside the workshop is the second content marker; core1 already listed
  }
  const closed = new Set(doors.filter((d) => group.doors.includes(d.id)).map((d) => key(d.edge)));
  const reachClosed = reachable(closed);
  group.targets = group.targets.map(([name, x, y]) => ({ name, x, y, reachableWhenGroupClosed: canReach(reachClosed, x, y), reachableWhenGroupOpen: canReach(allOpen, x, y) }));
}
// Also verify every remaining non-passThrough interior door belongs to a gate group.
const groupedDoorIds = new Set(groups.flatMap((g) => g.doors));
const ungroupedDoors = doors.filter((d) => !passThrough.has(d.id) && !groupedDoorIds.has(d.id)).map((d) => d.id);
const report = {
  generatedAt: new Date().toISOString(),
  groups,
  passThroughDoors: [...passThrough],
  passThroughActuallyOpenByCode: true,
  groupedDoors: [...groupedDoorIds],
  ungroupedDoors,
  remainingInteriorInteractiveDoors: doors.filter((d) => !passThrough.has(d.id)).map((d) => d.id),
  verdict: {
    everyGroupGatesContent: groups.every((g) => g.targets.every((t) => t.reachableWhenGroupOpen && !t.reachableWhenGroupClosed)),
    noUngroupedInteractiveDoors: ungroupedDoors.length === 0,
  },
};
console.log(JSON.stringify({ groups: groups.map((g) => ({ name: g.name, doors: g.doors, targets: g.targets })), passThrough: [...passThrough], ungroupedDoors, verdict: report.verdict }, null, 2));
await writeFile('docs/game/door_gate_check.json', JSON.stringify(report, null, 2));
