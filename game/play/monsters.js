import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createBubbleMaterial, createBubbleMesh, setBubbleTime } from './bubble.js';

/*
 * Monster runtime: directional vision cones (ray-cast clipped to walls / closed doors / tall solids),
 * patrol, chase, capture attacks, and bubble trapping. The first monster type is the example robot.
 */
const FAN_RAYS = 24;
const FAN_INTERVAL = 0.065;
const FAN_Y = 0.075;
const DEFAULT_MODEL_URL = new URL('../assets/models/RobotExpressive.glb', import.meta.url).href;
const MAX_VERTICAL_SIGHT = 2.5;
const BUBBLE_LIFT_M = 1.0;
// Weight tier 1 is the lightest; higher future tiers shorten the bubble trap time.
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
function floorColor() { return 0; }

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
function wallSegmentsFromLayout(layout, cellM) {
  return buildWallSegments(layout, cellM);
}

/* Ray-cast against the layout wall grid, plus runtime tall solids and currently closed doors. */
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

export function createMonsterSystem(options) {
  const {
    scene, modelUrl, monsterData, layout, layoutPoint, collidesAt, getPlayer, getDoors, solids,
    getDoorSegments, getElapsed, enabled: initialEnabled = true, visionVisible: initialVisionVisible = true,
    onLockOn = () => {}, onCapture = () => {}, onChaseChange = () => {}, audio = null,
  } = options;
  const system = {
    enabled: !!initialEnabled,
    visionVisible: !!initialVisionVisible,
    monsters: [],
    chasing: false,
    doorSegments: [],
    loaded: false,
    error: null,
  };
  const doorSegmentsGetter = typeof getDoorSegments === 'function' ? getDoorSegments : () => [];
  const wallSegments = wallSegmentsFromLayout(layout, 6);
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

  function getType(spawn) { return types[spawn && spawn.type] || null; }
  function makeClipAction(m, kind, clipName) {
    if (!clipName || !m.clips) return null;
    const clip = m.clips.find((c) => c.name === clipName) || m.clips.find((c) => c.name.toLowerCase() === String(clipName).toLowerCase());
    if (!clip) return null;
    return m.mixer.clipAction(clip);
  }
  function setupModel(m, instanceGltf) {
    if (!instanceGltf) return false;
    m.clips = instanceGltf.animations || [];
    // Each monster gets its own freshly parsed GLB scene: cloning skinned soldiers can leave
    // skeleton bindings inconsistent in some browsers, so load-independent instances are safer.
    const visual = instanceGltf.scene;
    visual.name = 'MonsterVisual_' + m.id;
    visual.traverse((o) => {
      if (o.isMesh || o.isSkinnedMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; }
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
    m.height = size.y;
    m.bodyRadius = Number(def.bodyRadiusM) || Math.max(0.45, Math.min(0.62, Math.max(size.x, size.z) * 0.36));
    m.trapRadius = Math.max(1.0, Math.min(1.3, m.height * 0.68));
    m.size = { x: size.x, y: size.y, z: size.z };
    m.root.add(visual);
    m.mixer = new THREE.AnimationMixer(visual);
    const anims = def.animations || {};
    m.actions = {
      idle: makeClipAction(m, 'idle', anims.idle || 'Idle'),
      patrol: makeClipAction(m, 'patrol', anims.patrol || 'Walking'),
      chase: makeClipAction(m, 'chase', anims.chase || 'Running'),
      capture: makeClipAction(m, 'capture', anims.capture || 'Punch'),
    };
    m.currentAction = null;
    m.currentActionName = null;
    // Trap bubble surrounds the whole robot while floating.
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
    if (m.currentAction === next) { m.currentActionName = kind; return; }
    if (m.currentAction) m.currentAction.fadeOut(Math.max(0.05, fade));
    next.reset();
    next.enabled = true;
    if (kind === 'capture') {
      next.setLoop(THREE.LoopOnce, 1);
      next.clampWhenFinished = true;
      next.timeScale = 1.25;
    } else {
      next.setLoop(THREE.LoopRepeat, Infinity);
      next.clampWhenFinished = false;
      next.timeScale = kind === 'chase' ? 1.13 : (kind === 'patrol' ? 0.92 : 1.0);
    }
    next.fadeIn(Math.max(0.02, fade)).play();
    m.currentAction = next;
    m.currentActionName = kind;
  }
  function spawnMonster(spawn) {
    const def = getType(spawn);
    if (!def) return;
    const routeM = Array.isArray(spawn.route) && spawn.route.length >= 2 ? spawn.route : null;
    if (!routeM) return;
    const route = routeM.map((p) => { const v = layoutPoint(p); return { x: v.x, z: v.z }; });
    const startFrac = Math.min(1, Math.max(0, Number(spawn.start) || 0));
    const sx = route[0].x + (route[1].x - route[0].x) * startFrac;
    const sz = route[0].z + (route[1].z - route[0].z) * startFrac;
    const root = new THREE.Group();
    root.name = 'Ashen_Monster_' + spawn.id;
    const m = {
      id: spawn.id,
      spawnId: spawn.id,
      name: spawn.name || def.name,
      typeId: def.id,
      def,
      root,
      visual: null,
      mixer: null,
      actions: {},
      currentAction: null,
      currentActionName: null,
      route,
      routeTarget: startFrac >= 0.999 ? 0 : 1,
      x: sx,
      z: sz,
      facing: 0,
      pause: 0,
      cooldown: 0,
      attackElapsed: 0,
      attackHit: false,
      attackRecover: 0,
      state: 'patrol',
      trail: [],
      trailAccum: 0,
      returnIndex: -1,
      stateBeforeTrap: 'patrol',
      trappedUntil: 0,
      trapBubble: null,
      trapRadius: 1,
      height: 1.68,
      bodyRadius: 0.5,
      wasSeeing: false,
      canSee: false,
      fan: null,
      lastFanTime: -1,
      blockTime: 0,
      debugFreeze: false,
      baseY: 0,
      tempTarget: null,
    };
    const dx = route[1].x - route[0].x, dz = route[1].z - route[0].z;
    if (startFrac >= 0.999) {
      m.facing = Math.atan2(route[0].x - sx, route[0].z - sz);
    } else {
      m.facing = Math.atan2(dx, dz);
    }
    root.position.set(sx, 0, sz);
    root.rotation.y = m.facing;
    root.visible = system.enabled;
    scene.add(root);
    const fan = buildFanGeometry(fanIdleMat, fanIdleEdge);
    fan.mesh.visible = system.visionVisible;
    fan.edge.visible = system.visionVisible;
    scene.add(fan.mesh);
    scene.add(fan.edge);
    m.fan = fan;
    system.monsters.push(m);
    return m;
  }

  function computeDoorSegments() {
    try {
      const raw = doorSegmentsGetter();
      if (Array.isArray(raw)) return raw;
    } catch {}
    // Fallback: derive from the game's door map when the caller does not provide prebuilt segments.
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
    const visible = system.enabled && system.visionVisible && m.state !== 'trapped';
    m.fan.mesh.visible = visible;
    m.fan.edge.visible = visible;
    if (!visible) return;
    setFanColor(m);
    const elapsed = getElapsed();
    if (!force && m.lastFanTime >= 0 && elapsed - m.lastFanTime < FAN_INTERVAL) return;
    m.lastFanTime = elapsed;
    const def = m.def;
    const vd = def.vision || {};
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
    if (system.visionVisible) {
      m.fan.mesh.visible = true;
      m.fan.edge.visible = true;
    }
  }
  function moveMonster(m, dx, dz) {
    const radius = m.bodyRadius || 0.5;
    const tryPos = (nx, nz) => {
      if (nx < 0.2 || nz > -0.2 || nx > 191.8 || nz < -191.8) return false;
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
  function turnTo(m, targetYaw, dt, rate) {
    const maxTurn = rate * dt;
    const delta = angleDelta(m.facing, targetYaw);
    m.facing = wrapAngle(m.facing + Math.max(-maxTurn, Math.min(maxTurn, delta)));
    m.root.rotation.y = m.facing;
  }
  function recordTrail(m) {
    if (!m.trail.length) m.trail.push({ x: m.x, z: m.z });
    const last = m.trail[m.trail.length - 1];
    if (Math.hypot(m.x - last.x, m.z - last.z) >= 0.55) {
      m.trail.push({ x: m.x, z: m.z });
      if (m.trail.length > 160) m.trail.shift();
    }
  }
  function enterChase(m) {
    m.state = 'chase';
    m.trail = [{ x: m.x, z: m.z }];
    m.trailAccum = 0;
    m.returnIndex = -1;
    m.blockTime = 0;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    playAction(m, 'chase');
  }
  function loseTarget(m) {
    if (m.state !== 'chase' && m.state !== 'attack') return;
    m.state = 'return';
    m.returnIndex = m.trail.length - 1;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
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
    if (!m || m.state === 'trapped') {
      if (m && m.state === 'trapped') {
        m.trappedUntil = Math.max(m.trappedUntil, getElapsed() + seconds);
        if (m.trapBubble) m.trapBubble.visible = true;
        return true;
      }
      return false;
    }
    m.stateBeforeTrap = (m.state === 'patrol' || m.state === 'return') ? 'patrol' : 'return';
    m.state = 'trapped';
    m.trappedUntil = getElapsed() + Math.max(0.1, seconds);
    m.wasSeeing = false;
    m.canSee = false;
    m.attackElapsed = 0;
    m.attackHit = false;
    m.attackRecover = 0;
    m.pause = 0;
    m.trapBubble.visible = true;
    playAction(m, 'idle');
    return true;
  }
  function releaseTrap(m) {
    if (m.trapBubble) m.trapBubble.visible = false;
    m.root.position.y = 0;
    m.visual.rotation.z = 0;
    m.visual.rotation.x = 0;
    m.state = m.stateBeforeTrap === 'patrol' ? 'patrol' : 'return';
    m.returnIndex = m.trail.length - 1;
    m.pause = m.state === 'patrol' ? 0.6 : 0;
    playAction(m, m.state === 'patrol' ? 'patrol' : 'patrol');
    if (m.state === 'patrol' && !(m.pause > 0)) m.state = 'patrol';
  }
  function findNearestMonsterAt(x, y, z, radius) {
    let best = null, bestD = Infinity;
    for (const m of system.monsters) {
      if (!system.enabled) continue;
      const cy = m.root.position.y + m.trapRadius * 0.5;
      const dx = x - m.x, dz = z - m.z, dy = y - cy;
      // hitbox: a vertical capsule around the robot; trapped target is still hittable
      const horiz = Math.hypot(dx, dz);
      const hitR = (m.bodyRadius || 0.5) + radius + 0.25;
      if (horiz > hitR) continue;
      if (Math.abs(dy) > (m.height * 0.5 + radius)) continue;
      const d = horiz + Math.abs(dy) * 0.25;
      if (d < bestD) { best = m; bestD = d; }
    }
    return best;
  }
  function updatePatrol(m, dt) {
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const chase = m.def.chase || {};
    const speed = Number(chase.patrolSpeedMps) || 1.2;
    if (m.pause > 0) {
      m.pause -= dt;
      playAction(m, 'idle');
      if (m.pause <= 0) {
        m.routeTarget = m.routeTarget === 0 ? 1 : 0;
      }
      return;
    }
    const target = m.route[m.routeTarget];
    const dx = target.x - m.x, dz = target.z - m.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.18) {
      m.pause = 1.15;
      playAction(m, 'idle');
      return;
    }
    const targetYaw = Math.atan2(dx, dz);
    turnTo(m, targetYaw, dt, 2.2);
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const step = Math.min(dist, speed * dt);
    const moved = moveMonster(m, dx / dist * step, dz / dist * step);
    if (moved) {
      m.blockTime = 0;
      playAction(m, 'patrol');
    } else {
      m.blockTime += dt;
      playAction(m, 'idle');
      if (m.blockTime > 1.0) { m.pause = 0.45; m.blockTime = 0; }
    }
  }
  function updateReturn(m, dt) {
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const chase = m.def.chase || {};
    const speed = Math.min(Number(chase.chaseSpeedMps) || 3.55, Number(chase.patrolSpeedMps) || 1.2) * 1.45;
    if (m.pause > 0) { m.pause -= dt; playAction(m, 'idle'); return; }
    if (!m.trail.length) { m.state = 'patrol'; m.pause = 0; return; }
    let target = m.trail[Math.max(0, Math.min(m.returnIndex, m.trail.length - 1))];
    let dist = Math.hypot(target.x - m.x, target.z - m.z);
    if (dist <= 0.22) {
      if (m.returnIndex > 0) { m.returnIndex -= 1; target = m.trail[m.returnIndex]; dist = Math.hypot(target.x - m.x, target.z - m.z); }
      else { m.trail = []; m.state = 'patrol'; m.pause = 0.5; m.blockTime = 0; return; }
    }
    const dx = target.x - m.x, dz = target.z - m.z;
    if (dist > 0.05) turnTo(m, Math.atan2(dx, dz), dt, 3.2);
    if (m.debugFreeze) { playAction(m, 'idle'); return; }
    const moved = moveMonster(m, dx / dist * Math.min(speed * dt, dist), dz / dist * Math.min(speed * dt, dist));
    if (moved) {
      m.blockTime = 0;
      playAction(m, 'patrol');
    } else {
      m.blockTime += dt;
      if (m.blockTime > 1.4) {
        // Give up returning through a blocked path; settle and resume patrol locally.
        m.trail = [];
        m.state = 'patrol';
        m.pause = 0.7;
        m.blockTime = 0;
      }
    }
  }
  function updateAttack(m, dt, player) {
    const chase = m.def.chase || {};
    const targetYaw = Math.atan2(player.x - m.x, player.z - m.z);
    if (m.facing !== targetYaw) turnTo(m, targetYaw, dt, 4.0);
    m.attackElapsed += dt;
    if (m.attackElapsed >= m.attackRecover && m.attackHit) {
      if (m.canSee && player.targetable) { m.state = 'chase'; playAction(m, 'chase'); }
      else loseTarget(m);
      return;
    }
    const windup = Number(chase.captureWindupS) || 0.45;
    if (!m.attackHit && m.attackElapsed >= windup) {
      const dist = Math.hypot(player.x - m.x, player.z - m.z);
      if (player.targetable && dist <= (Number(chase.captureRangeM) || 1.9) + 0.45) {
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
      if (m.canSee && player.targetable) { m.state = 'chase'; playAction(m, 'chase'); }
      else loseTarget(m);
    }
  }
  function updateMonster(m, dt, time, player, doorSegments) {
    if (!m.visual) return;
    if (m.cooldown > 0) m.cooldown = Math.max(0, m.cooldown - dt);
    m.mixer.update(dt);
    if (m.state === 'trapped') {
      const lift = BUBBLE_LIFT_M;
      m.root.position.y = damp(m.root.position.y, lift, 6, dt);
      if (m.visual) {
        m.visual.rotation.z = Math.sin(time * 3.1 + (m.phase || 0)) * 0.065;
        m.visual.rotation.x = Math.cos(time * 2.4 + (m.phase || 0)) * 0.045;
      }
      if (m.trapBubble) {
        m.trapBubble.rotation.y += dt * 1.1;
        const s = 1 + Math.sin(time * 5.2) * 0.035;
        m.trapBubble.scale.setScalar(s);
      }
      if (time >= m.trappedUntil) {
        releaseTrap(m);
      }
      updateFan(m);
      return;
    }
    // Normal (non-trapped) vertical smoothing: return to ground after any trap or debug placement.
    if (m.root.position.y > 0.001) m.root.position.y = damp(m.root.position.y, 0, 10, dt);
    m.canSee = canSeePlayer(m, player);
    if (m.canSee && !m.wasSeeing) {
      onLockOn(m);
    }
    m.wasSeeing = m.canSee;
    if (m.canSee) {
      if (m.state === 'patrol' || m.state === 'return') enterChase(m);
      if (m.state === 'chase' || m.state === 'attack') {
        if (m.state === 'chase') {
          const chase = m.def.chase || {};
          const dx = player.x - m.x, dz = player.z - m.z;
          const dist = Math.hypot(dx, dz);
          turnTo(m, Math.atan2(dx, dz), dt, Number(chase.turnRateRadS) || 7.0);
          const captureRange = Number(chase.captureRangeM) || 1.9;
          if (dist > captureRange * 0.76) {
            const step = Math.min(dist - captureRange * 0.76, (Number(chase.chaseSpeedMps) || 3.55) * dt);
            if (step > 0 && !m.debugFreeze) {
              recordTrail(m);
              moveMonster(m, dx / dist * step, dz / dist * step);
            }
            playAction(m, 'chase');
          } else {
            playAction(m, 'chase');
          }
          if (dist <= captureRange && m.cooldown <= 0 && player.targetable) beginAttack(m);
        } else if (m.state === 'attack') {
          updateAttack(m, dt, player);
        }
      }
    } else if (m.state === 'chase' || m.state === 'attack') {
      loseTarget(m);
    }
    if (m.state === 'patrol') updatePatrol(m, dt);
    else if (m.state === 'return') updateReturn(m, dt);
    if (m.facing !== m.root.rotation.y) m.root.rotation.y = m.facing;
    if (m.state !== 'patrol' && m.state !== 'return') {
      // chase/attack animation is handled above; trapped returns early.  The flags below only keep the
      // robot on the ground when a chase ends.
    }
    updateFan(m);
  }
  function updateMixersOnly(dt) {
    for (const m of system.monsters) {
      if (m.mixer) m.mixer.update(dt);
    }
  }

  system.setEnabled = (value) => {
    system.enabled = !!value;
    for (const m of system.monsters) {
      m.root.visible = system.enabled;
      if (m.fan) {
        const show = system.enabled && system.visionVisible && m.state !== 'trapped';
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
      const show = system.enabled && system.visionVisible && m.state !== 'trapped';
      m.fan.mesh.visible = show;
      m.fan.edge.visible = show;
    }
  };
  system.update = (dt, time) => {
    if (!system.loaded) return;
    if (!system.enabled) {
      updateMixersOnly(dt);
      return;
    }
    setBubbleTime(trapMaterial, time);
    system.doorSegments = computeDoorSegments();
    const player = getPlayer() || { x: 0, y: 0, z: 0, targetable: false };
    for (const m of system.monsters) updateMonster(m, dt, time, player, system.doorSegments);
    let chasing = false;
    for (const m of system.monsters) {
      if (m.state === 'chase' || m.state === 'attack') { chasing = true; break; }
    }
    if (chasing !== system.chasing) {
      system.chasing = chasing;
      onChaseChange(chasing);
    }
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
    const player = getPlayer() || null;
    return {
      enabled: system.enabled,
      visionVisible: system.visionVisible,
      loaded: system.loaded,
      error: system.error,
      count: system.monsters.length,
      chasing: system.chasing,
      targetable: !!(player && player.targetable),
      monsters: system.monsters.map((m) => ({
        id: m.id,
        name: m.name,
        typeId: m.typeId,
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
        trappedRemaining: m.state === 'trapped' ? Math.max(0, m.trappedUntil - getElapsed()) : 0,
        cooldown: m.cooldown,
        routeTarget: m.routeTarget,
        fanVisible: !!(m.fan && m.fan.mesh.visible),
        fanGeometry: m.fan ? m.fan.mesh.geometry.attributes.position.count : 0,
        modelLoaded: !!m.visual,
        height: m.height,
        bodyRadius: m.bodyRadius,
        weightLevel: Number(m.def.weightLevel) || 1,
        bubbleTrapSeconds: Number(m.def.bubbleTrapSeconds) || 2.0,
        visionRangeM: Number(m.def.vision && m.def.vision.rangeM) || 14,
        visionHalfAngleDeg: Number(m.def.vision && m.def.vision.halfAngleDeg) || 35,
      })),
    };
  };
  system.debugPlaceMonster = (index, layoutX, layoutY, facingRad, freeze = false) => {
    const m = system.monsters[Number(index) || 0];
    if (!m) return null;
    const v = layoutPoint([layoutX, layoutY]);
    m.x = v.x; m.z = v.z;
    m.root.position.x = v.x; m.root.position.z = v.z;
    if (Number.isFinite(facingRad)) { m.facing = wrapAngle(facingRad); m.root.rotation.y = m.facing; }
    m.state = 'patrol';
    m.pause = 0;
    m.trail = [];
    m.debugFreeze = !!freeze;
    m.wasSeeing = false;
    m.canSee = false;
    m.cooldown = 0;
    m.root.position.y = 0;
    if (m.trapBubble) m.trapBubble.visible = false;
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
    const p = getPlayer();
    return !!(p && p.targetable);
  };
  // Load one independent robot instance per spawn.
  system.load = async () => {
    try {
      const loader = new GLTFLoader();
      const url = modelUrl || DEFAULT_MODEL_URL;
      let i = 0;
      for (const spawn of spawns) {
        const m = spawnMonster(spawn);
        if (!m) continue;
        m.phase = i * 1.77;
        try {
          const instance = await loader.loadAsync(url);
          setupModel(m, instance);
        } catch (error) {
          system.error = error && error.message ? error.message : String(error);
          console.warn('[ashen] monster model failed for ' + m.id, error);
        }
        i += 1;
      }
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
