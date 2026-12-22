import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const TORCH_LIGHT_POOL = 12;
const TORCH_BASE_INTENSITY = 20.0;
const TORCH_LIGHT_DISTANCE = 18.0;
const TORCH_LIGHT_DECAY = 1.8;

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function range(rng, a, b) { return a + (b - a) * rng(); }
function pick(rng, list) { return list[Math.floor(rng() * list.length) % list.length]; }
function clamp01(v) { return Math.min(1, Math.max(0, v)); }

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  return canvas;
}

/* ------------------------------------------------------------------ */
/* Irregular, randomly varied stone wall textures                      */
/* ------------------------------------------------------------------ */
export function makeStoneTexture(seed, palette, mortar, mossy) {
  const size = 768;
  const n = 7;
  const cell = size / n;
  const rng = mulberry32(seed);
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const parseHex = (hex) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  const baseRgb = palette.map(parseHex);
  const [mr, mg, mb] = parseHex(mortar);
  const jitter = cell * 0.39;
  const seeds = new Array(n * n);
  for (let gy = 0; gy < n; gy++) for (let gx = 0; gx < n; gx++) {
    const base = baseRgb[Math.floor(range(rng, 0, baseRgb.length)) % baseRgb.length];
    const tone = range(rng, 0.80, 1.16);
    seeds[gy * n + gx] = {
      x: (gx + 0.5) * cell + range(rng, -jitter, jitter),
      y: (gy + 0.5) * cell + range(rng, -jitter, jitter),
      r: base[0] * tone, g: base[1] * tone, b: base[2] * tone,
    };
  }
  const image = ctx.createImageData(size, size);
  const data = image.data;
  const half = size * 0.5;
  for (let y = 0; y < size; y++) {
    const gy = Math.floor(y / cell);
    for (let x = 0; x < size; x++) {
      const gx = Math.floor(x / cell);
      let d1 = Infinity, d2 = Infinity, best = null;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const ix = ((gx + ox) % n + n) % n;
        const iy = ((gy + oy) % n + n) % n;
        const s = seeds[iy * n + ix];
        let dx = x - s.x;
        let dy = y - s.y;
        if (dx > half) dx -= size; else if (dx < -half) dx += size;
        if (dy > half) dy -= size; else if (dy < -half) dy += size;
        const dd = dx * dx + dy * dy;
        if (dd < d1) { d2 = d1; d1 = dd; best = s; }
        else if (dd < d2) { d2 = dd; }
      }
      const dist1 = Math.sqrt(d1), dist2 = Math.sqrt(d2);
      const edge = dist2 - dist1;
      const mortarWidth = 2.5 + (rng() - 0.5) * 0.9;
      const grain = 0.92 + rng() * 0.16;
      let r, g, b;
      if (edge < mortarWidth) {
        const v = mdNoise(x, y);
        r = mr * (0.82 + v * 0.28); g = mg * (0.82 + v * 0.28); b = mb * (0.82 + v * 0.28);
      } else {
        const bevel = Math.min(1, edge / 26);
        const shade = (0.70 + bevel * 0.34) * grain;
        r = best.r * shade; g = best.g * shade; b = best.b * shade;
        const faceTone = 0.955 + 0.09 * mdNoise(x * 0.7 + 13, y * 0.7 + 7);
        r *= faceTone; g *= faceTone; b *= faceTone;
      }
      const i = (y * size + x) * 4;
      data[i] = Math.max(0, Math.min(255, r));
      data[i + 1] = Math.max(0, Math.min(255, g));
      data[i + 2] = Math.max(0, Math.min(255, b));
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // cracks
  ctx.save();
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = 'rgba(18,15,12,' + range(rng, 0.3, 0.6).toFixed(2) + ')';
    ctx.lineWidth = range(rng, 0.8, 2.1);
    ctx.beginPath();
    let cx = range(rng, 0, size), cy = range(rng, 0, size);
    ctx.moveTo(cx, cy);
    for (let k = 0; k < 4; k++) {
      cx += range(rng, -24, 24); cy += range(rng, -24, 24);
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }
  // damp and moss blotches
  for (let i = 0; i < 11; i++) {
    const cx = range(rng, 0, size), cy = range(rng, 0, size), rad = range(rng, 60, 210);
    const gr = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
    const col = mossy ? '66,96,46' : '70,64,51';
    const alpha = mossy ? range(rng, 0.22, 0.48) : range(rng, 0.1, 0.22);
    gr.addColorStop(0, 'rgba(' + col + ',' + alpha.toFixed(2) + ')');
    gr.addColorStop(0.55, 'rgba(' + col + ',' + (alpha * 0.45).toFixed(2) + ')');
    gr.addColorStop(1, 'rgba(' + col + ',0)');
    ctx.fillStyle = gr;
    ctx.fillRect(cx - rad, cy - rad, rad * 2, rad * 2);
  }
  // fine grain
  for (let i = 0; i < 7000; i++) {
    const light = rng() < 0.5;
    ctx.fillStyle = light ? 'rgba(255,247,226,' + range(rng, 0.015, 0.075).toFixed(3) + ')' : 'rgba(0,0,0,' + range(rng, 0.02, 0.1).toFixed(3) + ')';
    ctx.fillRect(range(rng, 0, size), range(rng, 0, size), range(rng, 0.7, 2.1), range(rng, 0.7, 2.1));
  }
  ctx.restore();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.flipY = false;
  return texture;
}

function mdNoise(x, y) {
  const v = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function applyIrregularWallTextures(mazeScene, renderer) {
  const wallTex = makeStoneTexture(4021, ['#746d61', '#807769', '#625f58', '#8c8374', '#6a665d', '#746b5d'], '#2e2a25', false);
  const boundaryTex = makeStoneTexture(4127, ['#5d5d52', '#6b6759', '#4e5049', '#76705f', '#58594d'], '#24221e', true);
  wallTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  boundaryTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const cache = new Map();
  const replaced = [];
  mazeScene.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    let changed = false;
    for (let i = 0; i < materials.length; i++) {
      const material = materials[i];
      if (!material) continue;
      const name = material.name || '';
      let source = null;
      if (name === 'MAT_Concrete_Wall' || name.includes('Concrete_Wall')) source = wallTex;
      else if (name === 'MAT_Concrete_Boundary' || name.includes('Concrete_Boundary')) source = boundaryTex;
      if (!source) continue;
      let clone = cache.get(material.uuid);
      if (!clone) {
        clone = material.clone();
        clone.name = material.name + '_random_stone';
        const texture = source.clone();
        texture.flipY = false;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.repeat.set(1.45, 1.0);
        texture.offset.set(0.07, 0.03);
        texture.needsUpdate = true;
        clone.map = texture;
        clone.needsUpdate = true;
        cache.set(material.uuid, clone);
      }
      if (Array.isArray(object.material)) object.material[i] = clone;
      else object.material = clone;
      changed = true;
    }
    if (changed) replaced.push(object.name);
  });
  return { wallTex, boundaryTex, replaced };
}

/* ------------------------------------------------------------------ */
/* Leaf / flame / light textures                                      */
/* ------------------------------------------------------------------ */
function makeLeafTexture() {
  const size = 256;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.translate(128, 128);
  const rng = mulberry32(9921);
  // A five-lobed ivy leaf drawn upright (stem at the bottom).
  ctx.beginPath();
  ctx.moveTo(0, 102);
  ctx.bezierCurveTo(-35, 84, -74, 72, -96, 39);
  ctx.bezierCurveTo(-72, 30, -54, 9, -57, -12);
  ctx.bezierCurveTo(-88, -10, -75, -46, -52, -44);
  ctx.bezierCurveTo(-49, -74, -23, -94, 0, -103);
  ctx.bezierCurveTo(23, -94, 49, -74, 52, -44);
  ctx.bezierCurveTo(75, -46, 88, -10, 57, -12);
  ctx.bezierCurveTo(54, 9, 72, 30, 96, 39);
  ctx.bezierCurveTo(74, 72, 35, 84, 0, 102);
  ctx.closePath();
  ctx.save();
  const g = ctx.createLinearGradient(-80, -90, 80, 90);
  g.addColorStop(0, '#5c8b38');
  g.addColorStop(0.42, '#3f6b2f');
  g.addColorStop(0.75, '#2e5029');
  g.addColorStop(1, '#223e22');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(15,29,13,0.65)';
  ctx.stroke();
  // veins: central midrib and side veins
  ctx.strokeStyle = 'rgba(155,190,104,0.72)';
  ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(0, 98); ctx.quadraticCurveTo(-3, 10, 0, -93); ctx.stroke();
  ctx.lineWidth = 1.2;
  for (const [sx, sy, ex, ey] of [[2, 65, -70, 38], [-1, 42, 65, 18], [1, 8, -45, -33], [-1, -8, 44, -33], [0, -38, -30, -73], [0, -38, 30, -73]]) {
    ctx.beginPath(); ctx.moveTo(0, sy); ctx.quadraticCurveTo((sx + ex) * 0.45, (sy + ey) * 0.45 - 6, ex, ey); ctx.stroke();
  }
  // subtle spots
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = 'rgba(220,222,140,' + range(rng, 0.04, 0.14).toFixed(2) + ')';
    ctx.beginPath(); ctx.arc(range(rng, -65, 65), range(rng, -70, 70), range(rng, 0.6, 2.3), 0, Math.PI * 2); ctx.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function makeFlameTexture() {
  const canvas = makeCanvas(96, 160);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 96, 160);
  ctx.save();
  ctx.translate(48, 84);
  const g = ctx.createRadialGradient(0, 30, 2, 0, 14, 75);
  g.addColorStop(0, 'rgba(255,255,226,1)');
  g.addColorStop(0.24, 'rgba(255,226,137,0.95)');
  g.addColorStop(0.52, 'rgba(255,148,56,0.78)');
  g.addColorStop(0.8, 'rgba(255,84,20,0.22)');
  g.addColorStop(1, 'rgba(255,60,8,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(0, -78);
  ctx.bezierCurveTo(20, -39, 37, -4, 27, 40);
  ctx.bezierCurveTo(19, 69, -19, 69, -27, 40);
  ctx.bezierCurveTo(-37, -4, -20, -39, 0, -78);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeHaloTexture() {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,241,196,0.9)');
  g.addColorStop(0.2, 'rgba(255,189,91,0.55)');
  g.addColorStop(0.52, 'rgba(255,130,48,0.16)');
  g.addColorStop(1, 'rgba(255,100,20,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeConeTexture() {
  const canvas = makeCanvas(64, 256);
  const ctx = canvas.getContext('2d');
  const vg = ctx.createLinearGradient(0, 0, 0, 256);
  vg.addColorStop(0, 'rgba(255,209,126,0.6)');
  vg.addColorStop(0.35, 'rgba(255,170,75,0.3)');
  vg.addColorStop(1, 'rgba(255,130,40,0)');
  ctx.fillStyle = vg; ctx.fillRect(0, 0, 64, 256);
  ctx.globalCompositeOperation = 'destination-in';
  const hg = ctx.createLinearGradient(0, 0, 64, 0);
  hg.addColorStop(0, 'rgba(0,0,0,0)');
  hg.addColorStop(0.5, 'rgba(0,0,0,1)');
  hg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = hg; ctx.fillRect(0, 0, 64, 256);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
/* Wall anchor sampling                                                */
/* ------------------------------------------------------------------ */
function edgeKey(kind, i, j) { return kind + ':' + i + ':' + j; }

function collectAnchors(layout, cellM) {
  const doors = new Set();
  for (const rec of layout.interactive_doors || []) if (rec.edge && rec.edge[0] !== 'boundary') doors.add(edgeKey(rec.edge[0], rec.edge[1], rec.edge[2]));
  for (const arch of layout.archways || []) if (arch.edge && arch.edge[0] !== 'boundary') doors.add(edgeKey(arch.edge[0], arch.edge[1], arch.edge[2]));
  const wallT = 0.5 * 2;
  const zones = (layout.zones || []).filter((z) => z.type === 'open_room' || z.type === 'drop_court');
  const groups = [];
  for (const zone of zones) {
    const rect = zone.rect_cells;
    if (!rect) continue;
    const [x0, x1, y0, y1] = rect;
    const cands = [];
    const push = (kind, i, j, normal) => {
      if (doors.has(edgeKey(kind, i, j))) return;
      const walls = layout.walls;
      const exists = kind === 'v' ? (walls.v[i] && walls.v[i][j]) : (walls.h[i] && walls.h[i][j]);
      if (!exists) return;
      let center, tangent;
      if (kind === 'v') center = new THREE.Vector3(i * cellM, 0, -(j + 0.5) * cellM);
      else center = new THREE.Vector3((i + 0.5) * cellM, 0, -j * cellM);
      tangent = new THREE.Vector3().crossVectors(UP, normal).normalize();
      const surface = center.clone().addScaledVector(normal, wallT * 0.5 + 0.035);
      cands.push({ key: edgeKey(kind, i, j), center, surface, normal, tangent, zone: zone.id });
    };
    for (let y = y0; y <= y1; y++) {
      push('v', x0, y, new THREE.Vector3(1, 0, 0));
      push('v', x1 + 1, y, new THREE.Vector3(-1, 0, 0));
    }
    for (let x = x0; x <= x1; x++) {
      push('h', x, y0, new THREE.Vector3(0, 0, -1));
      push('h', x, y1 + 1, new THREE.Vector3(0, 0, 1));
    }
    groups.push({ id: zone.id, type: zone.type, candidates: cands });
  }
  return groups;
}

/* ------------------------------------------------------------------ */
/* Ivy / vines                                                         */
/* ------------------------------------------------------------------ */
function addIvy(anchors, scene, rng) {
  const leafTexture = makeLeafTexture();
  leafTexture.anisotropy = 4;
  const leafMaterial = new THREE.MeshStandardMaterial({
    map: leafTexture, color: 0xffffff, roughness: 0.74, metalness: 0.0,
    side: THREE.DoubleSide, alphaTest: 0.42, transparent: false,
  });
  const stemMaterial = new THREE.MeshStandardMaterial({ color: 0x3b4228, roughness: 0.92, metalness: 0.0 });
  const matrices = [];
  const colors = [];
  const stemGeometries = [];
  const greenBase = [new THREE.Color('#375b2d'), new THREE.Color('#476d35'), new THREE.Color('#5c7f3d'), new THREE.Color('#6f8d48'), new THREE.Color('#4e7542')];
  const baseUp = new THREE.Vector3(0, 1, 0);
  const tmpMatrix = new THREE.Matrix4();
  const tmpScale = new THREE.Vector3();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpEuler = new THREE.Euler();
  const baseQuat = new THREE.Quaternion();
  const basis = new THREE.Matrix4();

  for (const anchor of anchors) {
    const normal = anchor.normal;
    const tangent = anchor.tangent;
    const shift = range(rng, -1.15, 1.15);
    const base = anchor.surface.clone().addScaledVector(tangent, shift);
    basis.makeBasis(tangent, baseUp, normal);
    baseQuat.setFromRotationMatrix(basis);
    const stems = 5;
    for (let s = 0; s < stems; s++) {
      const hanging = s === stems - 1 || rng() < 0.15;
      const rootU = range(rng, -1.25, 1.25);
      const drift = range(rng, -0.55, 0.55);
      const phase = range(rng, 0, Math.PI * 2);
      const points = [];
      const segs = 8;
      let startV, endV;
      if (hanging) {
        startV = range(rng, 4.4, 4.8);
        endV = range(rng, 2.1, 3.0);
      } else {
        startV = range(rng, 0.82, 1.25);
        endV = range(rng, 3.5, 4.72);
      }
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const v = hanging ? startV + (endV - startV) * t : startV + (endV - startV) * t;
        const u = rootU + drift * t + Math.sin(phase + t * 6.3) * (0.22 + 0.2 * t);
        const w = 0.09 + Math.sin(t * 4.1 + phase) * 0.035 + (hanging ? 0.035 : 0);
        points.push(base.clone().addScaledVector(tangent, u).addScaledVector(baseUp, v).addScaledVector(normal, w));
      }
      const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.5);
      const tube = new THREE.TubeGeometry(curve, 18, range(rng, 0.018, 0.032), 5, false);
      stemGeometries.push(tube);
      const leafCount = hanging ? 13 : 15;
      for (let k = 0; k < leafCount; k++) {
        const t = 0.05 + (k / leafCount) * 0.94;
        const p = curve.getPointAt(clamp01(t));
        const side = k % 2 === 0 ? 1 : -1;
        const leafPos = p.clone()
          .addScaledVector(tangent, side * range(rng, 0.055, 0.16))
          .addScaledVector(normal, range(rng, 0.015, 0.095))
          .addScaledVector(baseUp, range(rng, -0.055, 0.055));
        const size = range(rng, 0.12, 0.21);
        tmpEuler.set(range(rng, -0.35, 0.35), range(rng, -0.45, 0.45), range(rng, -1.1, 1.1));
        tmpQuat.copy(baseQuat).multiply(new THREE.Quaternion().setFromEuler(tmpEuler));
        tmpScale.set(size * range(rng, 0.9, 1.15), size * range(rng, 1.05, 1.28), 1);
        tmpMatrix.compose(leafPos, tmpQuat, tmpScale);
        matrices.push(tmpMatrix.clone());
        const c = greenBase[Math.floor(rng() * greenBase.length)].clone();
        c.offsetHSL(range(rng, -0.025, 0.025), range(rng, -0.05, 0.04), range(rng, -0.07, 0.06));
        colors.push(c);
      }
    }
  }
  let leafMesh = null;
  if (matrices.length) {
    const geo = new THREE.PlaneGeometry(1, 1, 4, 4);
    const lp = geo.attributes.position;
    for (let i = 0; i < lp.count; i++) {
      const lx = lp.getX(i);
      // Fold the leaf gently along its midrib so cards catch highlights instead of reading as flat quads.
      lp.setZ(i, -0.12 * lx * lx * 4.0);
    }
    geo.computeVertexNormals();
    leafMesh = new THREE.InstancedMesh(geo, leafMaterial, matrices.length);
    leafMesh.name = 'Ashen_IvyLeaves';
    leafMesh.frustumCulled = false;
    leafMesh.castShadow = false;
    leafMesh.receiveShadow = true;
    for (let i = 0; i < matrices.length; i++) {
      leafMesh.setMatrixAt(i, matrices[i]);
      leafMesh.setColorAt(i, colors[i]);
    }
    leafMesh.instanceMatrix.needsUpdate = true;
    if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
    scene.add(leafMesh);
  }
  let stemMesh = null;
  if (stemGeometries.length) {
    const merged = mergeGeometries(stemGeometries, false);
    if (merged) {
      stemMesh = new THREE.Mesh(merged, stemMaterial);
      stemMesh.name = 'Ashen_IvyStems';
      stemMesh.frustumCulled = false;
      stemMesh.receiveShadow = true;
      scene.add(stemMesh);
    }
    for (const geo of stemGeometries) geo.dispose();
  }
  return { leafMesh, stemMesh, leaves: matrices.length, patches: anchors.length };
}

/* ------------------------------------------------------------------ */
/* Wall torches + volumetric light                                     */
/* ------------------------------------------------------------------ */
function buildTorchFactory(renderer) {
  const flameTex = makeFlameTexture();
  const haloTex = makeHaloTexture();
  const coneTex = makeConeTexture();
  const flameBase = new THREE.SpriteMaterial({ map: flameTex, color: 0xffe3b0, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const haloBase = new THREE.SpriteMaterial({ map: haloTex, color: 0xffc078, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const coneBase = new THREE.MeshBasicMaterial({ map: coneTex, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const iron = new THREE.MeshStandardMaterial({ color: 0x27231f, roughness: 0.55, metalness: 0.72 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.4, metalness: 0.8 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x4b2d1b, roughness: 0.86, metalness: 0.02 });
  return function makeTorch() {
    const group = new THREE.Group();
    group.name = 'WallTorch';
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.38, 0.06), iron);
    plate.position.set(0, 2.42, 0.035);
    group.add(plate);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.065, 0.28), iron);
    arm.position.set(0, 2.36, 0.17);
    group.add(arm);
    const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.34, 6), iron);
    brace.position.set(0, 2.2, 0.14);
    brace.rotation.x = Math.PI * 0.28;
    group.add(brace);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.052, 0.62, 8), wood);
    handle.position.set(0, 2.68, 0.33);
    group.add(handle);
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.075, 0.13, 12), bronze);
    bowl.position.set(0, 3.0, 0.33);
    group.add(bowl);
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffbe6a, toneMapped: false }));
    ember.position.set(0, 3.06, 0.33);
    group.add(ember);

    const flameMat = flameBase.clone();
    const haloMat = haloBase.clone();
    const flame = new THREE.Sprite(flameMat);
    flame.position.set(0, 3.26, 0.33);
    flame.scale.set(0.34, 0.62, 1);
    group.add(flame);
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(0, 3.22, 0.33);
    halo.scale.set(1.55, 1.55, 1);
    group.add(halo);

    // Light volume cone: apex at the flame, opening downward + outward from the wall.
    const coneGeo = new THREE.ConeGeometry(0.92, 2.6, 18, 1, true);
    coneGeo.translate(0, -1.3, 0);
    const cone = new THREE.Mesh(coneGeo, coneBase.clone());
    cone.position.set(0, 3.16, 0.36);
    const dir = new THREE.Vector3(0, -0.72, 0.62).normalize();
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    cone.renderOrder = 1;
    group.add(cone);

    return { group, flame, halo, flameMat, haloMat, baseIntensity: TORCH_BASE_INTENSITY, phase: Math.random() * 6.283, cone };
  };
}

function addTorches(anchors, scene, renderer, rng) {
  const makeTorch = buildTorchFactory(renderer);
  const torches = [];
  for (const anchor of anchors) {
    const torch = makeTorch();
    const basis = new THREE.Matrix4().makeBasis(anchor.tangent, UP, anchor.normal);
    torch.group.position.copy(anchor.surface);
    torch.group.quaternion.setFromRotationMatrix(basis);
    torch.group.position.addScaledVector(anchor.normal, 0.005);
    torch.group.position.y = 0;
    torch.phase = rng() * 8.0;
    torch.lightPosition = new THREE.Vector3(0, 3.16, 0.42).applyQuaternion(torch.group.quaternion).add(torch.group.position);
    // The visible light cone direction in world space. Ember threads follow this direction.
    torch.lightDirection = new THREE.Vector3(0, -0.72, 0.62).normalize().applyQuaternion(torch.group.quaternion);
    torch.anchorKey = anchor.key || null;
    torch.zone = anchor.zone || null;
    scene.add(torch.group);
    torches.push(torch);
  }
  return torches;
}

/* Torch light-direction ember threads (one camera-facing InstancedMesh draw call).         */
function makeEmberTexture() {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,248,224,1)');
  g.addColorStop(0.2, 'rgba(255,208,122,0.95)');
  g.addColorStop(0.5, 'rgba(255,144,60,0.52)');
  g.addColorStop(1, 'rgba(255,96,24,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function addTorchEmbers(torches, scene, rng) {
  const PER_TORCH = 12;
  const count = torches.length * PER_TORCH;
  const entries = [];
  const q = new THREE.Quaternion();
  const local = new THREE.Vector3();
  for (const torch of torches) {
    q.copy(torch.group.quaternion);
    const base = torch.lightPosition;
    const dirBase = torch.lightDirection || new THREE.Vector3(0, -0.72, 0.62);
    for (let k = 0; k < PER_TORCH; k++) {
      local.set((rng() - 0.5) * 0.08, (rng() - 0.5) * 0.10, (rng() - 0.5) * 0.08).applyQuaternion(q);
      const lateral = new THREE.Vector3((rng() - 0.5) * 0.34, (rng() - 0.5) * 0.12, (rng() - 0.5) * 0.24).applyQuaternion(q);
      entries.push({
        origin: new THREE.Vector3(base.x + local.x, base.y + local.y, base.z + local.z),
        dir: new THREE.Vector3(dirBase.x + lateral.x, dirBase.y + lateral.y, dirBase.z + lateral.z),
        sx: rng(), sy: rng(), sz: rng(), sw: rng(),
        life: 1.8 + rng() * 1.35,
        pulsePhase: rng() * 18.0,
        swirlPhase: rng() * Math.PI * 2,
      });
    }
  }
  const geo = new THREE.PlaneGeometry(1, 1);
  const tex = makeEmberTexture();
  const mat = new THREE.MeshBasicMaterial({
    map: tex, color: 0xffb46a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending,
    depthWrite: false, depthTest: true, side: THREE.DoubleSide, toneMapped: false, fog: false,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'Ashen_TorchEmbers';
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  // Initial transforms so the first frame is not empty.
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) { dummy.scale.setScalar(0.001); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix); }
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);
  return { mesh, entries, count };
}
function updateTorchEmbers(embers, time, camera) {
  if (!embers || !embers.mesh || !embers.entries || !camera) return;
  const mesh = embers.mesh;
  const count = embers.entries.length;
  const bill = camera.quaternion;
  const dummy = new THREE.Object3D();
  const p = new THREE.Vector3();
  const camPos = camera.position;
  for (let i = 0; i < count; i++) {
    const e = embers.entries[i];
    const t = ((time / e.life + e.sy) % 1 + 1) % 1;
    const travel = t * (0.72 + e.sz * 0.86);
    p.copy(e.origin).addScaledVector(e.dir, travel);
    p.x += Math.sin(t * 5.2 + e.sx * 31.0) * 0.030 * t + Math.sin(t * 1.8 + e.swirlPhase) * 0.012;
    p.y += 0.05 * t * t + Math.cos(t * 4.4 + e.sw * 23.0) * 0.022 * t;
    p.z += Math.cos(t * 4.7 + e.sx * 17.0) * 0.030 * t;
    const fade = smooth01(t / 0.12) * (1.0 - smooth01((t - 0.60) / 0.40));
    const pulse = 0.62 + 0.38 * Math.sin(t * 12.5663706 + e.pulsePhase);
    const dist = Math.hypot(p.x - camPos.x, p.y - camPos.y, p.z - camPos.z);
    const range = 1.0 - smooth01((dist - 42.0) / 54.0);
    const size = Math.max(0.004, 0.085 * (0.42 + e.sz * 0.64) * pulse * fade * (0.75 + 0.25 * e.sw));
    dummy.position.copy(p);
    dummy.quaternion.copy(bill);
    dummy.scale.set(size, size, 1);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    dummy.scale.multiplyScalar(range);
  }
  mesh.instanceMatrix.needsUpdate = true;
}
function smooth01(x) { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }

/* ------------------------------------------------------------------ */
/* Public API                                                         */
/* ------------------------------------------------------------------ */
export function setupEnvironment({ scene, layout, mazeScene, renderer, cellM, torchPlacements }) {
  const rng = mulberry32(20261221);
  const env = { wallTextures: null, ivy: null, torches: [], time: 0 };
  env.wallTextures = applyIrregularWallTextures(mazeScene, renderer);
  const groups = collectAnchors(layout, cellM);
  const ivyAnchors = [];
  const torchAnchors = [];
  for (const group of groups) {
    const list = group.candidates.slice();
    // deterministic shuffle (ivy keeps its original seeded placement)
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    const ivyCount = Math.min(2, list.length);
    for (let i = 0; i < ivyCount; i++) ivyAnchors.push(list[i]);
  }
  env.ivy = addIvy(ivyAnchors, scene, rng);

  // Fixed, table-driven wall torches. Each entry was generated on a real wall face whose
  // normal points into reachable space (see tools/dania-maze/scripts/generate_torch_placements_v2.mjs).
  const wallT = 0.5 * (cellM / 3);
  for (const placement of (torchPlacements || [])) {
    if (!placement || !Array.isArray(placement.edge)) continue;
    const [kind, ix, iy] = placement.edge;
    const n = Array.isArray(placement.normal) ? placement.normal : [0, -1];
    const normal = new THREE.Vector3(Number(n[0]) || 0, 0, Number(n[1]) || 0);
    if (normal.lengthSq() < 0.5) continue;
    normal.normalize();
    const center = kind === 'v'
      ? new THREE.Vector3(ix * cellM, 0, -(iy + 0.5) * cellM)
      : new THREE.Vector3((ix + 0.5) * cellM, 0, -iy * cellM);
    const tangent = new THREE.Vector3().crossVectors(UP, normal).normalize();
    const surface = center.clone().addScaledVector(normal, wallT * 0.5 + 0.035);
    torchAnchors.push({ key: placement.id, center, surface, normal, tangent, zone: placement.zone || null });
  }
  env.torches = addTorches(torchAnchors, scene, renderer, rng);

  // A small pool of point lights follows the nearest fixed torches. Only these lights exist
  // in the scene, so the number of wall torches can be large without multiplying shader cost.
  env.torchLights = [];
  const poolCount = Math.min(TORCH_LIGHT_POOL, env.torches.length);
  for (let i = 0; i < poolCount; i++) {
    const light = new THREE.PointLight(0xffb35c, 0, TORCH_LIGHT_DISTANCE, TORCH_LIGHT_DECAY);
    light.position.set(0, 3.16, 0);
    scene.add(light);
    env.torchLights.push(light);
  }
  env.torchBaseIntensity = TORCH_BASE_INTENSITY;
  env.torchLightDistance = TORCH_LIGHT_DISTANCE;
  env.torchLightDecay = TORCH_LIGHT_DECAY;
  env.torchPlacementCount = torchAnchors.length;
  env.torches._order = env.torches.map((_, index) => index);
  const embers = addTorchEmbers(env.torches, scene, rng);
  env.torchEmbers = embers;
  env.torchEmberCount = embers.count;
  console.info('[ashen] environment', 'ivy patches', ivyAnchors.length, 'leaves', env.ivy.leaves, 'torches', env.torches.length, 'torch lights', env.torchLights.length, 'torch embers', env.torchEmberCount, 'wall textures', env.wallTextures.replaced.length);
  return env;
}

export function updateEnvironment(env, dt, time, focusPosition, camera) {
  if (!env) return;
  env.time = time;
  updateTorchEmbers(env.torchEmbers, time, camera);
  for (const torch of env.torches) {
    const flicker = 0.92 + Math.sin(time * 7.4 + torch.phase) * 0.05 + Math.sin(time * 12.8 + torch.phase * 1.9) * 0.035;
    torch.currentFlicker = flicker;
    const s = 0.92 + Math.sin(time * 9.1 + torch.phase) * 0.06 + Math.sin(time * 15.7 + torch.phase * 2.3) * 0.035;
    torch.flame.scale.set(0.34 * s, 0.62 * (0.94 + (s - 0.92) * 0.9), 1);
    torch.flameMat.opacity = 0.83 + Math.sin(time * 13.3 + torch.phase) * 0.8 * 0.06;
    torch.haloMat.opacity = 0.42 + Math.sin(time * 5.8 + torch.phase) * 0.08;
  }
  if (env.torchLights && env.torchLights.length && env.torches.length) {
    const fx = focusPosition ? focusPosition.x : 0;
    const fz = focusPosition ? focusPosition.z : 0;
    const order = env.torches._order || (env.torches._order = env.torches.map((_, index) => index));
    order.sort((a, b) => {
      const x = env.torches[a].lightPosition, y = env.torches[b].lightPosition;
      return ((x.x - fx) * (x.x - fx) + (x.z - fz) * (x.z - fz)) - ((y.x - fx) * (y.x - fx) + (y.z - fz) * (y.z - fz));
    });
    for (let i = 0; i < env.torchLights.length; i++) {
      const light = env.torchLights[i];
      const torch = order[i] != null ? env.torches[order[i]] : null;
      if (!torch) { light.intensity = 0; continue; }
      light.position.copy(torch.lightPosition);
      light.intensity = env.torchBaseIntensity * (torch.currentFlicker || 0.95);
    }
  }
}
