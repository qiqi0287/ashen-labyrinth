import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeStoneTexture } from './environment.js';

// Runtime expansion of the central Core Spire into an enterable tower.
// All coordinates are local to the tower centre unless suffixed with World.
export const CORE_TOWER_TOP_Y = 8.4;
export const CORE_TOWER_CENTER_M = [48, 48];
export const CORE_TOWER = {
  centerM: CORE_TOWER_CENTER_M,
  centerWorld: { x: 96, z: -96 },
  outerHalf: 9.6,
  innerHalf: 8.95,
  wallThickness: 0.65,
  wallHeight: 15.0,
  doorHalf: 1.5,
  doorHeight: 3.5,
  midY: 4.2,
  topY: CORE_TOWER_TOP_Y,
  stairs: [
    { id: 'stairs_west', xMin: -8.95, xMax: -7.25, zMin: -1.0, zMax: 8.0, baseY: 0, topY: 4.2 },
    { id: 'stairs_east', xMin: 7.25, xMax: 8.95, zMin: -8.0, zMax: 1.0, baseY: 4.2, topY: CORE_TOWER_TOP_Y },
  ],
  floors: [
    { y: 4.2, rects: [
      [-7.25, 8.95, -8.95, 8.95],
      [-8.95, -7.25, -8.95, -1.0],
      [-8.95, -7.25, 8.0, 8.95],
    ] },
    { y: CORE_TOWER_TOP_Y, rects: [
      [-8.95, 7.25, -8.95, 8.95],
      [7.25, 8.95, -8.95, -8.0],
      [7.25, 8.95, 1.0, 8.95],
    ] },
  ],
};

function towerMaterialSet() {
  const wallTex = makeStoneTexture(20261231, ['#716a5f', '#5d574e', '#81786b', '#534d45'], '#211c18', false);
  wallTex.repeat.set(3.0, 2.4);
  const floorTex = makeStoneTexture(20261232, ['#54524d', '#43413d', '#605c54', '#3b3936'], '#1b1816', true);
  floorTex.repeat.set(4.0, 4.0);
  const stairTex = makeStoneTexture(20261233, ['#666057', '#4e4a43', '#746c5e'], '#211d19', false);
  stairTex.repeat.set(1.6, 1.6);
  const mat = {};
  const std = (key, options) => { mat[key] = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.04, ...options }); };
  std('wall', { map: wallTex });
  std('floor', { map: floorTex, roughness: 0.88 });
  std('stair', { map: stairTex });
  std('dark', { color: 0x2b2824, roughness: 0.93, metalness: 0.05 });
  std('wood', { color: 0x382416, roughness: 0.82, metalness: 0.02 });
  std('gold', { color: 0xa47c39, roughness: 0.34, metalness: 0.82, emissive: 0x2a1602, emissiveIntensity: 0.35 });
  std('glowWarm', { color: 0xffb45e, emissive: 0xff8a32, emissiveIntensity: 2.4, roughness: 0.6, toneMapped: false });
  std('glowCyan', { color: 0x8fdcff, emissive: 0x4acbff, emissiveIntensity: 1.9, roughness: 0.6, toneMapped: false });
  return mat;
}

export function coreTowerHeightAt(tower, worldX, worldZ, fromY = 0) {
  if (!tower) return 0;
  const x = worldX - tower.center.x;
  const z = worldZ - tower.center.z;
  const candidates = [0];
  for (const floor of tower.floors || []) {
    for (const r of floor.rects) {
      if (x >= r[0] && x <= r[1] && z >= r[2] && z <= r[3]) { candidates.push(floor.y); break; }
    }
  }
  for (const s of tower.stairs || []) {
    if (x < s.xMin || x > s.xMax || z < s.zMin || z > s.zMax) continue;
    const t = Math.min(1, Math.max(0, (s.zMax - z) / (s.zMax - s.zMin)));
    candidates.push(s.baseY + (s.topY - s.baseY) * t);
  }
  const limit = fromY + 0.5 + 1e-5;
  let best = 0;
  for (const h of candidates) if (h <= limit && h > best) best = h;
  return best;
}

export function setupCoreTower({ scene, mazeScene, solids, pickables, center }) {
  const cfg = CORE_TOWER;
  const cWorld = center || cfg.centerWorld;
  const group = new THREE.Group();
  group.name = 'Ashen_CoreTower';
  group.position.set(cWorld.x, 0, cWorld.z);
  const mats = towerMaterialSet();
  const buckets = new Map();
  const pushGeo = (key, geo) => {
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(geo);
  };
  const composeMatrix = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
    new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
  const addBox = (key, w, h, d, x, y, z, rot = null) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rot) g.applyMatrix4(composeMatrix(x, y, z, rot.rx || 0, rot.ry || 0, rot.rz || 0));
    else g.translate(x, y, z);
    pushGeo(key, g);
  };
  const addGeometry = (key, geo, x, y, z, rot = null) => {
    if (rot) geo.applyMatrix4(composeMatrix(x, y, z, rot.rx || 0, rot.ry || 0, rot.rz || 0));
    else geo.translate(x, y, z);
    pushGeo(key, geo);
  };
  const addCylinder = (key, radiusTop, radiusBottom, height, x, y, z, segments = 12) => {
    addGeometry(key, new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), x, y, z);
  };
  const addBeam = (key, a, b, radius = 0.035, segments = 6) => {
    const from = new THREE.Vector3(a[0], a[1], a[2]);
    const to = new THREE.Vector3(b[0], b[1], b[2]);
    const dir = to.clone().sub(from);
    const len = dir.length();
    if (len < 0.01) return;
    const geo = new THREE.CylinderGeometry(radius, radius, len, segments);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    const m = new THREE.Matrix4().compose(from.clone().addScaledVector(dir, len * 0.5), q, new THREE.Vector3(1, 1, 1));
    geo.applyMatrix4(m);
    pushGeo(key, geo);
  };

  const half = cfg.outerHalf, t = cfg.wallThickness, H = cfg.wallHeight;
  const inner = half - t;
  const doorH = cfg.doorHalf;
  // Outer retaining walls with a 3 m wide south portal.
  addBox('wall', t, H, 2 * half, -(half - t * 0.5), H * 0.5, 0);
  // East wall: a second open portal at z=0 so the tower can be entered from either side.
  addBox('wall', t, H, half - doorH, half - t * 0.5, H * 0.5, -(doorH + (half - doorH) * 0.5));
  addBox('wall', t, H, half - doorH, half - t * 0.5, H * 0.5, doorH + (half - doorH) * 0.5);
  addBox('wall', t, H - cfg.doorHeight, doorH * 2, half - t * 0.5, cfg.doorHeight + (H - cfg.doorHeight) * 0.5, 0);
  addBox('wall', inner * 2, H, t, 0, H * 0.5, -(half - t * 0.5));
  const sideW = half - doorH;
  addBox('wall', sideW, H, t, -(doorH + sideW * 0.5), H * 0.5, half - t * 0.5);
  addBox('wall', sideW, H, t, doorH + sideW * 0.5, H * 0.5, half - t * 0.5);
  addBox('wall', doorH * 2, H - cfg.doorHeight, t, 0, cfg.doorHeight + (H - cfg.doorHeight) * 0.5, half - t * 0.5);

  // Explicit ground-floor entrance apron: a shallow pair of dark stone steps gives the doorway presence.
  addBox('dark', 4.2, 0.18, 0.9, 0, 0.09, half + 0.36);
  addBox('dark', 3.7, 0.16, 0.65, 0, 0.26, half + 0.18);
  addBox('dark', 0.9, 0.18, 4.2, half + 0.36, 0.09, 0);
  addBox('dark', 0.65, 0.16, 3.7, half + 0.18, 0.26, 0);
  // Portal jambs, lintel and gold trim (south and east portals).
  for (const sx of [-1, 1]) {
    addBox('dark', 0.38, 4.1, 0.34, sx * (doorH + 0.18), 2.05, half + 0.03);
    addBox('gold', 0.42, 0.18, 0.38, sx * (doorH + 0.18), 4.08, half + 0.04);
    addBox('dark', 0.34, 4.1, 0.38, half + 0.03, 2.05, sx * (doorH + 0.18));
    addBox('gold', 0.38, 0.18, 0.42, half + 0.04, 4.08, sx * (doorH + 0.18));
  }
  addBox('gold', doorH * 2 + 0.4, 0.16, 0.3, 0, cfg.doorHeight + 0.2, half + 0.02);
  addBox('gold', 0.3, 0.16, doorH * 2 + 0.4, half + 0.02, cfg.doorHeight + 0.2, 0);
  // Diamond sigils above the portal and on the other outer faces.
  for (const [x, z, ry] of [[0, half + 0.045, 0], [0, -(half + 0.045), 0], [half + 0.045, 0, Math.PI / 2], [-(half + 0.045), 0, Math.PI / 2]]) {
    addBox('glowWarm', 0.62, 0.62, 0.055, x, x === 0 ? H * 0.58 : H * 0.52, z, { ry, rz: Math.PI / 4 });
  }
  // Tower body gold course bands at each interior floor level.
  for (const y of [cfg.midY, cfg.topY, H - 2.0]) {
    addBox('gold', 2 * half + 0.12, 0.12, 0.10, 0, y, half + 0.02);
    addBox('gold', 2 * half + 0.12, 0.12, 0.10, 0, y, -(half + 0.02));
    addBox('gold', 0.10, 0.12, 2 * half + 0.12, half + 0.02, y, 0);
    addBox('gold', 0.10, 0.12, 2 * half + 0.12, -(half + 0.02), y, 0);
  }
  // Warm slit windows in the lower/middle storeys; cool runes in the top chamber.
  for (const sx of [-1, 1]) {
    for (const y of [5.7, 10.2]) {
      for (const sz of [-4.6, 4.6]) {
        addBox('dark', 0.12, 2.6, 0.46, sx * (half + 0.008), y, sz);
        addBox(y < 9 ? 'glowWarm' : 'glowCyan', 0.06, 2.25, 0.28, sx * (half + 0.082), y, sz);
      }
    }
  }
  for (const y of [5.7, 10.2]) {
    for (const sx of [-4.6, 4.6]) {
      addBox('dark', 0.46, 2.6, 0.12, sx, y, -(half + 0.008));
      addBox(y < 9 ? 'glowWarm' : 'glowCyan', 0.28, 2.25, 0.06, sx, y, -(half + 0.082));
    }
  }

  // Corner turrets/pylons: make the landmark read as an expanded, tall fortress rather than a box.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = sx * (half + 0.55), pz = sz * (half + 0.55);
    addBox('dark', 1.35, 17.4, 1.35, px, 8.7, pz);
    addBox('wall', 1.1, 15.6, 1.1, px, 8.7, pz);
    for (const y of [4.2, 8.4, 12.6, 16.8]) addBox('gold', 1.47, 0.14, 1.47, px, y, pz);
    addGeometry('dark', new THREE.ConeGeometry(1.0, 2.3, 4), px, 18.55, pz, { ry: Math.PI / 4 });
    addGeometry('glowWarm', new THREE.SphereGeometry(0.16, 10, 7), px, 20.0, pz);
    // battlements on each outer wall between the turrets
    for (let k = -3; k <= 3; k++) {
      const p = k * 2.3;
      addBox('wall', 1.15, 0.95, 0.52, p, H + 0.375, -(half - t * 0.5));
      addBox('wall', 1.15, 0.95, 0.52, p, H + 0.375, half - t * 0.5);
      addBox('wall', 0.52, 0.95, 1.15, -(half - t * 0.5), H + 0.375, p);
      addBox('wall', 0.52, 0.95, 1.15, half - t * 0.5, H + 0.375, p);
    }
  }

  // Floor decks (with stairwell openings) and stair flights.
  for (const floor of cfg.floors) {
    for (const r of floor.rects) {
      const w = r[1] - r[0], d = r[3] - r[2];
      addBox('floor', w, 0.28, d, (r[0] + r[1]) * 0.5, floor.y - 0.14, (r[2] + r[3]) * 0.5);
      // Gold nosing strips along the long edges of each deck piece.
      addBox('gold', w, 0.06, 0.07, (r[0] + r[1]) * 0.5, floor.y + 0.02, r[2] + 0.035);
      addBox('gold', w, 0.06, 0.07, (r[0] + r[1]) * 0.5, floor.y + 0.02, r[3] - 0.035);
    }
  }
  for (const s of cfg.stairs) {
    const steps = 28;
    const run = s.zMax - s.zMin;
    const rise = s.topY - s.baseY;
    const stepRun = run / steps;
    const stepRise = rise / steps;
    for (let i = 0; i < steps; i++) {
      const top = s.baseY + (i + 1) * stepRise;
      const zCenter = s.zMax - (i + 0.5) * stepRun;
      addBox('stair', s.xMax - s.xMin, top - s.baseY, stepRun + 0.012, (s.xMin + s.xMax) * 0.5, (s.baseY + top) * 0.5, zCenter);
      if (i % 4 === 0) addBox('gold', s.xMax - s.xMin, 0.025, 0.04, (s.xMin + s.xMax) * 0.5, top + 0.013, zCenter - stepRun * 0.5 + 0.02);
    }
    // Solid balustrades and handrails on both sides of the flight.
    for (const x of [s.xMin + 0.075, s.xMax - 0.075]) {
      addBeam('wood', [x, s.baseY + 0.98, s.zMax - 0.12], [x, s.topY + 0.98, s.zMin + 0.12], 0.045);
      addBeam('gold', [x, s.baseY + 0.53, s.zMax - 0.12], [x, s.topY + 0.53, s.zMin + 0.12], 0.022);
      for (let k = 0; k <= 5; k++) {
        const f = k / 5;
        const py = s.baseY + rise * f;
        const pz = s.zMax + (s.zMin - s.zMax) * f;
        addBox('wood', 0.075, 0.98, 0.075, x, py + 0.49, pz);
      }
    }
  }
  // Guard rails around the stairwell openings on the middle and top decks.
  const rail = (x1, z1, x2, z2, y) => {
    addBeam('gold', [x1, y + 0.94, z1], [x2, y + 0.94, z2], 0.045);
    const len = Math.hypot(x2 - x1, z2 - z1);
    const n = Math.max(2, Math.ceil(len / 1.6));
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      addBox('wood', 0.08, 0.94, 0.08, x1 + (x2 - x1) * f, y + 0.47, z1 + (z2 - z1) * f);
    }
  };
  rail(-7.23, -1.0, -7.23, 8.0, cfg.midY);
  rail(-8.95, 8.0, -7.23, 8.0, cfg.midY);
  rail(7.23, -8.0, 7.23, 1.0, cfg.topY);
  rail(7.23, 1.0, 8.95, 1.0, cfg.topY);

  // Top-chamber core dais and four candle/ember bowls.
  addCylinder('dark', 1.05, 1.2, 0.26, 0, cfg.topY + 0.13, 0, 20);
  addCylinder('gold', 1.1, 1.1, 0.08, 0, cfg.topY + 0.28, 0, 24);
  addCylinder('floor', 0.72, 0.86, 0.18, 0, cfg.topY + 0.41, 0, 18);
  addGeometry('gold', new THREE.TorusGeometry(0.9, 0.04, 8, 32), 0, cfg.topY + 0.34, 0, { rx: Math.PI / 2 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * 5.1, cz = sz * 5.1;
    addCylinder('dark', 0.22, 0.32, 0.88, cx, cfg.topY + 0.44, cz, 10);
    addCylinder('gold', 0.43, 0.43, 0.12, cx, cfg.topY + 0.88, cz, 14);
    addGeometry('glowWarm', new THREE.SphereGeometry(0.2, 10, 8), cx, cfg.topY + 1.08, cz);
  }

  // Ground-floor and middle-storey ember braziers (visual anchors for the added interior lights).
  for (const [lx, lz, ly] of [[-6.3, 4.8, 0], [6.3, -4.8, 0], [-6.3, -4.8, 4.2], [6.3, 4.8, 4.2]]) {
    addCylinder('dark', 0.18, 0.26, 0.75, lx, ly + 0.375, lz, 10);
    addCylinder('gold', 0.34, 0.34, 0.10, lx, ly + 0.80, lz, 14);
    addGeometry('glowWarm', new THREE.SphereGeometry(0.16, 10, 8), lx, ly + 1.0, lz);
  }
  // Wooden ceiling beams under the middle deck for interior scale.
  for (let k = -3; k <= 3; k++) {
    const z = k * 2.4;
    addBox('wood', inner * 2 - 0.4, 0.18, 0.22, 0, cfg.midY - 0.37, z);
  }

  // Entrance torches flanking both portals (emissive bowls; lighting is provided by the room lights).
  for (const sx of [-1, 1]) {
    addCylinder('dark', 0.16, 0.22, 2.0, sx * 3.2, 1.0, half + 0.85, 8);
    addCylinder('gold', 0.28, 0.28, 0.10, sx * 3.2, 2.05, half + 0.85, 12);
    addGeometry('glowWarm', new THREE.SphereGeometry(0.17, 10, 8), sx * 3.2, 2.28, half + 0.85);
    addCylinder('dark', 0.16, 0.22, 2.0, half + 0.85, 1.0, sx * 3.2, 8);
    addCylinder('gold', 0.28, 0.28, 0.10, half + 0.85, 2.05, sx * 3.2, 12);
    addGeometry('glowWarm', new THREE.SphereGeometry(0.17, 10, 8), half + 0.85, 2.28, sx * 3.2);
  }

  // Merge every material bucket into one draw call per material.
  const pickMeshes = [];
  for (const [key, geos] of buckets) {
    if (!geos.length) continue;
    const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
    if (!merged) { console.warn('[ashen] core tower merge failed for', key); continue; }
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, mats[key]);
    mesh.name = 'CoreTower_' + key;
    mesh.castShadow = key !== 'glowWarm' && key !== 'glowCyan';
    mesh.receiveShadow = key !== 'glowWarm' && key !== 'glowCyan';
    group.add(mesh);
    pickMeshes.push(mesh);
  }
  scene.add(group);

  // Interior point lights: these are intentional additions, independent of the fixed outdoor torch pool.
  const lights = [];
  for (const [lx, ly, lz, intensity, dist] of [[0, 3.0, 2.4, 18, 18], [-1.0, 7.1, -1.5, 16, 17], [0, 11.2, 0, 22, 20]]) {
    const light = new THREE.PointLight(0xffb268, intensity, dist, 1.8);
    light.position.set(lx, ly, lz);
    light.castShadow = false;
    group.add(light);
    lights.push(light);
  }

  // Hide the old non-enterable landmark mesh and remove its collider and pick entries.
  const oldMeshes = [];
  const oldNode = mazeScene.getObjectByName('SM_Landmark_CoreSpire');
  if (oldNode) {
    oldNode.visible = false;
    oldNode.traverse((o) => { if (o.isMesh) oldMeshes.push(o); });
  }
  const oldSet = new Set(oldMeshes);
  for (let i = pickables.length - 1; i >= 0; i--) if (oldSet.has(pickables[i])) pickables.splice(i, 1);
  for (let i = solids.length - 1; i >= 0; i--) if (solids[i].tag === 'landmark:core_spire') solids.splice(i, 1);

  // Add the new walls/pylons to the shared collision list.
  const addSolidLocal = (minX, maxX, minZ, maxZ, yMin, yMax, tag) => {
    solids.push({ type: 'box', minX: cWorld.x + minX, maxX: cWorld.x + maxX, minZ: cWorld.z + minZ, maxZ: cWorld.z + maxZ, yMin, yMax, tag });
  };
  addSolidLocal(-half, -inner, -half, half, 0, H, 'tower:west');
  addSolidLocal(inner, half, -half, -doorH, 0, H, 'tower:east_n');
  addSolidLocal(inner, half, doorH, half, 0, H, 'tower:east_s');
  addSolidLocal(inner, half, -doorH, doorH, cfg.doorHeight, H, 'tower:east_lintel');
  addSolidLocal(-inner, inner, -half, -inner, 0, H, 'tower:north');
  addSolidLocal(-half, -doorH, inner, half, 0, H, 'tower:south_w');
  addSolidLocal(doorH, half, inner, half, 0, H, 'tower:south_e');
  addSolidLocal(-doorH, doorH, inner, half, cfg.doorHeight, H, 'tower:south_lintel');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const px = sx * (half + 0.55), pz = sz * (half + 0.55);
    addSolidLocal(px - 0.7, px + 0.7, pz - 0.7, pz + 0.7, 0, 17.4, 'tower:pylon');
  }
  // Low dais collider at the top so the player cannot walk through the core pedestal.
  solids.push({ type: 'circle', x: cWorld.x, z: cWorld.z, r: 0.9, yMin: cfg.topY, yMax: cfg.topY + 0.5, tag: 'tower:dais' });
  // Add new meshes to the picking set (walls block click-through; no extra gameplay target markers).
  for (const mesh of pickMeshes) pickables.push(mesh);

  const tower = {
    group, center: cWorld, centerM: cfg.centerM, outerHalf: half, innerHalf: inner, wallHeight: H,
    midY: cfg.midY, topY: cfg.topY, topYValue: cfg.topY, stairs: cfg.stairs, floors: cfg.floors,
    lights, pickMeshes, oldMeshes: oldMeshes.length,
  };
  console.info('[ashen] core tower expanded', 'center', cWorld.x, cWorld.z, 'top', cfg.topY, 'floors', cfg.floors.length, 'stairs', cfg.stairs.length, 'lights', lights.length);
  return tower;
}
