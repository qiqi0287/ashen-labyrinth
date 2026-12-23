import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBubbleMaterial, createBubbleMesh, setBubbleTime } from './bubble.js';

/*
 * Monster runtime (v1.9):
 * - robot_sentinel: directional vision, 2s sight memory, capture
 * - ximang: no vision, huge circular hearing, 0.5s silence grace, ground pathfinding
 * - xiyi: wall-ignoring float, core/attack aggro, blinding contact, flashlight dispel/revive
 * Ground agents use a small 32x32 cell navigation graph; closed interactive doors are
 * filtered dynamically so monsters cannot pass through them but can route around opened ones.
 */
const FAN_RAYS = 24;
const FAN_INTERVAL = 0.065;
const FAN_Y = 0.075;
const DEFAULT_MODEL_URL = new URL('../assets/models/RobotExpressive.glb', import.meta.url).href;
const MODEL_BASE = new URL('../assets/models/', import.meta.url).href;
const MAX_VERTICAL_SIGHT = 2.5;
const BUBBLE_LIFT_M = 1.0;
const NAV_GRID = 32;
const NAV_CELL_M = 6;
const NAV_MAP_M = NAV_GRID * NAV_CELL_M;
const NAV_THINK_INTERVAL = 0.32;
const NAV_LINE_STEP = 0.55;
const DEFAULT_NAV_RADIUS = 0.62;
const DEFAULT_SIGHT_MEMORY_S = 2.0;

// Weight tier 1 is the lightest; higher tiers shorten the bubble trap time.
function weightTrapFactor(weightLevel) {
  const level = Math.max(1, Math.round(Number(weightLevel) || 1));
  if (level <= 1) return 1.0;
  return Math.max(0.35, 1 - (level - 1) * 0.15);
}
function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
function angleDelta(from, to) { return wrapAngle(to - from); }
function damp(current, target, lambda, dt) { return current + (target - current) * (1 - Math.exp(-lambda * dt)); }
function navPairKey(a, b) {
  const lo = Math.min(a, b), hi = Math.max(a, b);
  return lo * NAV_GRID * NAV_GRID + hi;
}
function buildWallSegments(layout, cellM) {
  const segments = [];
  const v = layout && layout.walls && layout.walls.v;
  const h = layout && layout.walls && layout.walls.h;
  if (v) {
    for (let x = 0; x <= 32; x++) {
      const row = v[x];
      if (!row) continue;
      for (let y = 0; y < 32; y++) {
        if (row[y]) segments.push({ x1: x * cellM, z1: -y * cellM, x2: x * cellM, z2: -(y + 1) * cellM });
      }
    }
  }
  if (h) {
    for (let x = 0; x < 32; x++) {
      const row = h[x];
      if (!row) continue;
      for (let y = 0; y <= 32; y++) {
        if (row[y]) segments.push({ x1: x * cellM, z1: -y * cellM, x2: (x + 1) * cellM, z2: -y * cellM });
      }
    }
  }
  return segments;
}
function rayObstacleDistance(ox, oz, dx, dz, maxDist, wallSegments, doorSegments, tallBoxes, tallCircles) {
  let best = maxDist;
  for (let i = 0; i < wallSegments.length; i++) {
    const s = wallSegments[i];
    const ex = s.x2 - s.x1, ez = s.z2 - s.z1;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const qx = s.x1 - ox, qz = s.z1 - oz;
    const t = (qx * ez - qz * ex) / den;
    if (t <= 0.0001 || t >= best) continue;
    const u = (qx * dz - qz * dx) / den;
    if (u >= 0 && u <= 1) best = t;
  }
  for (let i = 0; i < doorSegments.length; i++) {
    const s = doorSegments[i];
    const ex = s.x2 - s.x1, ez = s.z2 - s.z1;
    const den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const qx = s.x1 - ox, qz = s.z1 - oz;
    const t = (qx * ez - qz * ex) / den;
    if (t <= 0.0001 || t >= best) continue;
    const u = (qx * dz - qz * dx) / den;
    if (u >= 0 && u <= 1) best = t;
  }
  for (let i = 0; i < tallBoxes.length; i++) {
    const b = tallBoxes[i];
    let tmin = -Infinity, tmax = Infinity;
    if (Math.abs(dx) < 1e-9) {
      if (ox < b.minX || ox > b.maxX) continue;
    } else {
      let t1 = (b.minX - ox) / dx, t2 = (b.maxX - ox) / dx;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dz) < 1e-9) {
      if (oz < b.minZ || oz > b.maxZ) continue;
    } else {
      let t1 = (b.minZ - oz) / dz, t2 = (b.maxZ - oz) / dz;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (tmax <= 0.0001) continue;
    const t = tmin > 0.0001 ? tmin : 0.0001;
    if (t < best) best = t;
  }
  for (let i = 0; i < tallCircles.length; i++) {
    const c = tallCircles[i];
    const oxr = ox - c.x, ozr = oz - c.z;
    const b = oxr * dx + ozr * dz;
    const cc = oxr * oxr + ozr * ozr - c.r * c.r;
    const disc = b * b - cc;
    if (disc < 0) continue;
    const sq = Math.sqrt(disc);
    let t = -b - sq;
    if (t <= 0.0001) t = -b + sq;
    if (t > 0.0001 && t < best) best = t;
  }
  return best;
}
function buildFanGeometry(colorMaterial, edgeMaterial) {
  const positions = new Float32Array((1 + FAN_RAYS + 1) * 3);
  const indices = [];
  for (let i = 0; i < FAN_RAYS; i++) indices.push(0, i + 1, i + 2);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1000);
  const mesh = new THREE.Mesh(geometry, colorMaterial);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.matrixAutoUpdate = false;
  const edgePositions = new Float32Array((1 + FAN_RAYS + 1) * 3);
  const edgeGeometry = new THREE.BufferGeometry();
  edgeGeometry.setAttribute('position', new THREE.BufferAttribute(edgePositions, 3));
  edgeGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1000);
  const edge = new THREE.LineLoop(edgeGeometry, edgeMaterial);
  edge.frustumCulled = false;
  edge.renderOrder = 3;
  edge.matrixAutoUpdate = false;
  return { mesh, edge, positions, edgePositions };
}

class MinHeap {
  constructor() { this.items = []; this.priorities = []; }
  get size() { return this.items.length; }
  push(item, priority) {
    let i = this.items.length;
    this.items.push(item);
    this.priorities.push(priority);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorities[parent] <= priority) break;
      this.items[i] = this.items[parent];
      this.priorities[i] = this.priorities[parent];
      i = parent;
    }
    this.items[i] = item;
    this.priorities[i] = priority;
  }
  pop() {
    const n = this.items.length;
    if (!n) return null;
    const top = this.items[0];
    const item = this.items.pop();
    const priority = this.priorities.pop();
    if (n > 1) {
      let i = 0;
      while (true) {
        const left = i * 2 + 1, right = left + 1;
        if (left >= this.items.length) break;
        let child = left;
        if (right < this.items.length && this.priorities[right] < this.priorities[left]) child = right;
        if (this.priorities[child] >= priority) break;
        this.items[i] = this.items[child];
        this.priorities[i] = this.priorities[child];
        i = child;
      }
      this.items[i] = item;
      this.priorities[i] = priority;
    }
    return top;
  }
}

export function createMonsterSystem(options) {
  const {
    scene, modelUrl, monsterData, layout, layoutPoint, collidesAt, getPlayer, getDoors, solids,
    getDoorSegments, getElapsed, enabled: initialEnabled = true, visionVisible: initialVisionVisible = true,
    onLockOn = () => {}, onCapture = () => {}, onChaseChange = () => {}, onXiyiDispel = () => {},
    playerSpawn = null, audio = null,
  } = options;
  const system = {
    enabled: !!initialEnabled,
    visionVisible: !!initialVisionVisible,
    monsters: [],
    chasing: false,
    doorSegments: [],
    loaded: false,
    error: null,
    flashlightBeam: null,
    navReady: false,
    phase: 0,
  };
  const doorSegmentsGetter = typeof getDoorSegments === 'function' ? getDoorSegments : () => [];
  const wallSegments = buildWallSegments(layout, 6);
  const tallBoxes = [];
  const tallCircles = [];
  for (const s of (solids || [])) {
    if (!s) continue;
    const yMax = s.yMax == null ? 100 : Number(s.yMax);
    if (!(yMax >= 1.8)) continue;
    if (s.type === 'box') tallBoxes.push(s);
    else if (s.type === 'circle') tallCircles.push(s);
  }
  const fanIdleMat = new THREE.MeshBasicMaterial({ color: 0xffc15c, transparent: true, opacity: 0.15, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, side: THREE.DoubleSide, toneMapped: false });
  const fanAlertMat = new THREE.MeshBasicMaterial({ color: 0xff5a43, transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: true, side: THREE.DoubleSide, toneMapped: false });
  const fanIdleEdge = new THREE.LineBasicMaterial({ color: 0xffd38b, transparent: true, opacity: 0.55, depthWrite: false, depthTest: true, toneMapped: false });
  const fanAlertEdge = new THREE.LineBasicMaterial({ color: 0xff7565, transparent: true, opacity: 0.88, depthWrite: false, depthTest: true, toneMapped: false });
  const trapMaterial = createBubbleMaterial({ opacity: 0.88, iridescence: 0.82, wobble: 0.035, name: 'MonsterTrapBubble' });
  const types = (monsterData && monsterData.types) || {};
  const spawns = (monsterData && monsterData.spawns) || [];
  const spawnRules = (monsterData && monsterData.spawnRules) || {};
  const navRadius = Math.max(0.3, Number(monsterData && monsterData.navigation && monsterData.navigation.agentRadiusM) || DEFAULT_NAV_RADIUS);
  const nav = {
    nodes: [], baseAdj: [], walkableIds: [], spawnIds: [], built: false,
  };
  const initialPlayer = (() => { try { return getPlayer ? getPlayer() : null; } catch { return null; } })();
  const fixedPlayerSpawn = playerSpawn || { x: initialPlayer ? initialPlayer.x : 0, z: initialPlayer ? initialPlayer.z : 0 };
  let activeBlockedEdges = new Set();

  function getType(spawn) { return types[spawn && spawn.type] || null; }
  function navIndex(cx, cy) { return cy * NAV_GRID + cx; }
  function navCellOfWorld(x, z) {
    const cx = Math.floor(x / NAV_CELL_M), cy = Math.floor(-z / NAV_CELL_M);
    if (cx < 0 || cy < 0 || cx >= NAV_GRID || cy >= NAV_GRID) return -1;
    return navIndex(cx, cy);
  }
  function navCenter(id) {
    const cx = id % NAV_GRID, cy = Math.floor(id / NAV_GRID);
    return { x: (cx + 0.5) * NAV_CELL_M, z: -(cy + 0.5) * NAV_CELL_M };
  }
  function edgePairKey(a, b) { return navPairKey(a, b); }
  function buildNavGraph() {
    nav.nodes = new Array(NAV_GRID * NAV_GRID);
    nav.baseAdj = Array.from({ length: NAV_GRID * NAV_GRID }, () => []);
    nav.walkableIds = [];
    for (let cy = 0; cy < NAV_GRID; cy++) {
      for (let cx = 0; cx < NAV_GRID; cx++) {
        const id = navIndex(cx, cy);
        const x = (cx + 0.5) * NAV_CELL_M;
        const z = -(cy + 0.5) * NAV_CELL_M;
        const walkable = !collidesAt(x, z, navRadius, 0, { ignoreInteractiveDoors: true });
        nav.nodes[id] = { id, cx, cy, x, z, walkable };
        if (walkable) nav.walkableIds.push(id);
      }
    }
    const clearEdge = (aId, bId) => {
      const a = nav.nodes[aId], b = nav.nodes[bId];
      if (!a || !b || !a.walkable || !b.walkable) return false;
      for (const t of [0.2, 0.4, 0.6, 0.8]) {
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        if (collidesAt(x, z, navRadius, 0, { ignoreInteractiveDoors: true })) return false;
      }
      return true;
    };
    for (let cy = 0; cy < NAV_GRID; cy++) {
      for (let cx = 0; cx < NAV_GRID; cx++) {
        const id = navIndex(cx, cy);
        if (cx + 1 < NAV_GRID) {
          const b = navIndex(cx + 1, cy);
          if (clearEdge(id, b)) { nav.baseAdj[id].push(b); nav.baseAdj[b].push(id); }
        }
        if (cy + 1 < NAV_GRID) {
          const b = navIndex(cx, cy + 1);
          if (clearEdge(id, b)) { nav.baseAdj[id].push(b); nav.baseAdj[b].push(id); }
        }
      }
    }
    nav.spawnIds = nav.walkableIds.filter((id) => nav.baseAdj[id].length > 0);
    nav.built = true;
    system.navReady = true;
  }
  function currentBlockedEdges() {
    const set = new Set();
    let doors = null;
    try { doors = typeof getDoors === 'function' ? getDoors() : null; } catch {}
    if (!doors || typeof doors.values !== 'function') return set;
    for (const door of doors.values()) {
      if (!door || door.passThrough || door.open) continue;
      const rec = door.rec || {};
      if (!rec.closed_blocks_passage) continue;
      const edge = rec.edge;
      if (!edge || edge[0] === 'boundary') continue;
      const [kind, ix, iy] = edge;
      let a = -1, b = -1;
      if (kind === 'v') {
        if (ix > 0 && ix < NAV_GRID && iy >= 0 && iy < NAV_GRID) { a = navIndex(ix - 1, iy); b = navIndex(ix, iy); }
      } else if (kind === 'h') {
        if (iy > 0 && iy < NAV_GRID && ix >= 0 && ix < NAV_GRID) { a = navIndex(ix, iy - 1); b = navIndex(ix, iy); }
      }
      if (a >= 0 && b >= 0) set.add(navPairKey(a, b));
    }
    return set;
  }
  function nearestNavNode(x, z, options = {}) {
    const requireEdge = options.requireEdge !== false;
    const wantWalkable = options.walkableOnly !== false;
    const cellId = navCellOfWorld(x, z);
    if (cellId >= 0) {
      const n = nav.nodes[cellId];
      if (n && n.walkable && (!requireEdge || nav.baseAdj[cellId].length > 0)) return cellId;
    }
    let best = -1, bestD = Infinity;
    for (const id of nav.walkableIds) {
      if (requireEdge && nav.baseAdj[id].length === 0) continue;
      const n = nav.nodes[id];
      const d = (n.x - x) * (n.x - x) + (n.z - z) * (n.z - z);
      if (d < bestD) { bestD = d; best = id; }
    }
    return best;
  }
  function navPathFind(startId, goalId, blockedEdges) {
    if (startId < 0 || goalId < 0) return null;
    if (startId === goalId) return [startId];
    const total = NAV_GRID * NAV_GRID;
    const gScore = new Float32Array(total).fill(Infinity);
    const cameFrom = new Int16Array(total).fill(-1);
    const goalNode = nav.nodes[goalId];
    const heap = new MinHeap();
    gScore[startId] = 0;
    heap.push(startId, 0);
    let reached = false;
    while (heap.size) {
      const current = heap.pop();
      if (current === goalId) { reached = true; break; }
      const currentScore = gScore[current];
      for (const next of nav.baseAdj[current]) {
        if (blockedEdges && blockedEdges.has(edgePairKey(current, next))) continue;
        const stepCost = 1; // every grid edge is one 6m cell
        const nextScore = currentScore + stepCost;
        if (nextScore >= gScore[next]) continue;
        gScore[next] = nextScore;
        cameFrom[next] = current;
        const node = nav.nodes[next];
        const h = Math.abs(node.cx - goalNode.cx) + Math.abs(node.cy - goalNode.cy);
        heap.push(next, nextScore + h);
      }
    }
    if (!reached) return null;
    const path = [];
    let cursor = goalId;
    let guard = 0;
    while (cursor >= 0 && guard++ < 512) {
      path.push(cursor);
      if (cursor === startId) break;
      cursor = cameFrom[cursor];
    }
    if (path[path.length - 1] !== startId) return null;
    return path.reverse();
  }
  function lineWalkable(ax, az, bx, bz, radius) {
    const dx = bx - ax, dz = bz - az;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) return true;
    const steps = Math.max(1, Math.ceil(dist / NAV_LINE_STEP));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (collidesAt(ax + dx * t, az + dz * t, radius, 0)) return false;
    }
    return !collidesAt(bx, bz, radius, 0);
  }
  function smoothNavPath(ids, radius) {
    if (!ids || ids.length <= 1) return ids ? ids.map((id) => navCenter(id)) : [];
    const points = ids.map((id) => navCenter(id));
    const out = [points[0]];
    let i = 0;
    while (i < points.length - 1) {
      let j = points.length - 1;
      for (; j > i + 1; j--) {
        if (lineWalkable(points[i].x, points[i].z, points[j].x, points[j].z, radius)) break;
      }
      out.push(points[j]);
      i = j;
    }
    return out;
  }
  function computeGroundPath(m, goal, now) {
    const r = m.bodyRadius || 0.5;
    const directRadius = Math.max(0.38, r + 0.03);
    if (lineWalkable(m.x, m.z, goal.x, goal.z, directRadius)) {
      m.navDirect = true;
      m.navPath = [];
      m.navIndex = 0;
      m.navTargetCell = navCellOfWorld(goal.x, goal.z);
      return true;
    }
    m.navDirect = false;
    const startId = nearestNavNode(m.x, m.z, { requireEdge: false });
    const goalId = nearestNavNode(goal.x, goal.z, { requireEdge: false });
    if (startId < 0 || goalId < 0) { m.navPath = []; m.navIndex = 0; return false; }
    const ids = navPathFind(startId, goalId, activeBlockedEdges);
    if (!ids) { m.navPath = []; m.navIndex = 0; return false; }
    m.navPath = smoothNavPath(ids, navRadius);
    m.navIndex = 1 < m.navPath.length ? 1 : 0;
    m.navTargetCell = navCellOfWorld(goal.x, goal.z);
    return true;
  }
  function prepareGroundGoal(m, goal, now, force = false) {
    if (!goal) return;
    const cellId = navCellOfWorld(goal.x, goal.z);
    if (!force && now < (m.navNextThinkAt || 0) && cellId === m.navTargetCell) return;
    m.navNextThinkAt = now + NAV_THINK_INTERVAL;
    computeGroundPath(m, goal, now);
  }
  function followGroundGoal(m, goal, speed, dt, now) {
    if (!goal) return false;
    prepareGroundGoal(m, goal, now);
    const turnRate = Number(m.def.chase && m.def.chase.turnRateRadS) || 6;
    if (m.navDirect) {
      const dx = goal.x - m.x, dz = goal.z - m.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 0.1) return false;
      turnTo(m, Math.atan2(dx, dz), dt, turnRate);
      const step = Math.min(dist, speed * dt);
      return moveMonster(m, dx / dist * step, dz / dist * step);
    }
    const path = m.navPath;
    if (!path || !path.length) return false;
    let idx = Math.min(m.navIndex || 0, path.length - 1);
    while (idx < path.length - 1) {
      const p = path[idx];
      if (Math.hypot(p.x - m.x, p.z - m.z) <= 0.45) idx += 1;
      else break;
    }
    const waypoint = path[Math.min(idx, path.length - 1)];
    m.navIndex = idx;
    const dx = waypoint.x - m.x, dz = waypoint.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.1) {
      if (idx < path.length - 1) m.navIndex = idx + 1;
      return false;
    }
    turnTo(m, Math.atan2(dx, dz), dt, turnRate);
    const step = Math.min(dist, speed * dt);
    return moveMonster(m, dx / dist * step, dz / dist * step);
  }
  function pickSpawnNode(excludeIds, minFromSpawn, minFromPoint) {
    const candidates = nav.spawnIds;
    if (!candidates.length) return -1;
    for (let attempt = 0; attempt < 240; attempt++) {
      const id = candidates[Math.floor(Math.random() * candidates.length)];
      if (excludeIds && excludeIds.has(id)) continue;
      const p = navCenter(id);
      if (minFromSpawn && Math.hypot(p.x - fixedPlayerSpawn.x, p.z - fixedPlayerSpawn.z) < minFromSpawn) continue;
      if (minFromPoint) {
        const q = navCenter(minFromPoint.id);
        if (Math.hypot(p.x - q.x, p.z - q.z) < minFromPoint.distance) continue;
      }
      return id;
    }
    // Relax spacing if the map is crowded, while still respecting the spawn-point exclusion.
    for (let attempt = 0; attempt < 600; attempt++) {
      const id = candidates[Math.floor(Math.random() * candidates.length)];
      const p = navCenter(id);
      if (minFromSpawn && Math.hypot(p.x - fixedPlayerSpawn.x, p.z - fixedPlayerSpawn.z) < minFromSpawn) continue;
      return id;
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }
  function pickWanderNode(currentId) {
    if (!nav.spawnIds.length) return -1;
    for (let attempt = 0; attempt < 20; attempt++) {
      const id = nav.spawnIds[Math.floor(Math.random() * nav.spawnIds.length)];
      if (id !== currentId) return id;
    }
    return nav.spawnIds[Math.floor(Math.random() * nav.spawnIds.length)];
  }
  function pickGhostRoamPoint() {
    const margin = 8;
    return { x: margin + Math.random() * (NAV_MAP_M - margin * 2), z: -(margin + Math.random() * (NAV_MAP_M - margin * 2)) };
  }
  function pickRespawnNode() {
    const player = (() => { try { return getPlayer ? getPlayer() : null; } catch { return null; } })() || fixedPlayerSpawn;
    const minDist = Number(spawnRules.respawnMinDistanceFromPlayerM) || 14;
    const candidates = nav.spawnIds.filter((id) => {
      const p = navCenter(id);
      return Math.hypot(p.x - player.x, p.z - player.z) >= minDist;
    });
    const pool = candidates.length ? candidates : nav.spawnIds;
    if (!pool.length) return -1;
    return pool[Math.floor(Math.random() * pool.length)];
  }
  // The rest of the monster system is appended below.

  function makeClipAction(m, kind, clipName) {
    if (!clipName || !m.clips) return null;
    const clip = m.clips.find((c) => c.name === clipName) || m.clips.find((c) => c.name.toLowerCase() === String(clipName).toLowerCase());
    if (!clip) return null;
    return m.mixer.clipAction(clip);
  }
  function setupModel(m, instanceGltf) {
    if (!instanceGltf) return false;
    m.clips = instanceGltf.animations || [];
    const visual = instanceGltf.scene;
    visual.name = 'MonsterVisual_' + m.id;
    const ghost = m.def.ai === 'ghost';
    visual.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = !ghost;
        o.receiveShadow = !ghost;
        o.frustumCulled = false;
      }
    });
    const def = m.def;
    let box = new THREE.Box3().setFromObject(visual);
    let height = box.max.y - box.min.y;
    if (!(height > 0.001)) height = 1;
    const scale = (Number(def.heightM) || 1.68) / height;
    visual.scale.multiplyScalar(scale);
    visual.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(visual);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    visual.position.x -= center.x;
    visual.position.z -= center.z;
    visual.position.y -= box.min.y;
    visual.updateMatrixWorld(true);
    m.visual = visual;
    m.visualBaseY = visual.position.y;
    m.height = size.y;
    m.bodyRadius = Number(def.bodyRadiusM) || Math.max(0.45, Math.min(0.62, Math.max(size.x, size.z) * 0.36));
    m.trapRadius = Math.max(1.0, Math.min(1.3, m.height * 0.68));
    m.size = { x: size.x, y: size.y, z: size.z };
    m.hoverHeight = ghost ? (Number(def.ghost && def.ghost.hoverHeightM) || 0.45) : 0;
    m.root.add(visual);
    m.mixer = new THREE.AnimationMixer(visual);
    m.actions = {};
    const anims = def.animations || {};
    for (const [kind, clipName] of Object.entries(anims)) {
      const action = makeClipAction(m, kind, clipName);
      if (action) m.actions[kind] = action;
    }
    if (!m.actions.idle) {
      const fallbackName = ghost ? 'Float' : 'Idle';
      const fallback = makeClipAction(m, 'idle', anims.idle || fallbackName);
      if (fallback) m.actions.idle = fallback;
    }
    m.currentAction = null;
    m.currentActionName = null;
    // Trap bubble surrounds the whole monster while floating.
    m.trapBubble = createBubbleMesh(m.trapRadius, { material: trapMaterial, widthSegments: 40, heightSegments: 26, renderOrder: 8 });
    m.trapBubble.position.y = m.height * 0.5;
    m.trapBubble.visible = false;
    m.root.add(m.trapBubble);
    playAction(m, 'idle', 0.0);
    return true;
  }
  function playAction(m, kind, fade = 0.18) {
    const next = m.actions && (m.actions[kind] || m.actions.idle);
    if (!next) return;
    if (m.currentAction === next && m.currentActionName === kind) return;
    if (m.currentAction) m.currentAction.fadeOut(Math.max(0.05, fade));
    next.reset();
    next.enabled = true;
    const oneShot = kind === 'capture' || kind === 'dispel';
    if (oneShot) {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      next.timeScale = 1.12;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
      next.timeScale = kind === 'chase' ? 1.12 : (kind === 'patrol' ? 0.94 : 1.0);
    }
    next.fadeIn(Math.max(0.02, fade)).play();
    m.currentAction = next;
    m.currentActionName = kind;
  }
  function spawnMonster(spawn, nodeId) {
    const def = getType(spawn);
    if (!def) return null;
    if (!nav.built) return null;
    if (nodeId == null || nodeId < 0) nodeId = pickSpawnNode(null, Number(spawnRules.minDistanceFromPlayerSpawnM) || 30, null);
    const node = (nodeId >= 0 && nav.nodes[nodeId]) ? nav.nodes[nodeId] : null;
    const sx = node ? node.x : pickGhostRoamPoint().x;
    const sz = node ? node.z : pickGhostRoamPoint().z;
    const root = new THREE.Group();
    root.name = 'Ashen_Monster_' + spawn.id;
    const defChase = def.chase || {};
    const ai = def.ai || (def.vision ? 'sight' : 'patrol');
    const m = {
      id: spawn.id,
      spawnId: spawn.id,
      name: spawn.name || def.name,
      typeId: def.id,
      def,
      ai,
      root,
      visual: null,
      visualBaseY: 0,
      hoverHeight: 0,
      mixer: null,
      actions: {},
      currentAction: null,
      currentActionName: null,
      x: sx,
      z: sz,
      facing: Math.random() * Math.PI * 2 - Math.PI,
      pause: 0,
      cooldown: 0,
      attackElapsed: 0,
      attackHit: false,
      attackRecover: 0,
      state: 'patrol',
      trappedUntil: 0,
      trapBubble: null,
      trapRadius: 1,
      height: Number(def.heightM) || 1.68,
      bodyRadius: Number(def.bodyRadiusM) || 0.5,
      wasSeeing: false,
      canSee: false,
      fan: null,
      lastFanTime: -1,
      debugFreeze: false,
      launch: null,
      stunnedUntil: 0,
      lastKnockback: null,
      phase: 0,
      lastSeenAt: -Infinity,
      lastSeenX: sx,
      lastSeenZ: sz,
      lastHeardAt: -Infinity,
      lastHeardKind: null,
      aggro: false,
      blinding: false,
      lastAttackedAt: -Infinity,
      attackAggroUntil: -Infinity,
      lightExposure: 0,
      gone: false,
      goneUntil: 0,
      patrolTarget: null,
      patrolWait: 0,
      patrolStuck: 0,
      patrolCell: -1,
      ghostTarget: null,
      ghostWait: 0.4,
      navPath: [],
      navIndex: 0,
      navDirect: false,
      navTargetCell: -1,
      navNextThinkAt: 0,
      navStuckTime: 0,
      spawnNodeId: nodeId,
    };
    root.position.set(sx, 0, sz);
    root.rotation.y = m.facing;
    root.visible = system.enabled;
    scene.add(root);
    if (ai === 'sight' && def.vision) {
      const fan = buildFanGeometry(fanIdleMat, fanIdleEdge);
      fan.mesh.visible = system.visionVisible;
      fan.edge.visible = system.visionVisible;
      scene.add(fan.mesh);
      scene.add(fan.edge);
      m.fan = fan;
    }
    system.monsters.push(m);
    return m;
  }
  function computeDoorSegments() {
    try {
      const raw = doorSegmentsGetter();
      if (Array.isArray(raw)) return raw;
    } catch {}
    const result = [];
    try {
      const doors = typeof getDoors === 'function' ? getDoors() : null;
      if (doors && doors.values) {
        for (const door of doors.values()) {
          const rec = door.rec || {};
          if (door.passThrough || door.open || !rec.closed_blocks_passage) continue;
          const edge = rec.edge;
          if (!edge || edge[0] === 'boundary') continue;
          const [kind, ix, iy] = edge;
          if (kind === 'v') result.push({ x1: ix * 6, z1: -iy * 6, x2: ix * 6, z2: -(iy + 1) * 6 });
          else result.push({ x1: ix * 6, z1: -iy * 6, x2: (ix + 1) * 6, z2: -iy * 6 });
        }
      }
    } catch {}
    return result;
  }
  function raycast(ox, oz, dx, dz, maxDist) {
    return rayObstacleDistance(ox, oz, dx, dz, maxDist, wallSegments, system.doorSegments, tallBoxes, tallCircles);
  }
  function canSeePlayer(m, player) {
    if (!player || !player.targetable) return false;
    const def = m.def;
    const vd = def.vision || {};
    const range = Number(vd.rangeM) || 14;
    const half = THREE.MathUtils.degToRad(Number(vd.halfAngleDeg) || 35);
    const dx = player.x - m.x, dz = player.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist > range) return false;
    if (dist < 0.05) return true;
    if (Math.abs((player.y || 0) - (m.root.position.y || 0)) > MAX_VERTICAL_SIGHT) return false;
    const ang = Math.abs(angleDelta(m.facing, Math.atan2(dx, dz)));
    if (ang > half + 0.035) return false;
    const hit = raycast(m.x, m.z, dx / dist, dz / dist, dist);
    return hit >= dist - 0.18;
  }
  function setFanColor(m) {
    if (!m.fan) return;
    const alert = m.state === 'chase' || m.state === 'attack';
    m.fan.mesh.material = alert ? fanAlertMat : fanIdleMat;
    m.fan.edge.material = alert ? fanAlertEdge : fanIdleEdge;
  }
  function updateFan(m, force = false) {
    if (!m.fan) return;
    const visible = system.enabled && system.visionVisible && m.state !== 'trapped' && m.state !== 'launched' && m.state !== 'stunned' && !m.gone;
    m.fan.mesh.visible = visible;
    m.fan.edge.visible = visible;
    if (!visible) return;
    setFanColor(m);
    const elapsed = getElapsed();
    if (!force && m.lastFanTime >= 0 && elapsed - m.lastFanTime < FAN_INTERVAL) return;
    m.lastFanTime = elapsed;
    const vd = m.def.vision || {};
    const range = Number(vd.rangeM) || 14;
    const half = THREE.MathUtils.degToRad(Number(vd.halfAngleDeg) || 35);
    const positions = m.fan.positions;
    const edgePositions = m.fan.edgePositions;
    positions[0] = m.x; positions[1] = FAN_Y; positions[2] = m.z;
    edgePositions[0] = m.x; edgePositions[1] = FAN_Y + 0.01; edgePositions[2] = m.z;
    for (let i = 0; i <= FAN_RAYS; i++) {
      const a = m.facing - half + (2 * half) * (i / FAN_RAYS);
      const dx = Math.sin(a), dz = Math.cos(a);
      let dist = raycast(m.x, m.z, dx, dz, range);
      dist = Math.max(0.25, Math.min(range, dist));
      const px = m.x + dx * dist, pz = m.z + dz * dist;
      const pi = (i + 1) * 3;
      positions[pi] = px; positions[pi + 1] = FAN_Y; positions[pi + 2] = pz;
      edgePositions[pi] = px; edgePositions[pi + 1] = FAN_Y + 0.01; edgePositions[pi + 2] = pz;
    }
    m.fan.mesh.geometry.attributes.position.needsUpdate = true;
    m.fan.edge.geometry.attributes.position.needsUpdate = true;
  }
  function moveMonster(m, dx, dz) {
    const radius = m.bodyRadius || 0.5;
    const tryPos = (nx, nz) => {
      if (nx < 0.2 || nz > -0.2 || nx > NAV_MAP_M - 0.2 || nz < -(NAV_MAP_M - 0.2)) return false;
      return !collidesAt(nx, nz, radius, m.root.position.y || 0);
    };
    let moved = false;
    if (tryPos(m.x + dx, m.z + dz)) { m.x += dx; m.z += dz; moved = true; }
    else if (tryPos(m.x + dx, m.z)) { m.x += dx; moved = true; }
    else if (tryPos(m.x, m.z + dz)) { m.z += dz; moved = true; }
    if (moved) {
      m.root.position.x = m.x;
      m.root.position.z = m.z;
    }
    return moved;
  }
  function moveGhostMonster(m, dx, dz) {
    const nx = m.x + dx, nz = m.z + dz;
    if (nx < 1 || nz > -1 || nx > NAV_MAP_M - 1 || nz < -(NAV_MAP_M - 1)) return false;
    m.x = nx; m.z = nz;
    m.root.position.x = m.x;
    m.root.position.z = m.z;
    return true;
  }
  function turnTo(m, targetYaw, dt, rate) {
    const maxTurn = rate * dt;
    const delta = angleDelta(m.facing, targetYaw);
    m.facing = wrapAngle(m.facing + Math.max(-maxTurn, Math.min(maxTurn, delta)));
    m.root.rotation.y = m.facing;
  }
  function enterChase(m) {
    m.state = 'chase';
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    m.navNextThinkAt = 0;
    m.navTargetCell = -1;
    if (m.ai === 'hearing') m.patrolTarget = null;
    playAction(m, 'chase');
  }
  function loseTarget(m) {
    if (m.state !== 'chase' && m.state !== 'attack') return;
    m.state = 'patrol';
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    m.patrolTarget = null;
    m.patrolWait = 0.25;
    m.navNextThinkAt = 0;
    m.navTargetCell = -1;
    playAction(m, 'patrol');
  }
  function beginAttack(m) {
    m.state = 'attack';
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.cooldown = Number((m.def.chase && m.def.chase.captureCooldownS) || 1.6);
    playAction(m, 'capture');
  }
  function trapMonster(m, seconds) {
    if (!m || m.gone || m.launch) return false;
    if (m.state === 'trapped') {
      m.trappedUntil = Math.max(m.trappedUntil, getElapsed() + seconds);
      if (m.trapBubble) m.trapBubble.visible = true;
      return true;
    }
    m.state = 'trapped';
    m.trappedUntil = getElapsed() + Math.max(0.1, seconds);
    m.wasSeeing = false;
    m.canSee = false;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    m.navNextThinkAt = 0;
    m.navPath = [];
    m.patrolTarget = null;
    m.ghostTarget = null;
    if (m.trapBubble) m.trapBubble.visible = true;
    if (m.def.ai === 'ghost') {
      const now = getElapsed();
      m.lastAttackedAt = now;
      m.attackAggroUntil = Math.max(m.attackAggroUntil, now + (Number(m.def.ghost && m.def.ghost.attackAggroSeconds) || 8));
    }
    playAction(m, 'idle');
    return true;
  }
  function releaseTrap(m) {
    if (m.trapBubble) m.trapBubble.visible = false;
    m.root.position.y = 0;
    if (m.visual) { m.visual.rotation.z = 0; m.visual.rotation.x = 0; }
    m.state = 'patrol';
    m.pause = 0.5;
    m.patrolTarget = null;
    m.ghostTarget = null;
    m.navNextThinkAt = 0;
    m.navPath = [];
    playAction(m, 'patrol');
  }
  function findNearestMonsterAt(x, y, z, radius) {
    let best = null, bestD = Infinity;
    for (const m of system.monsters) {
      if (!system.enabled || m.gone) continue;
      const cy = m.root.position.y + m.trapRadius * 0.5;
      const dx = x - m.x, dz = z - m.z, dy = y - cy;
      const horiz = Math.hypot(dx, dz);
      const hitR = (m.bodyRadius || 0.5) + radius + 0.25;
      if (horiz > hitR) continue;
      if (Math.abs(dy) > (m.height * 0.5 + radius)) continue;
      const d = horiz + Math.abs(dy) * 0.25;
      if (d < bestD) { best = m; bestD = d; }
    }
    return best;
  }
  function findHittableMonsterAt(x, y, z, radius, excludeIds) {
    let best = null, bestD = Infinity;
    const now = getElapsed();
    for (const m of system.monsters) {
      if (!system.enabled || m.gone) continue;
      if (m.launch || m.state === 'launched' || m.state === 'stunned' || m.state === 'trapped') continue;
      if (now < (m.stunnedUntil || 0)) continue;
      if (excludeIds && excludeIds.has && excludeIds.has(m.id)) continue;
      const cy = m.root.position.y + m.trapRadius * 0.5;
      const dx = x - m.x, dz = z - m.z, dy = y - cy;
      const horiz = Math.hypot(dx, dz);
      const hitR = (m.bodyRadius || 0.5) + radius + 0.25;
      if (horiz > hitR) continue;
      if (Math.abs(dy) > (m.height * 0.5 + radius)) continue;
      const d = horiz + Math.abs(dy) * 0.25;
      if (d < bestD) { best = m; bestD = d; }
    }
    return best;
  }
  function resolveLaunchEndpoint(m, targetX, targetZ) {
    const dx = targetX - m.x, dz = targetZ - m.z;
    const distance = Math.hypot(dx, dz);
    if (!(distance > 0.01)) return { x: m.x, z: m.z, distance: 0 };
    const steps = Math.max(1, Math.ceil(distance / 0.16));
    const sx = dx / steps, sz = dz / steps;
    const radius = Math.max(0.2, (m.bodyRadius || 0.5) * 0.78);
    let x = m.x, z = m.z;
    for (let i = 0; i < steps; i++) {
      const nx = x + sx, nz = z + sz;
      if (nx < 0.2 || nz > -0.2 || nx > NAV_MAP_M - 0.2 || nz < -(NAV_MAP_M - 0.2)) break;
      if (collidesAt(nx, nz, radius, 0)) break;
      x = nx; z = nz;
    }
    return { x, z, distance: Math.hypot(x - m.x, z - m.z) };
  }
  function launchMonster(m, targetX, targetZ, options = {}) {
    if (!m || m.gone) return null;
    const now = getElapsed();
    const resolved = resolveLaunchEndpoint(m, targetX, targetZ);
    const fromX = m.x, fromZ = m.z;
    const distance = resolved.distance;
    const duration = Math.max(0.18, Math.min(0.7, options.duration != null ? Number(options.duration) : distance / 11));
    const apex = options.apex != null ? Number(options.apex) : Math.min(1.1, 0.55 + Math.max(0, distance) * 0.06);
    const stunSeconds = options.stunSeconds != null ? Math.max(0, Number(options.stunSeconds)) : 0.55;
    if (m.trapBubble) m.trapBubble.visible = false;
    m.launch = { fromX, fromZ, toX: resolved.x, toZ: resolved.z, startY: m.root.position.y || 0, startAt: now, duration, apex, stunSeconds, tumbleSign: (m.phase || 0) % 2 < 1 ? 1 : -1 };
    m.state = 'launched';
    m.blinding = false;
    m.wasSeeing = false;
    m.canSee = false;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    m.navPath = [];
    m.navTargetCell = -1;
    m.navNextThinkAt = 0;
    m.patrolTarget = null;
    m.ghostTarget = null;
    m.ghostWait = 0.4;
    m.root.position.y = m.launch.startY;
    if (m.fan) { m.fan.mesh.visible = false; m.fan.edge.visible = false; }
    if (m.visual) { m.visual.rotation.x = 0; m.visual.rotation.z = 0; }
    playAction(m, 'idle', 0.1);
    const info = { id: m.id, name: m.name, typeId: m.typeId, fromX, fromZ, toX: resolved.x, toZ: resolved.z, distance, duration, apex, stunSeconds, at: now };
    m.lastKnockback = info;
    return info;
  }
  function updateAttack(m, dt, player, canHit, canResume) {
    const chase = m.def.chase || {};
    const targetYaw = Math.atan2(player.x - m.x, player.z - m.z);
    if (m.facing !== targetYaw) turnTo(m, targetYaw, dt, 4.0);
    m.attackElapsed += dt;
    if (m.attackElapsed >= m.attackRecover && m.attackHit) {
      if (canResume()) { m.state = 'chase'; m.navNextThinkAt = 0; m.navTargetCell = -1; playAction(m, 'chase'); }
      else loseTarget(m);
      return;
    }
    const windup = Number(chase.captureWindupS) || 0.45;
    if (!m.attackHit && m.attackElapsed >= windup) {
      const dist = Math.hypot(player.x - m.x, player.z - m.z);
      if (canHit() && dist <= (Number(chase.captureRangeM) || 1.9) + 0.45) {
        m.attackHit = true;
        m.attackRecover = m.attackElapsed + 0.35;
        m.cooldown = Math.max(m.cooldown, Number(chase.captureCooldownS) || 1.6);
        onCapture(m);
      } else {
        m.attackHit = false;
        m.attackRecover = m.attackElapsed + 0.28;
        m.attackElapsed = m.attackRecover + 0.001;
      }
    }
    if (!m.attackHit && m.attackElapsed > windup + 0.35) {
      if (canResume()) { m.state = 'chase'; m.navNextThinkAt = 0; m.navTargetCell = -1; playAction(m, 'chase'); }
      else loseTarget(m);
    }
  }
  // The AI update functions are appended below.

  function updateGroundWander(m, dt, now, kind) {
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const chase = m.def.chase || {};
    const speed = Number(chase.patrolSpeedMps) || (kind === 'hearing' ? 0.95 : 1.2);
    if (m.patrolWait > 0) {
      m.patrolWait -= dt;
      playAction(m, 'idle');
      if (m.patrolWait > 0) return;
      m.patrolTarget = null;
    }
    if (!m.patrolTarget) {
      const cur = navCellOfWorld(m.x, m.z);
      const id = pickWanderNode(cur);
      if (id < 0) { playAction(m, 'idle'); return; }
      m.patrolTarget = { ...navCenter(id), nodeId: id };
      m.patrolStuck = 0;
      m.navNextThinkAt = 0;
    }
    const target = m.patrolTarget;
    const dist = Math.hypot(target.x - m.x, target.z - m.z);
    if (dist <= 0.85) {
      m.patrolTarget = null;
      m.patrolWait = 0.75 + Math.random() * 0.85;
      playAction(m, 'idle');
      return;
    }
    const moved = followGroundGoal(m, target, speed, dt, now);
    if (moved) {
      m.patrolStuck = 0;
      playAction(m, 'patrol');
    } else {
      m.patrolStuck += dt;
      if (m.patrolStuck > 1.35) {
        m.patrolStuck = 0;
        m.patrolTarget = null;
        m.patrolWait = 0.4;
        m.navNextThinkAt = 0;
      }
      playAction(m, 'idle');
    }
  }
  function updateSightMonster(m, dt, now, player) {
    const targetable = !!(player && player.targetable);
    const canSee = targetable && canSeePlayer(m, player);
    if (canSee && !m.wasSeeing) onLockOn(m);
    m.wasSeeing = canSee;
    m.canSee = canSee;
    if (canSee) {
      m.lastSeenAt = now;
      m.lastSeenX = player.x;
      m.lastSeenZ = player.z;
    }
    const memory = Math.max(0, Number(m.def.sightMemorySeconds == null ? DEFAULT_SIGHT_MEMORY_S : m.def.sightMemorySeconds));
    if (canSee && m.state === 'patrol') enterChase(m);
    if (m.state === 'chase' || m.state === 'attack') {
      if (!targetable) {
        loseTarget(m);
      } else {
        const hasMemory = canSee || (now - m.lastSeenAt <= memory);
        if (!hasMemory) {
          loseTarget(m);
        } else if (m.state === 'attack') {
          updateAttack(m, dt, player,
            () => targetable && !!m.canSee,
            () => !!(player && player.targetable) && (m.canSee || (now - m.lastSeenAt <= memory)));
        } else {
          const chase = m.def.chase || {};
          const goal = canSee ? { x: player.x, z: player.z } : { x: m.lastSeenX, z: m.lastSeenZ };
          followGroundGoal(m, goal, Number(chase.chaseSpeedMps) || 3.55, dt, now);
          playAction(m, 'chase');
          const dist = Math.hypot(player.x - m.x, player.z - m.z);
          const captureRange = Number(chase.captureRangeM) || 1.9;
          if (canSee && dist <= captureRange && m.cooldown <= 0) beginAttack(m);
        }
      }
    }
    if (m.state === 'patrol') updateGroundWander(m, dt, now, 'sight');
  }
  function updateHearingMonster(m, dt, now, player) {
    const grace = Math.max(0, Number(m.def.hearing && m.def.hearing.graceSeconds == null ? 0.5 : m.def.hearing.graceSeconds));
    const targetable = !!(player && player.targetable);
    const heard = targetable && (now - m.lastHeardAt <= grace);
    m.canSee = false;
    m.wasSeeing = false;
    if (heard) {
      if (m.state === 'patrol') {
        enterChase(m);
        onLockOn(m);
      }
      if (m.state === 'chase') {
        const chase = m.def.chase || {};
        followGroundGoal(m, { x: player.x, z: player.z }, Number(chase.chaseSpeedMps) || 8.0, dt, now);
        playAction(m, 'chase');
        const dist = Math.hypot(player.x - m.x, player.z - m.z);
        if (dist <= (Number(chase.captureRangeM) || 1.8) && m.cooldown <= 0) beginAttack(m);
      } else if (m.state === 'attack') {
        updateAttack(m, dt, player,
          () => !!(player && player.targetable) && (now - m.lastHeardAt <= grace),
          () => !!(player && player.targetable) && (now - m.lastHeardAt <= grace));
      }
    } else {
      if (m.state === 'chase' || m.state === 'attack') loseTarget(m);
      if (m.state === 'patrol') updateGroundWander(m, dt, now, 'hearing');
    }
  }
  function ghostContactY(m) {
    const centerY = (m.root.position.y || 0) + (m.hoverHeight || 0) + (m.height || 1.85) * 0.5;
    return centerY;
  }
  function updateGhostWander(m, dt, now) {
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const ghost = m.def.ghost || {};
    const speed = Number(ghost.baseSpeedMps) || 2.6;
    if (m.ghostWait > 0) {
      m.ghostWait -= dt;
      playAction(m, 'idle');
      if (m.ghostWait > 0) return;
    }
    if (!m.ghostTarget) m.ghostTarget = pickGhostRoamPoint();
    const dx = m.ghostTarget.x - m.x, dz = m.ghostTarget.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.7) {
      m.ghostTarget = null;
      m.ghostWait = 0.7 + Math.random() * 0.9;
      playAction(m, 'idle');
      return;
    }
    turnTo(m, Math.atan2(dx, dz), dt, 1.6);
    const step = Math.min(dist, speed * dt);
    moveGhostMonster(m, dx / dist * step, dz / dist * step);
    playAction(m, 'patrol');
  }
  function updateGhostMonster(m, dt, now, player) {
    const ghost = m.def.ghost || {};
    const targetable = !!(player && player.targetable);
    const carriesCore = !!(player && player.carriesCore);
    const attackAggro = now < (m.attackAggroUntil == null ? -Infinity : m.attackAggroUntil);
    const wantAggro = targetable && (carriesCore || attackAggro);
    const detection = Number(ghost.detectionRangeM) || 17.33;
    const dist = player ? Math.hypot(player.x - m.x, player.z - m.z) : Infinity;
    if (m.aggro) {
      if (!wantAggro) m.aggro = false;
    } else if (wantAggro && dist <= detection) {
      m.aggro = true;
      onLockOn(m);
    }
    const contact = Number(ghost.contactRadiusM) || 1.2;
    if (m.aggro) {
      m.state = 'chase';
      playAction(m, 'chase');
      const speed = Number(ghost.aggroSpeedMps) || 1.7;
      const stopDist = Math.max(0.4, contact * 0.78);
      if (player && !m.debugFreeze) {
        const dx = player.x - m.x, dz = player.z - m.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.04) turnTo(m, Math.atan2(dx, dz), dt, 2.0);
        if (d > stopDist) {
          const step = Math.min(d - stopDist, speed * dt);
          moveGhostMonster(m, dx / Math.max(0.0001, d) * step, dz / Math.max(0.0001, d) * step);
        }
      }
      const playerCenterY = (player ? (player.y || 0) : 0) + 0.9;
      const currentDist = player ? Math.hypot(player.x - m.x, player.z - m.z) : Infinity;
      if (targetable && currentDist <= contact && Math.abs(playerCenterY - ghostContactY(m)) <= 1.7) {
        m.blinding = true;
      }
    } else {
      m.blinding = false;
      if (m.state !== 'patrol') {
        m.state = 'patrol';
        m.ghostTarget = null;
        m.ghostWait = 0.5;
      }
      updateGhostWander(m, dt, now);
    }
  }
  function updateGhostHover(m, time) {
    if (!m.visual) return;
    const hover = (m.hoverHeight || 0) + Math.sin(time * 1.7 + (m.phase || 0)) * 0.06;
    m.visual.position.y = (m.visualBaseY || 0) + hover;
  }
  function updateGhostLightExposure(m, dt, now) {
    const ghost = m.def.ghost || {};
    const seconds = Math.max(0.2, Number(ghost.lightExposureSeconds) || 2.0);
    const decay = Math.max(0, Number(ghost.lightDecayPerSecond) || 2.0);
    const beam = system.flashlightBeam;
    let lit = false;
    if (beam && beam.active && beam.origin && beam.direction) {
      const targetY = ghostContactY(m);
      const dx = m.x - beam.origin.x;
      const dy = targetY - beam.origin.y;
      const dz = m.z - beam.origin.z;
      const dist3 = Math.hypot(dx, dy, dz);
      if (dist3 > 0.05 && dist3 <= beam.range) {
        const inv = 1 / dist3;
        const dot = dx * inv * beam.direction.x + dy * inv * beam.direction.y + dz * inv * beam.direction.z;
        if (dot >= Math.cos(beam.halfAngleRad || 0.34)) {
          const horiz = Math.hypot(dx, dz);
          const hx = m.x - beam.origin.x, hz = m.z - beam.origin.z;
          const hd = Math.max(0.001, Math.hypot(hx, hz));
          const hit = raycast(beam.origin.x, beam.origin.z, hx / hd, hz / hd, hd);
          if (hit >= hd - 0.2) lit = true;
          if (horiz < 0.1) lit = true;
        }
      }
    }
    if (lit) m.lightExposure = Math.min(seconds, m.lightExposure + dt);
    else m.lightExposure = Math.max(0, m.lightExposure - decay * dt);
    if (m.lightExposure >= seconds - 1e-4) {
      dispelGhost(m, now);
    }
  }
  function dispelGhost(m, now) {
    if (!m || m.gone) return;
    const ghost = m.def.ghost || {};
    m.gone = true;
    m.goneUntil = now + Math.max(0.5, Number(ghost.lightRespawnSeconds) || 5.0);
    m.state = 'gone';
    m.aggro = false;
    m.blinding = false;
    m.lightExposure = 0;
    m.lastAttackedAt = -Infinity;
    m.attackAggroUntil = -Infinity;
    m.ghostTarget = null;
    if (m.trapBubble) m.trapBubble.visible = false;
    m.root.position.y = 0;
    m.root.visible = false;
    try { onXiyiDispel(m); } catch {}
  }
  function updateGoneMonster(m, dt, now, player) {
    if (!m.gone) return;
    if (now < m.goneUntil) {
      m.root.visible = false;
      return;
    }
    const nodeId = pickRespawnNode();
    if (nodeId < 0) {
      m.root.visible = false;
      return;
    }
    const p = navCenter(nodeId);
    m.x = p.x;
    m.z = p.z;
    m.root.position.set(p.x, 0, p.z);
    m.root.visible = system.enabled;
    m.gone = false;
    m.launch = null;
    m.stunnedUntil = 0;
    m.state = 'patrol';
    m.aggro = false;
    m.blinding = false;
    m.lightExposure = 0;
    m.attackAggroUntil = -Infinity;
    m.lastAttackedAt = -Infinity;
    m.lastHeardAt = -Infinity;
    m.lastSeenAt = -Infinity;
    m.ghostTarget = null;
    m.ghostWait = 0.6;
    m.pause = 0.4;
    if (m.visual) { m.visual.rotation.x = 0; m.visual.rotation.z = 0; }
    if (m.trapBubble) m.trapBubble.visible = false;
    playAction(m, 'idle', 0.0);
  }
  function updateMonster(m, dt, time, player) {
    if (!m.visual) return;
    if (m.cooldown > 0) m.cooldown = Math.max(0, m.cooldown - dt);
    if (m.gone) {
      updateGoneMonster(m, dt, time, player);
      if (m.ai === 'ghost') updateGhostHover(m, time);
      return;
    }
    if (m.mixer) m.mixer.update(dt);
    if (m.launch) {
      const l = m.launch;
      const t = Math.max(0, Math.min(1, (time - l.startAt) / Math.max(0.01, l.duration)));
      m.x = l.fromX + (l.toX - l.fromX) * t;
      m.z = l.fromZ + (l.toZ - l.fromZ) * t;
      m.root.position.x = m.x;
      m.root.position.z = m.z;
      m.root.position.y = l.startY * (1 - t) + Math.sin(Math.PI * t) * l.apex;
      if (m.visual) {
        const s = Math.sin(Math.PI * t);
        m.visual.rotation.x = s * 0.16;
        m.visual.rotation.z = s * 0.28 * l.tumbleSign;
      }
      updateFan(m);
      if (m.ai === 'ghost') updateGhostHover(m, time);
      if (t >= 1) {
        m.root.position.y = 0;
        if (m.visual) { m.visual.rotation.x = 0; m.visual.rotation.z = 0; }
        m.launch = null;
        m.state = 'stunned';
        m.stunnedUntil = time + l.stunSeconds;
        playAction(m, 'idle', 0.1);
      }
      return;
    }
    if (m.state === 'stunned') {
      if (time < m.stunnedUntil) {
        updateFan(m);
        if (m.ai === 'ghost') updateGhostHover(m, time);
        return;
      }
      m.stunnedUntil = 0;
      m.state = 'patrol';
      m.pause = 0.12;
      m.patrolTarget = null;
      m.ghostTarget = null;
      m.ghostWait = 0.35;
      m.navNextThinkAt = 0;
      m.navPath = [];
      m.navTargetCell = -1;
      m.attackElapsed = 0;
      m.attackHit = false;
      m.attackRecover = 0;
      playAction(m, 'idle', 0.12);
    }
    if (m.ai === 'ghost') {
      updateGhostLightExposure(m, dt, time);
      if (m.gone) {
        if (m.ai === 'ghost') updateGhostHover(m, time);
        return;
      }
    }
    if (m.state === 'trapped') {
      m.root.position.y = damp(m.root.position.y, BUBBLE_LIFT_M, 6, dt);
      if (m.visual) {
        m.visual.rotation.z = Math.sin(time * 3.1 + (m.phase || 0)) * 0.065;
        m.visual.rotation.x = Math.cos(time * 2.4 + (m.phase || 0)) * 0.045;
      }
      if (m.trapBubble) {
        m.trapBubble.rotation.y += dt * 1.1;
        const s = 1 + Math.sin(time * 5.2) * 0.035;
        m.trapBubble.scale.setScalar(s);
      }
      if (time >= m.trappedUntil) releaseTrap(m);
      if (m.ai === 'ghost') updateGhostHover(m, time);
      updateFan(m);
      return;
    }
    if (m.root.position.y > 0.001) m.root.position.y = damp(m.root.position.y, 0, 10, dt);
    if (m.ai === 'sight') updateSightMonster(m, dt, time, player);
    else if (m.ai === 'hearing') updateHearingMonster(m, dt, time, player);
    else if (m.ai === 'ghost') updateGhostMonster(m, dt, time, player);
    else updateGroundWander(m, dt, time, 'patrol');
    if (m.facing !== m.root.rotation.y) m.root.rotation.y = m.facing;
    if (m.ai === 'ghost') updateGhostHover(m, time);
    updateFan(m);
  }
  function updateMixersOnly(dt) {
    for (const m of system.monsters) {
      if (m.mixer && !m.gone) m.mixer.update(dt);
    }
  }
  // Public system API and load are appended below.

  system.setEnabled = (value) => {
    system.enabled = !!value;
    for (const m of system.monsters) {
      m.root.visible = system.enabled && !m.gone;
      if (m.def.ai === 'ghost' && !system.enabled) m.blinding = false;
      if (m.fan) {
        const show = system.enabled && system.visionVisible && m.state !== 'trapped' && m.state !== 'launched' && m.state !== 'stunned' && !m.gone;
        m.fan.mesh.visible = show;
        m.fan.edge.visible = show;
      }
    }
    if (!system.enabled) {
      if (system.chasing) { system.chasing = false; onChaseChange(false); }
    }
  };
  system.setVisionVisible = (value) => {
    system.visionVisible = !!value;
    for (const m of system.monsters) {
      if (!m.fan) continue;
      const show = system.enabled && system.visionVisible && m.state !== 'trapped' && m.state !== 'launched' && m.state !== 'stunned' && !m.gone;
      m.fan.mesh.visible = show;
      m.fan.edge.visible = show;
    }
  };
  system.setFlashlightBeam = (beam) => {
    if (!beam || !beam.active || !beam.origin || !beam.direction) {
      system.flashlightBeam = null;
      return;
    }
    system.flashlightBeam = {
      active: true,
      origin: { x: Number(beam.origin.x) || 0, y: Number(beam.origin.y) || 0, z: Number(beam.origin.z) || 0 },
      direction: { x: Number(beam.direction.x) || 0, y: Number(beam.direction.y) || 0, z: Number(beam.direction.z) || 0 },
      range: Math.max(0.5, Number(beam.range) || 26),
      halfAngleRad: Math.max(0.01, Number(beam.halfAngleRad) || 0.34),
    };
  };
  system.notifyPlayerNoise = (event) => {
    if (!system.loaded || !system.enabled || !event) return 0;
    let player = null;
    try { player = getPlayer(); } catch {}
    if (!player) return 0;
    // Sounds generated in the paused inventory still happen. They are time-stamped with the
    // paused simulation clock, so Ximang hears them when play resumes. Stealth still blocks them.
    if (event.paused) {
      if (player.stealthed) return 0;
    } else if (!player.targetable) {
      return 0;
    }
    const now = Number.isFinite(Number(event.elapsed)) ? Number(event.elapsed) : getElapsed();
    const ex = Number.isFinite(Number(event.x)) ? Number(event.x) : (Number(player.x) || 0);
    const ez = Number.isFinite(Number(event.z)) ? Number(event.z) : (Number(player.z) || 0);
    let heard = 0;
    for (const m of system.monsters) {
      if (m.def.ai !== 'hearing' || m.gone || m.state === 'trapped') continue;
      const range = Number(m.def.hearing && m.def.hearing.rangeM) || 80;
      if (Math.hypot(ex - m.x, ez - m.z) <= range) {
        m.lastHeardAt = now;
        m.lastHeardKind = String(event.kind || 'noise');
        heard += 1;
      }
    }
    return heard;
  };
  system.getPlayerEffects = () => {
    let blinded = false;
    let ghostAggro = 0;
    for (const m of system.monsters) {
      if (m.def.ai !== 'ghost') continue;
      if (!m.gone && m.aggro) ghostAggro += 1;
      if (!m.gone && m.blinding) blinded = true;
    }
    return { blinded, ghostAggro };
  };
  system.update = (dt, time) => {
    if (!system.loaded) return;
    if (!system.enabled) {
      updateMixersOnly(dt);
      return;
    }
    setBubbleTime(trapMaterial, time);
    system.doorSegments = computeDoorSegments();
    activeBlockedEdges = currentBlockedEdges();
    const player = (() => { try { return getPlayer(); } catch { return null; } })() || { x: 0, y: 0, z: 0, targetable: false, carriesCore: false };
    if (player.targetable == null) player.targetable = false;
    for (const m of system.monsters) updateMonster(m, dt, time, player);
    let chasing = false;
    for (const m of system.monsters) {
      if (m.state === 'chase' || m.state === 'attack') { chasing = true; break; }
    }
    if (chasing !== system.chasing) {
      system.chasing = chasing;
      onChaseChange(chasing);
    }
  };
  system.findHittableMonsterAt = (x, y, z, radius, excludeIds) => {
    const m = findHittableMonsterAt(Number(x), Number(y), Number(z), Math.max(0.05, Number(radius) || 0.4), excludeIds);
    return m ? { id: m.id, name: m.name, typeId: m.typeId } : null;
  };
  system.launchMonsterAt = (x, y, z, radius, options = {}) => {
    if (!system.loaded || !system.enabled) return null;
    const m = findHittableMonsterAt(Number(x), Number(y), Number(z), Math.max(0.05, Number(radius) || 0.4), options.exclude || options.excludeIds);
    if (!m) return null;
    let tx = m.x, tz = m.z;
    if (options.target) { tx = Number(options.target.x); tz = Number(options.target.z); }
    else if (options.direction) {
      const dist = Math.max(0, Number(options.distance) || 0);
      tx = m.x + Number(options.direction.x) * dist;
      tz = m.z + Number(options.direction.z) * dist;
    }
    if (!Number.isFinite(tx) || !Number.isFinite(tz)) { tx = m.x; tz = m.z; }
    return launchMonster(m, tx, tz, options);
  };
  system.trapMonsterAt = (x, y, z, radius, seconds) => {
    const m = findNearestMonsterAt(x, y, z, radius);
    if (!m) return null;
    const weightLevel = Math.max(1, Number(m.def.weightLevel) || 1);
    const baseSeconds = Number(m.def.bubbleTrapSeconds) || Number(seconds) || 2.0;
    const duration = Math.max(0.2, baseSeconds * weightTrapFactor(weightLevel));
    trapMonster(m, duration);
    return { id: m.id, name: m.name, typeId: m.typeId, seconds: duration, baseSeconds, weightLevel };
  };
  system.getDebugInfo = () => {
    const player = (() => { try { return getPlayer(); } catch { return null; } })();
    const elapsed = getElapsed();
    return {
      enabled: system.enabled,
      visionVisible: system.visionVisible,
      loaded: system.loaded,
      error: system.error,
      count: system.monsters.length,
      chasing: system.chasing,
      targetable: !!(player && player.targetable),
      player: player ? { x: Number(player.x.toFixed(2)), y: Number((player.y || 0).toFixed(2)), z: Number(player.z.toFixed(2)), targetable: !!player.targetable, carriesCore: !!player.carriesCore, stealthed: !!player.stealthed } : null,
      playerSpawn: { x: Number(fixedPlayerSpawn.x.toFixed(2)), z: Number(fixedPlayerSpawn.z.toFixed(2)) },
      flashlightBeam: system.flashlightBeam ? { active: true, range: system.flashlightBeam.range, halfAngleRad: system.flashlightBeam.halfAngleRad } : null,
      navReady: system.navReady,
      navNodes: nav.nodes.length,
      navWalkable: nav.walkableIds.length,
      navSpawnable: nav.spawnIds.length,
      blockedDoorEdges: activeBlockedEdges ? activeBlockedEdges.size : 0,
      monsters: system.monsters.map((m) => ({
        id: m.id,
        name: m.name,
        typeId: m.typeId,
        ai: m.def.ai || 'sight',
        rootVisible: m.root.visible,
        visualVisible: !!(m.visual && m.visual.visible),
        visualPosition: m.visual ? [Number(m.visual.position.x.toFixed(3)), Number(m.visual.position.y.toFixed(3)), Number(m.visual.position.z.toFixed(3))] : null,
        visualScale: m.visual ? Number(m.visual.scale.x.toFixed(3)) : null,
        size: m.size || null,
        trapRadius: m.trapRadius || null,
        bubbleVisible: !!(m.trapBubble && m.trapBubble.visible),
        state: m.state,
        action: m.currentActionName || null,
        x: m.x, y: m.root.position.y, z: m.z,
        facing: m.facing,
        facingDeg: Math.round(m.facing * 180 / Math.PI),
        canSee: !!m.canSee,
        wasSeeing: !!m.wasSeeing,
        aggro: !!m.aggro,
        blinding: !!m.blinding,
        gone: !!m.gone,
        goneRemaining: m.gone ? Math.max(0, m.goneUntil - elapsed) : 0,
        lightExposure: Number((m.lightExposure || 0).toFixed(3)),
        hearingRangeM: Number(m.def.hearing && m.def.hearing.rangeM) || 0,
        hearingGraceS: Number(m.def.hearing && m.def.hearing.graceSeconds) || 0,
        lastHeardAge: Number.isFinite(m.lastHeardAt) ? Math.max(0, elapsed - m.lastHeardAt) : null,
        sightMemoryS: m.def.ai === 'sight' ? Number(m.def.sightMemorySeconds == null ? DEFAULT_SIGHT_MEMORY_S : m.def.sightMemorySeconds) : 0,
        lastSeenAge: Number.isFinite(m.lastSeenAt) ? Math.max(0, elapsed - m.lastSeenAt) : null,
        detectionRangeM: Number(m.def.ghost && m.def.ghost.detectionRangeM) || 0,
        navPathLength: m.navPath ? m.navPath.length : 0,
        navDirect: !!m.navDirect,
        patrolTarget: m.patrolTarget ? { x: Number(m.patrolTarget.x.toFixed(2)), z: Number(m.patrolTarget.z.toFixed(2)) } : null,
        ghostTarget: m.ghostTarget ? { x: Number(m.ghostTarget.x.toFixed(2)), z: Number(m.ghostTarget.z.toFixed(2)) } : null,
        debugFreeze: !!m.debugFreeze,
        trappedRemaining: m.state === 'trapped' ? Math.max(0, m.trappedUntil - elapsed) : 0,
        launched: !!m.launch,
        launch: m.launch ? { fromX: Number(m.launch.fromX.toFixed(2)), fromZ: Number(m.launch.fromZ.toFixed(2)), toX: Number(m.launch.toX.toFixed(2)), toZ: Number(m.launch.toZ.toFixed(2)), duration: Number(m.launch.duration.toFixed(3)), remaining: Number(Math.max(0, m.launch.startAt + m.launch.duration - elapsed).toFixed(3)) } : null,
        stunnedRemaining: Number(Math.max(0, (m.stunnedUntil || 0) - elapsed).toFixed(3)),
        lastKnockback: m.lastKnockback ? { ...m.lastKnockback } : null,
        cooldown: m.cooldown,
        attackAggroRemaining: m.attackAggroUntil != null && Number.isFinite(m.attackAggroUntil) ? Math.max(0, m.attackAggroUntil - elapsed) : 0,
        lastAttackedAge: Number.isFinite(m.lastAttackedAt) ? Math.max(0, elapsed - m.lastAttackedAt) : null,
        routeTarget: null,
        fanVisible: !!(m.fan && m.fan.mesh.visible),
        fanGeometry: m.fan ? m.fan.mesh.geometry.attributes.position.count : 0,
        modelLoaded: !!m.visual,
        height: m.height,
        bodyRadius: m.bodyRadius,
        weightLevel: Number(m.def.weightLevel) || 1,
        bubbleTrapSeconds: Number(m.def.bubbleTrapSeconds) || 2.0,
        visionRangeM: Number(m.def.vision && m.def.vision.rangeM) || 14,
        visionHalfAngleDeg: Number(m.def.vision && m.def.vision.halfAngleDeg) || 35,
        spawnNodeId: m.spawnNodeId,
      })),
    };
  };
  system.debugNavPath = (fromX, fromZ, toX, toZ) => {
    if (!nav.built) return null;
    const startId = nearestNavNode(Number(fromX), Number(fromZ), { requireEdge: false });
    const goalId = nearestNavNode(Number(toX), Number(toZ), { requireEdge: false });
    const ids = navPathFind(startId, goalId, currentBlockedEdges());
    return {
      startId, goalId,
      pathLength: ids ? ids.length : 0,
      points: ids ? ids.map((id) => navCenter(id)) : [],
      startWalkable: !!(nav.nodes[startId] && nav.nodes[startId].walkable),
      goalWalkable: !!(nav.nodes[goalId] && nav.nodes[goalId].walkable),
    };
  };
  system.debugPlaceMonster = (index, layoutX, layoutY, facingRad, freeze = false) => {
    const m = system.monsters[Number(index) || 0];
    if (!m) return null;
    const v = layoutPoint([layoutX, layoutY]);
    m.x = v.x; m.z = v.z;
    m.root.position.set(v.x, 0, v.z);
    if (Number.isFinite(facingRad)) { m.facing = wrapAngle(facingRad); m.root.rotation.y = m.facing; }
    m.state = 'patrol';
    m.launch = null;
    m.stunnedUntil = 0;
    m.lastKnockback = null;
    m.pause = 0;
    m.patrolTarget = null;
    m.patrolWait = 0;
    m.patrolStuck = 0;
    m.ghostTarget = null;
    m.ghostWait = 0.4;
    m.debugFreeze = !!freeze;
    m.wasSeeing = false;
    m.canSee = false;
    m.cooldown = 0;
    m.root.position.y = 0;
    m.navPath = [];
    m.navIndex = 0;
    m.navDirect = false;
    m.navTargetCell = -1;
    m.navNextThinkAt = 0;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.lastSeenAt = -Infinity;
    m.lastHeardAt = -Infinity;
    m.lastHeardKind = null;
    m.aggro = false;
    m.blinding = false;
    m.attackAggroUntil = -Infinity;
    m.lastAttackedAt = -Infinity;
    m.lightExposure = 0;
    m.gone = false;
    m.goneUntil = 0;
    m.root.visible = system.enabled;
    if (m.trapBubble) m.trapBubble.visible = false;
    if (m.visual) { m.visual.rotation.x = 0; m.visual.rotation.z = 0; m.visual.position.y = (m.visualBaseY || 0) + (m.hoverHeight || 0); }
    playAction(m, 'idle');
    updateFan(m, true);
    return { id: m.id, x: m.x, z: m.z, facing: m.facing };
  };
  system.debugTrap = (index, seconds = 2) => {
    const m = system.monsters[Number(index) || 0];
    if (!m) return false;
    return trapMonster(m, seconds);
  };
  system.getPlayerTargetable = () => {
    const p = (() => { try { return getPlayer(); } catch { return null; } })();
    return !!(p && p.targetable);
  };
  system.load = async () => {
    try {
      if (!nav.built) buildNavGraph();
      const minSpawn = Math.max(0, Number(spawnRules.minDistanceFromPlayerSpawnM) || 30);
      const minSep = Math.max(0, Number(spawnRules.minSeparationM) || 8);
      const chosenIds = new Set();
      const chosenPoints = [];
      const spawnNodes = [];
      for (const spawn of spawns) {
        let nodeId = -1;
        for (let attempt = 0; attempt < 600; attempt++) {
          const cand = pickSpawnNode(chosenIds, minSpawn, null);
          if (cand < 0) break;
          const p = navCenter(cand);
          if (chosenPoints.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= minSep)) { nodeId = cand; break; }
        }
        if (nodeId < 0) nodeId = pickSpawnNode(chosenIds, minSpawn, null);
        if (nodeId < 0) nodeId = nav.spawnIds.length ? nav.spawnIds[Math.floor(Math.random() * nav.spawnIds.length)] : -1;
        if (nodeId >= 0) {
          chosenIds.add(nodeId);
          chosenPoints.push(navCenter(nodeId));
        }
        spawnNodes.push(nodeId);
      }
      let index = 0;
      for (let si = 0; si < spawns.length; si++) {
        const m = spawnMonster(spawns[si], spawnNodes[si] ?? -1);
        if (!m) continue;
        m.phase = index * 1.77;
        index += 1;
      }
      const loader = new GLTFLoader();
      await Promise.all(system.monsters.map(async (m) => {
        const url = m.def.model ? new URL(m.def.model, MODEL_BASE).href : (modelUrl || DEFAULT_MODEL_URL);
        try {
          const instance = await loader.loadAsync(url);
          setupModel(m, instance);
          if (m.ai === 'ghost') updateGhostHover(m, getElapsed());
        } catch (error) {
          system.error = error && error.message ? error.message : String(error);
          console.warn('[ashen] monster model failed for ' + m.id, error);
        }
      }));
      system.loaded = system.monsters.some((m) => !!m.visual);
      if (!system.enabled) system.setEnabled(false);
      if (!system.visionVisible) system.setVisionVisible(false);
      for (const m of system.monsters) updateFan(m, true);
      return system.loaded;
    } catch (error) {
      system.error = error && error.message ? error.message : String(error);
      system.loaded = false;
      console.warn('[ashen] monster system load failed', error);
      return false;
    }
  };
  return system;
}

export { DEFAULT_MODEL_URL };
