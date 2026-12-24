// Chest key-art helper: the in-game procedural chest model copied for offline/loading-screen renders.
// Source: game/play/play.js (makeChestTextures / makeChestMaterials / createChestModel).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* ---------- treasure chests ---------- */
let chestMaterials = null;
let chestGoldTexture = null;
let chestRayTexture = null;
let chestWoodTexture = null;
let chestSparkTexture = null;

function makeChestTextures() {
  if (chestGoldTexture) return;
  const gold = document.createElement('canvas');
  gold.width = 256; gold.height = 256;
  const gctx = gold.getContext('2d');
  const rg = gctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  rg.addColorStop(0, 'rgba(255,246,208,1)');
  rg.addColorStop(0.18, 'rgba(255,207,108,.95)');
  rg.addColorStop(0.48, 'rgba(255,158,54,.42)');
  rg.addColorStop(1, 'rgba(255,120,20,0)');
  gctx.fillStyle = rg; gctx.fillRect(0, 0, 256, 256);
  // radial rays around the base
  gctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    gctx.save(); gctx.translate(128, 128); gctx.rotate(a);
    const len = i % 2 ? 88 : 120;
    const line = gctx.createLinearGradient(14, 0, len, 0);
    line.addColorStop(0, 'rgba(255,236,170,.8)'); line.addColorStop(1, 'rgba(255,171,64,0)');
    gctx.strokeStyle = line; gctx.lineWidth = i % 3 === 0 ? 6 : 3;
    gctx.beginPath(); gctx.moveTo(18, 0); gctx.lineTo(len, 0); gctx.stroke();
    gctx.restore();
  }
  chestGoldTexture = new THREE.CanvasTexture(gold);
  chestGoldTexture.colorSpace = THREE.SRGBColorSpace;

  const ray = document.createElement('canvas');
  ray.width = 64; ray.height = 256;
  const rctx = ray.getContext('2d');
  const vertical = rctx.createLinearGradient(0, 256, 0, 0);
  vertical.addColorStop(0, 'rgba(255,229,154,.92)');
  vertical.addColorStop(0.32, 'rgba(255,186,82,.5)');
  vertical.addColorStop(1, 'rgba(255,147,45,0)');
  rctx.fillStyle = vertical; rctx.fillRect(0, 0, 64, 256);
  rctx.globalCompositeOperation = 'destination-in';
  const side = rctx.createLinearGradient(0, 0, 64, 0);
  side.addColorStop(0, 'rgba(0,0,0,0)'); side.addColorStop(0.5, 'rgba(0,0,0,1)'); side.addColorStop(1, 'rgba(0,0,0,0)');
  rctx.fillStyle = side; rctx.fillRect(0, 0, 64, 256);
  chestRayTexture = new THREE.CanvasTexture(ray);
  chestRayTexture.colorSpace = THREE.SRGBColorSpace;

  // Wooden plank texture for the new dungeon chest.
  const wood = document.createElement('canvas'); wood.width = 512; wood.height = 512;
  const wctx = wood.getContext('2d');
  let seed = 20261222;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const base = wctx.createLinearGradient(0, 0, 0, 512);
  base.addColorStop(0, '#5b331a'); base.addColorStop(0.48, '#452412'); base.addColorStop(1, '#2d170d');
  wctx.fillStyle = base; wctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < 4; row++) {
    const y0 = row * 128;
    wctx.fillStyle = row % 2 ? 'rgba(255,197,130,.045)' : 'rgba(0,0,0,.055)';
    wctx.fillRect(0, y0, 512, 128);
    for (let i = 0; i < 26; i++) {
      const y = y0 + 8 + rand() * 112;
      wctx.beginPath();
      wctx.moveTo(0, y);
      for (let x = 0; x <= 512; x += 32) wctx.lineTo(x, y + Math.sin(x * 0.017 + i + row) * (3 + rand() * 7));
      wctx.strokeStyle = rand() > 0.5 ? 'rgba(20,9,4,.24)' : 'rgba(255,186,118,.10)';
      wctx.lineWidth = 1 + rand() * 2.2;
      wctx.stroke();
    }
    wctx.fillStyle = 'rgba(8,4,2,.75)'; wctx.fillRect(0, y0 + 123, 512, 5);
    wctx.fillStyle = 'rgba(255,195,130,.10)'; wctx.fillRect(0, y0 + 128, 512, 2);
  }
  for (let i = 0; i < 5; i++) {
    const kx = 100 + rand() * 320, ky = 40 + rand() * 420, kr = 13 + rand() * 21;
    const kg = wctx.createRadialGradient(kx, ky, 1, kx, ky, kr * 1.6);
    kg.addColorStop(0, 'rgba(18,8,4,.82)'); kg.addColorStop(0.55, 'rgba(55,25,10,.55)'); kg.addColorStop(1, 'rgba(60,28,12,0)');
    wctx.fillStyle = kg; wctx.beginPath(); wctx.ellipse(kx, ky, kr * 1.5, kr, 0, 0, Math.PI * 2); wctx.fill();
  }
  for (let i = 0; i < 15; i++) {
    wctx.strokeStyle = 'rgba(255,199,144,.12)'; wctx.lineWidth = 1;
    const x = rand() * 512, y = rand() * 512;
    wctx.beginPath(); wctx.moveTo(x, y); wctx.lineTo(x + rand() * 90, y + rand() * 30); wctx.stroke();
  }
  chestWoodTexture = new THREE.CanvasTexture(wood);
  chestWoodTexture.colorSpace = THREE.SRGBColorSpace;
  chestWoodTexture.wrapS = THREE.RepeatWrapping;
  chestWoodTexture.wrapT = THREE.RepeatWrapping;
  chestWoodTexture.repeat.set(1.4, 1.0);

  // Small star/dust sprite for the gold sparkles spilling from the base.
  const spark = document.createElement('canvas'); spark.width = 64; spark.height = 64;
  const sctx = spark.getContext('2d');
  const sg = sctx.createRadialGradient(32, 32, 0, 32, 32, 31);
  sg.addColorStop(0, 'rgba(255,252,224,1)'); sg.addColorStop(0.2, 'rgba(255,220,126,.98)');
  sg.addColorStop(0.52, 'rgba(255,171,67,.45)'); sg.addColorStop(1, 'rgba(255,135,30,0)');
  sctx.fillStyle = sg; sctx.fillRect(0, 0, 64, 64);
  sctx.strokeStyle = 'rgba(255,233,167,.8)'; sctx.lineWidth = 2;
  sctx.beginPath(); sctx.moveTo(32, 4); sctx.lineTo(32, 60); sctx.moveTo(4, 32); sctx.lineTo(60, 32); sctx.stroke();
  chestSparkTexture = new THREE.CanvasTexture(spark);
  chestSparkTexture.colorSpace = THREE.SRGBColorSpace;
}

function makeChestMaterials() {
  if (chestMaterials) return chestMaterials;
  chestMaterials = {
    wood: new THREE.MeshStandardMaterial({ map: chestWoodTexture, color: 0xffffff, roughness: 0.62, metalness: 0.03 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x22130b, roughness: 0.8, metalness: 0.02 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd9a84a, roughness: 0.28, metalness: 0.86, emissive: 0x3a1e06, emissiveIntensity: 0.34 }),
    goldDark: new THREE.MeshStandardMaterial({ color: 0x87602d, roughness: 0.4, metalness: 0.8 }),
    iron: new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 0.46, metalness: 0.76 }),
    gem: new THREE.MeshStandardMaterial({ color: 0x4adfff, roughness: 0.12, metalness: 0.18, emissive: 0x22a5d4, emissiveIntensity: 1.55 }),
    innerGlow: new THREE.MeshBasicMaterial({ color: 0xffc35a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  };
  return chestMaterials;
}

function createChestModel() {
  makeChestTextures();
  const m = makeChestMaterials();
  const group = new THREE.Group();
  const lidPivot = new THREE.Group();
  lidPivot.name = 'ChestLidPivot';
  lidPivot.position.set(0, 0.66, -0.44);
  group.add(lidPivot);
  const baseParts = [];
  const lidParts = [];
  const add = (bucket, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.clearGroups();
    if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
    if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
    g.translate(x, y, z);
    bucket.push({ geometry: g, material });
  };
  const addBox = (bucket, material, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) => add(bucket, new THREE.BoxGeometry(w, h, d), material, x, y, z, rx, ry, rz);
  const addSphere = (bucket, material, r, x, y, z, sx = 1, sy = 1, sz = 1) => add(bucket, new THREE.SphereGeometry(r, 10, 7), material, x, y, z, 0, 0, 0, sx, sy, sz);

  /* ---------- ornate base ---------- */
  // clawed feet
  for (const fx of [-0.52, 0.52]) for (const fz of [-0.31, 0.31]) {
    addSphere(baseParts, m.goldDark, 0.105, fx, 0.085, fz, 1.0, 0.68, 1.08);
    addBox(baseParts, m.iron, 0.2, 0.045, 0.07, fx, 0.025, fz * 1.28);
  }
  // plinth, body, rims
  addBox(baseParts, m.woodDark, 1.33, 0.09, 0.87, 0, 0.14, 0);
  addBox(baseParts, m.goldDark, 1.35, 0.035, 0.89, 0, 0.19, 0);
  addBox(baseParts, m.wood, 1.28, 0.40, 0.82, 0, 0.38, 0);
  addBox(baseParts, m.gold, 1.38, 0.07, 0.90, 0, 0.615, 0);
  addBox(baseParts, m.goldDark, 1.36, 0.028, 0.88, 0, 0.572, 0);
  // dark plank seams on the front and back faces
  for (const z of [-0.415, 0.415]) {
    for (const y of [0.285, 0.385, 0.485]) addBox(baseParts, m.woodDark, 1.03, 0.014, 0.012, 0, y, z);
  }
  // broad vertical gold straps (front/back/top/bottom wrap)
  for (const x of [-0.45, 0, 0.45]) {
    addBox(baseParts, m.gold, 0.072, 0.42, 0.855, x, 0.38, 0);
  }
  // corner guards / brackets
  for (const x of [-0.615, 0.615]) {
    for (const z of [-0.382, 0.382]) {
      addBox(baseParts, m.goldDark, 0.055, 0.40, 0.055, x, 0.38, z);
      addBox(baseParts, m.gold, 0.095, 0.04, 0.075, x, 0.19, z);
      addBox(baseParts, m.goldDark, 0.085, 0.04, 0.075, x, 0.57, z);
    }
    // side ring handles
    addBox(baseParts, m.goldDark, 0.055, 0.15, 0.12, x < 0 ? -0.645 : 0.645, 0.38, 0);
    add(baseParts, new THREE.TorusGeometry(0.115, 0.022, 7, 20), m.gold, x < 0 ? -0.70 : 0.70, 0.34, 0, 0, Math.PI / 2, 0);
  }
  // rivets along the front straps and upper rim
  for (const x of [-0.45, 0.45]) {
    for (const y of [0.27, 0.38, 0.49]) addSphere(baseParts, m.goldDark, 0.023, x, y, 0.447);
  }
  for (const x of [-0.58, -0.3, 0.3, 0.58]) addSphere(baseParts, m.goldDark, 0.021, x, 0.622, 0.468);

  // lock escutcheon
  const shield = new THREE.Shape();
  shield.moveTo(-0.15, 0.16); shield.lineTo(0.15, 0.16); shield.lineTo(0.175, 0.075);
  shield.lineTo(0.145, 0.01); shield.quadraticCurveTo(0.15, -0.09, 0.085, -0.15);
  shield.quadraticCurveTo(0.035, -0.20, 0, -0.23); shield.quadraticCurveTo(-0.035, -0.20, -0.085, -0.15);
  shield.quadraticCurveTo(-0.15, -0.09, -0.145, 0.01); shield.lineTo(-0.175, 0.075); shield.closePath();
  add(baseParts, new THREE.ExtrudeGeometry(shield, { depth: 0.045, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 2, curveSegments: 12 }), m.gold, 0, 0.455, 0.418);
  const shieldInner = shield.clone();
  add(baseParts, new THREE.ExtrudeGeometry(shieldInner, { depth: 0.016, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2, curveSegments: 12 }), m.goldDark, 0, 0.445, 0.466, 0, 0, 0, 0.76, 0.76, 1);
  // gem in a gold bezel
  add(baseParts, new THREE.TorusGeometry(0.068, 0.016, 8, 22), m.gold, 0, 0.52, 0.488);
  add(baseParts, new THREE.OctahedronGeometry(0.062, 0), m.gem, 0, 0.52, 0.505, 0, 0, 0, 1, 1.25, 0.55);
  // keyhole
  add(baseParts, new THREE.CylinderGeometry(0.032, 0.032, 0.026, 14), m.iron, 0, 0.41, 0.49, Math.PI / 2, 0, 0);
  addBox(baseParts, m.iron, 0.032, 0.075, 0.024, 0, 0.365, 0.49);
  for (const [rx, ry] of [[-0.115, 0.60], [0.115, 0.60], [-0.105, 0.315], [0.105, 0.315]]) addSphere(baseParts, m.goldDark, 0.022, rx, ry, 0.465);
  // ornamental little curls beside the lock
  add(baseParts, new THREE.TorusGeometry(0.06, 0.012, 6, 16, Math.PI), m.goldDark, -0.215, 0.43, 0.462, 0, 0, 0.5);
  add(baseParts, new THREE.TorusGeometry(0.06, 0.012, 6, 16, Math.PI), m.goldDark, 0.215, 0.43, 0.462, 0, 0, -0.5);

  /* ---------- domed lid ---------- */
  const lidSection = (expand = 0) => {
    const d = 0.86, h = 0.32, e = expand;
    const s = new THREE.Shape();
    s.moveTo(-e, -e); s.lineTo(d + e, -e); s.lineTo(d + e, 0.06 + e);
    s.bezierCurveTo(d * 0.95, 0.22 + e, d * 0.74, h + e, d * 0.5, h + e);
    s.bezierCurveTo(d * 0.26, h + e, d * 0.05, 0.22 + e, -e, 0.06 + e);
    s.closePath();
    return s;
  };
  const lidGeometry = (width, expand = 0) => {
    const g = new THREE.ExtrudeGeometry(lidSection(expand), { depth: width, bevelEnabled: true, bevelSize: 0.018, bevelThickness: 0.02, bevelSegments: 2, steps: 1, curveSegments: 20 });
    g.rotateY(-Math.PI / 2);
    g.translate(width / 2, 0, 0);
    return g;
  };
  add(lidParts, lidGeometry(1.32, 0), m.wood, 0, 0, 0);
  for (const x of [-0.62, -0.45, 0, 0.45, 0.62]) {
    add(lidParts, lidGeometry(0.075, 0.018), m.gold, x, 0, 0);
  }
  // lid lip and clasp
  addBox(lidParts, m.goldDark, 1.31, 0.036, 0.045, 0, 0.06, 0.855);
  addBox(lidParts, m.gold, 0.19, 0.13, 0.04, 0, 0.085, 0.872);
  add(lidParts, new THREE.OctahedronGeometry(0.05, 0), m.gem, 0, 0.105, 0.895, 0, 0, 0, 1, 1.18, 0.55);
  // rivet heads on the front of each lid band
  for (const x of [-0.62, -0.45, 0, 0.45, 0.62]) {
    for (const y of [0.085, 0.155]) addSphere(lidParts, m.goldDark, 0.018, x, y, 0.889);
  }
  // back hinge bosses
  for (const x of [-0.52, 0.52]) {
    add(baseParts, new THREE.CylinderGeometry(0.065, 0.065, 0.09, 14), m.goldDark, x, 0.635, -0.435, 0, 0, Math.PI / 2);
    add(lidParts, new THREE.CylinderGeometry(0.072, 0.072, 0.055, 14), m.gold, x, -0.02, 0.0, 0, 0, Math.PI / 2);
  }
  // centre ridge crest on top of the lid
  add(lidParts, new THREE.OctahedronGeometry(0.075, 0), m.goldDark, 0, 0.385, 0.41, 0, 0, 0, 1.0, 0.45, 1.7);

  const mergeBucket = (bucket, parent, suffix) => {
    const byMaterial = new Map();
    for (const part of bucket) {
      if (!byMaterial.has(part.material)) byMaterial.set(part.material, []);
      byMaterial.get(part.material).push(part.geometry);
    }
    const meshes = [];
    for (const [material, geometries] of byMaterial) {
      const merged = mergeGeometries(geometries, false);
      if (!merged) {
        for (const geometry of geometries) {
          const mesh = new THREE.Mesh(geometry, material);
          mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh); meshes.push(mesh);
        }
        continue;
      }
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = 'Chest' + suffix + '_' + (material.name || 'part');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      parent.add(mesh);
      meshes.push(mesh);
    }
    return meshes;
  };
  const baseMeshes = mergeBucket(baseParts, group, 'Base');
  const lidMeshes = mergeBucket(lidParts, lidPivot, 'Lid');
  const hitMeshes = [...baseMeshes, ...lidMeshes];

  // glowing interior slab, visible only once the lid is open
  const innerGlow = new THREE.Mesh(new THREE.BoxGeometry(0.99, 0.028, 0.58), m.innerGlow);
  innerGlow.position.set(0, 0.654, 0);
  innerGlow.visible = false;
  innerGlow.castShadow = false;
  innerGlow.receiveShadow = false;
  group.add(innerGlow);

  // gold spill: radial ground rays + vertical god rays + floating dust
  const glow = new THREE.Group();
  glow.position.y = 0.02;
  glow.visible = false;
  group.add(glow);
  const groundMat = new THREE.MeshBasicMaterial({ map: chestGoldTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.renderOrder = 3;
  glow.add(ground);
  const beamMat = new THREE.MeshBasicMaterial({ map: chestRayTexture, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beams = new THREE.Group();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 3.0), beamMat);
    beam.position.set(Math.sin(a) * 0.22, 1.42, Math.cos(a) * 0.22);
    beam.rotation.y = a;
    beam.renderOrder = 4;
    beams.add(beam);
  }
  glow.add(beams);
  const sparkGeo = new THREE.BufferGeometry();
  const sparkPos = new Float32Array(34 * 3);
  let sparkSeed = 777;
  const sr = () => { sparkSeed = (sparkSeed * 1103515245 + 12345) >>> 0; return sparkSeed / 4294967296; };
  for (let i = 0; i < 34; i++) {
    const a = sr() * Math.PI * 2, r = 0.16 + sr() * 1.1;
    sparkPos[i * 3] = Math.sin(a) * r;
    sparkPos[i * 3 + 1] = 0.12 + sr() * 1.55;
    sparkPos[i * 3 + 2] = Math.cos(a) * r;
  }
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(sparkPos, 3));
  const sparkMat = new THREE.PointsMaterial({ map: chestSparkTexture, color: 0xffd383, size: 0.13, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, sizeAttenuation: true });
  const sparkles = new THREE.Points(sparkGeo, sparkMat);
  sparkles.frustumCulled = false;
  glow.add(sparkles);
  const light = new THREE.PointLight(0xffbf5a, 0, 12, 2);
  light.position.y = 0.85;
  group.add(light);

  return { group, lidPivot, hitMeshes, innerGlow, glow, ground, groundMat, beamMat, beams, sparkles, sparkMat, light };
}

export { createChestModel };
