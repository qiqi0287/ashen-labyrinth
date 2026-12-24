// Validate the fixed wall-torch table against the maze layout.
import { readFile, writeFile } from 'node:fs/promises';
import { SEALED_ARMORY_ROOMS, EXTRA_GATE_ZONES, PASS_THROUGH_DOOR_IDS } from '../../game/play/sealedRooms.js';
const data = JSON.parse(await readFile('game/data/torch_placements.json', 'utf8'));
const layout = JSON.parse(await readFile('tools/dania-maze/data/maze_layout_v2.json', 'utf8'));
const editableSeals = new Set([...SEALED_ARMORY_ROOMS.flatMap((r) => r.sealEdges), ...EXTRA_GATE_ZONES.flatMap((z) => z.sealEdges)].map((e) => e.join(':')));
const interactive = new Set([...(layout.interactive_doors || []), ...(layout.archways || [])].filter((d) => d.edge && d.edge[0] !== 'boundary').map((d) => d.edge.join(':')));
const tests = data.torches.map((t) => {
  const [kind, ix, iy] = t.edge;
  const wall = kind === 'v' ? !!(layout.walls.v[ix] && layout.walls.v[ix][iy]) : !!(layout.walls.h[ix] && layout.walls.h[ix][iy]);
  const normalOk = Array.isArray(t.normal) && t.normal.length === 2 && Math.abs(Math.abs(t.normal[0]) + Math.abs(t.normal[1]) - 1) < 1e-6;
  const center = kind === 'v' ? [ix * 3, (iy + .5) * 3] : [(ix + .5) * 3, iy * 3];
  const test = [center[0] + (kind === 'v' ? t.normal[0] * 1.5 : 0), center[1] + (kind === 'h' ? -t.normal[1] * 1.5 : 0)];
  return { id: t.id, edge: t.edge, zone: t.zone, wall, normalOk, notDoor: !interactive.has(t.edge.join(':')), notRuntimeSeal: !editableSeals.has(t.edge.join(':')), test, pass: wall && normalOk && !interactive.has(t.edge.join(':')) && !editableSeals.has(t.edge.join(':')) };
});
const zoneHits = {};
for (const z of (layout.zones || [])) {
  if (!z.rect_cells) continue;
  const r = z.rect_cells;
  const count = tests.filter((t) => t.test[0] >= r[0] * 3 && t.test[0] < (r[1] + 1) * 3 && t.test[1] >= r[2] * 3 && t.test[1] < (r[3] + 1) * 3).length;
  zoneHits[z.id] = { type: z.type, count };
}
const primaryMissing = (layout.zones || []).filter((z) => ['open_room', 'landmark_plaza', 'armory', 'supply', 'drop_court', 'evac', 'evac_link', 'hive', 'hive_throat'].includes(z.type) && z.rect_cells && !zoneHits[z.id].count).map((z) => z.id);
const report = {
  generatedAt: new Date().toISOString(),
  declaredCount: data.count,
  actualCount: data.torches.length,
  tablePath: 'game/data/torch_placements.json',
  geometryCheck: { allTorchesOnWall: tests.every((t) => t.wall), allNormalsValid: tests.every((t) => t.normalOk), noneOnDoorOrSeal: tests.every((t) => t.notDoor && t.notRuntimeSeal), allPass: tests.every((t) => t.pass) },
  primaryZoneMissingTorches: primaryMissing,
  primaryZoneTorchCounts: Object.fromEntries(Object.entries(zoneHits).filter(([id, z]) => ['open_room', 'landmark_plaza', 'armory', 'supply', 'drop_court', 'evac', 'evac_link', 'hive', 'hive_throat'].includes(z.type))),
  fixedTable: true,
};
console.log(JSON.stringify({ count: report.actualCount, geometryCheck: report.geometryCheck, primaryMissing, primaryZoneTorchCounts: report.primaryZoneTorchCounts }, null, 2));
await writeFile('docs/game/torch_placement_check.json', JSON.stringify(report, null, 2));
