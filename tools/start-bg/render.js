import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { setupEnvironment, updateEnvironment } from '../../game/play/environment.js';
import { setupNightSky, updateNightSky, computeMoonDirection } from '../../game/play/nightSky.js';
import { setupCoreTower } from '../../game/play/coreTower.js';
import { createChestModel } from './chest.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const statusEl = document.getElementById('status');
const fail = (message) => { window.__bgError = String(message); statusEl.textContent = 'ERROR: ' + message; console.error('[bg] ' + message); };

try {
  const loader = new GLTFLoader();
  const asset = (rel) => new URL('../../' + rel, import.meta.url).href;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  document.getElementById('stage').appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03050a);
  scene.fog = new THREE.FogExp2(0x04070d, 0.014);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.1;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(44, window.innerWidth / Math.max(1, window.innerHeight), 0.08, 420);
  camera.position.set(98.5, 2.0, -60);
  camera.lookAt(95, 5.5, -92);

  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(1);
  composer.setSize(window.innerWidth, window.innerHeight);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.22, 0.55, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const hemi = new THREE.HemisphereLight(0x8aa3d8, 0x1c1714, 0.34);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xb4c8ff, 0.98);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -38; sc.right = 38; sc.top = 38; sc.bottom = -38; sc.near = 1; sc.far = 180;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0x6f8bbf, 0.12);
  fill.position.set(20, 35, 40);
  scene.add(fill);
  // Extra cinematic lights are off until configured (used to stage the menu key art).
  const extraLights = {
    gateWarm: new THREE.PointLight(0xff9a55, 0, 28, 1.8),
    rightWarm: new THREE.PointLight(0xffb06a, 0, 18, 1.8),
    leftCool: new THREE.PointLight(0x7ea8ff, 0, 20, 1.8),
  };
  for (const light of Object.values(extraLights)) scene.add(light);

  const [mapGltf, layout, torchJson, daniaGltf, blondeGltf, ramGltf, robotGltf, ximangGltf, xiyiGltf, sky] = await Promise.all([
    loader.loadAsync(asset('tools/dania-maze/DaniaMaze_v2.glb')),
    fetch(asset('tools/dania-maze/data/maze_layout_v2.json')).then((r) => { if (!r.ok) throw new Error('layout ' + r.status); return r.json(); }),
    fetch(asset('game/data/torch_placements.json')).then((r) => { if (!r.ok) throw new Error('torches ' + r.status); return r.json(); }),
    loader.loadAsync(asset('tools/dania-tripo/export/DaniaTripo_Game_v4_1_HQ.glb')),
    loader.loadAsync(asset('game/assets/models/characters/blonde.glb')),
    loader.loadAsync(asset('game/assets/models/characters/ram.glb')),
    loader.loadAsync(asset('game/assets/models/RobotExpressive.glb')),
    loader.loadAsync(asset('game/assets/models/monsters/ximang.glb')),
    loader.loadAsync(asset('game/assets/models/monsters/xiyi.glb')),
    setupNightSky({ scene, renderer }),
  ]);

  const mazeRoot = mapGltf.scene;
  mazeRoot.scale.set(2, 1.4, 2);
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  mazeRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.castShadow = true; obj.receiveShadow = true;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of mats) {
      if (!mat) continue;
      mat.side = THREE.DoubleSide;
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
        if (mat[key]) mat[key].anisotropy = maxAniso;
      }
    }
  });
  scene.add(mazeRoot);

  const env = setupEnvironment({
    scene, layout, mazeScene: mazeRoot, renderer, cellM: 6,
    torchPlacements: torchJson.torches || [],
  });
  setupCoreTower({ scene, mazeScene: mazeRoot, solids: [], pickables: [], center: { x: 96, z: -96 } });

  // Staged wall torches reuse the in-game torch fixtures (extra lights are configured separately).
  const extraTorchGroups = [];
  const UP = new THREE.Vector3(0, 1, 0);
  const addStagedTorch = (x, z, nx, nz) => {
    const source = env.torches[0] && env.torches[0].group;
    if (!source) return null;
    const normal = new THREE.Vector3(nx, 0, nz).normalize();
    const tangent = new THREE.Vector3().crossVectors(UP, normal).normalize();
    const group = source.clone(true);
    group.position.set(x, 0, z).addScaledVector(normal, 0.005);
    group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(tangent, UP, normal));
    group.position.y = 0;
    scene.add(group);
    extraTorchGroups.push(group);
    return group;
  };

  const actorDefs = {
    dania: { gltf: daniaGltf, height: null, clip: /AN_Dania_Run/i, id: 'dania' },
    blonde: { gltf: blondeGltf, height: null, clip: /AN_Base_Idle/i, id: 'blonde' },
    ram: { gltf: ramGltf, height: null, clip: /AN_Base_Run/i, id: 'ram' },
    robot: { gltf: robotGltf, height: 1.68, clip: /^Running$/i, id: 'robot' },
    ximang: { gltf: ximangGltf, height: 2.05, clip: /^Run$/i, id: 'ximang' },
    xiyi: { gltf: xiyiGltf, height: 1.85, clip: /^Loom$/i, id: 'xiyi' },
  };
  const actors = {};
  function makeActor(key, def) {
    const root = new THREE.Group();
    root.name = 'BG_' + key;
    const lean = new THREE.Group();
    root.add(lean);
    const visual = def.gltf.scene;
    lean.add(visual);
    visual.traverse((obj) => {
      if (!obj.isMesh) return;
      obj.castShadow = true; obj.receiveShadow = true;
      if (obj.isSkinnedMesh) obj.frustumCulled = false;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        mat.side = THREE.DoubleSide;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) {
          if (mat[k]) mat[k].anisotropy = maxAniso;
        }
      }
    });
    root.updateMatrixWorld(true);
    let box = new THREE.Box3().setFromObject(visual);
    if (def.height) {
      const rawH = box.getSize(new THREE.Vector3()).y;
      if (rawH > 1e-4) visual.scale.multiplyScalar(def.height / rawH);
    }
    root.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(visual);
    if (!box.isEmpty() && Math.abs(box.min.y) > 0.04) visual.position.y -= box.min.y;
    root.updateMatrixWorld(true);
    const mixer = new THREE.AnimationMixer(visual);
    const actions = {};
    for (const clip of def.gltf.animations || []) actions[clip.name] = mixer.clipAction(clip);
    const clipName = (def.gltf.animations || []).map((c) => c.name).find((name) => def.clip.test(name)) || Object.keys(actions)[0];
    const faceBones = {};
    for (const name of ['jaw', 'eye_L', 'eye_R', 'lid_upper_L', 'lid_upper_R', 'lid_lower_L', 'lid_lower_R', 'brow_L', 'brow_R']) {
      const bone = visual.getObjectByName(name);
      if (bone) faceBones[name] = bone;
    }
    const actor = { key, root, lean, visual, mixer, actions, clips: def.gltf.animations || [], clipName, baseHeight: (box.max.y - box.min.y), box, faceBones };
    root.visible = false;
    scene.add(root);
    actors[key] = actor;
    console.log('[bg] actor', key, 'height', actor.baseHeight.toFixed(2), 'clip', clipName, 'clips', Object.keys(actions).join(', '));
    return actor;
  }
  for (const [key, def] of Object.entries(actorDefs)) makeActor(key, def);

  const chestModel = createChestModel();
  chestModel.group.visible = false;
  scene.add(chestModel.group);

  const focus = new THREE.Vector3(96, 0, -80);
  const moonDir = new THREE.Vector3();
  let lastRenderFrame = performance.now();
  let renderCount = 0;

  function poseActor(actor, cfg) {
    if (!cfg) return;
    actor.root.visible = cfg.visible !== false;
    const x = Number.isFinite(cfg.x) ? cfg.x : actor.root.position.x;
    const y = Number.isFinite(cfg.y) ? cfg.y : 0;
    const z = Number.isFinite(cfg.z) ? cfg.z : actor.root.position.z;
    actor.root.position.set(x, y, z);
    if (Number.isFinite(cfg.yaw)) actor.root.rotation.y = cfg.yaw;
    else if (Array.isArray(cfg.face) && cfg.face.length === 2) {
      const fx = Number(cfg.face[0]), fz = Number(cfg.face[1]);
      if (Number.isFinite(fx) && Number.isFinite(fz)) actor.root.rotation.y = Math.atan2(fx - x, fz - z);
    }
    if (Number.isFinite(cfg.lean)) actor.lean.rotation.x = cfg.lean;
    if (Number.isFinite(cfg.scale)) actor.root.scale.setScalar(cfg.scale);
    if (cfg.clip && actor.actions[cfg.clip]) {
      if (actor.currentAction && actor.currentAction !== actor.actions[cfg.clip]) actor.currentAction.stop();
      actor.currentAction = actor.actions[cfg.clip];
    } else actor.currentAction = actor.actions[actor.clipName];
    if (actor.currentAction) {
      for (const a of Object.values(actor.actions)) if (a !== actor.currentAction) a.stop();
      actor.currentAction.reset();
      actor.currentAction.play();
      actor.mixer.setTime(Number.isFinite(cfg.time) ? cfg.time : 0.2);
    }
    for (const [name, op] of Object.entries(cfg.expression || {})) {
      const bone = actor.faceBones && actor.faceBones[name];
      if (!bone || !op) continue;
      if (Array.isArray(op.pos)) bone.position.add(new THREE.Vector3(op.pos[0] || 0, op.pos[1] || 0, op.pos[2] || 0));
      if (Array.isArray(op.rot)) bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(op.rot[0] || 0, op.rot[1] || 0, op.rot[2] || 0)));
      if (Array.isArray(op.scale)) bone.scale.multiply(new THREE.Vector3(op.scale[0], op.scale[1], op.scale[2]));
      if (Array.isArray(op.rotAdd)) {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(op.rotAdd[0] || 0, op.rotAdd[1] || 0, op.rotAdd[2] || 0));
        bone.quaternion.premultiply(q);
      }
    }
  }

  function poseChest(cfg) {
    if (!cfg) { chestModel.group.visible = false; chestModel.light.intensity = 0; return; }
    chestModel.group.visible = cfg.visible !== false;
    chestModel.group.position.set(Number.isFinite(cfg.x) ? cfg.x : 0, Number.isFinite(cfg.y) ? cfg.y : 0, Number.isFinite(cfg.z) ? cfg.z : 0);
    if (Number.isFinite(cfg.yaw)) chestModel.group.rotation.y = cfg.yaw;
    const open = cfg.open !== false;
    chestModel.lidPivot.rotation.x = Number.isFinite(cfg.lidAngle) ? cfg.lidAngle : (open ? -1.92 : 0);
    const glow = Number.isFinite(cfg.glow) ? Math.max(0, cfg.glow) : (open ? 1 : 0);
    chestModel.innerGlow.visible = open;
    chestModel.innerGlow.material.opacity = open ? (Number.isFinite(cfg.innerOpacity) ? cfg.innerOpacity : 0.85) : 0;
    chestModel.glow.visible = open;
    chestModel.groundMat.opacity = 0.92 * glow;
    chestModel.beamMat.opacity = 0.72 * glow;
    chestModel.beams.scale.set(0.8 + 0.35 * glow, 0.5 + 0.65 * glow, 0.8 + 0.35 * glow);
    chestModel.sparkMat.opacity = 0.92 * glow;
    chestModel.sparkles.rotation.y = Number.isFinite(cfg.sparkleRotation) ? cfg.sparkleRotation : 0.45;
    chestModel.light.intensity = 12 * glow;
  }

  function render() {
    camera.updateMatrixWorld(true);
    scene.updateMatrixWorld(true);
    composer.render();
    renderCount += 1;
    lastRenderFrame = performance.now();
    window.__bgRenderCount = renderCount;
  }

  function applyConfig(cfg = {}) {
    if (cfg.camera) {
      const c = cfg.camera;
      if (Array.isArray(c.pos)) camera.position.set(c.pos[0], c.pos[1], c.pos[2]);
      if (Array.isArray(c.target)) camera.lookAt(c.target[0], c.target[1], c.target[2]);
      if (Number.isFinite(c.fov)) { camera.fov = c.fov; camera.updateProjectionMatrix(); }
    }
    if (Number.isFinite(cfg.exposure)) renderer.toneMappingExposure = cfg.exposure;
    if (Number.isFinite(cfg.fogDensity) && scene.fog) scene.fog.density = cfg.fogDensity;
    if (Array.isArray(cfg.torches)) {
      for (const group of extraTorchGroups) scene.remove(group);
      extraTorchGroups.length = 0;
      for (const t of cfg.torches) addStagedTorch(Number(t.x), Number(t.z), Number(t.nx), Number(t.nz));
    }
    for (const [name, lc] of Object.entries(cfg.lights || {})) {
      const light = extraLights[name];
      if (!light) continue;
      if (Array.isArray(lc.pos)) light.position.set(lc.pos[0], lc.pos[1], lc.pos[2]);
      if (Number.isFinite(lc.intensity)) light.intensity = lc.intensity;
      if (Array.isArray(lc.color)) light.color.setRGB(lc.color[0], lc.color[1], lc.color[2]);
      if (Number.isFinite(lc.distance)) light.distance = lc.distance;
      if (Number.isFinite(lc.decay)) light.decay = lc.decay;
    }
    if (Array.isArray(cfg.focus)) focus.set(cfg.focus[0], cfg.focus[1] || 0, cfg.focus[2]);
    for (const [key, actorCfg] of Object.entries(cfg.actors || {})) if (actors[key]) poseActor(actors[key], actorCfg);
    if (cfg.chest) poseChest(cfg.chest); else { chestModel.group.visible = false; chestModel.light.intensity = 0; }
    const time = Number.isFinite(cfg.time) ? cfg.time : 12;
    const phase = Number.isFinite(cfg.phase) ? cfg.phase : 0.35;
    if (Array.isArray(cfg.focus)) {
      sun.target.position.copy(focus);
      sun.target.updateMatrixWorld();
    }
    computeMoonDirection(phase, moonDir);
    if (Array.isArray(cfg.focus)) sun.position.copy(focus).addScaledVector(moonDir, 94);
    if (sky) {
      updateNightSky(sky, { time, phase, camera, moonDir });
      const transmission = sky.moonTransmission == null ? 1 : sky.moonTransmission;
      sun.intensity = 0.98 * (0.30 + 0.70 * transmission);
    }
    updateEnvironment(env, 0, time, focus, camera);
    render();
    return { renderCount, actors: Object.fromEntries(Object.entries(actors).map(([k, a]) => [k, { visible: a.root.visible, clip: a.clipName, pos: a.root.position.toArray(), rotationY: a.root.rotation.y, height: a.baseHeight }])) };
  }

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    camera.updateProjectionMatrix();
    render();
  });

  window.__bg = {
    applyConfig, render,
    getCamera: () => ({ position: camera.position.toArray(), fov: camera.fov }),
    setCamera: (pos, target, fov) => applyConfig({ camera: { pos, target, fov } }),
    getActors: () => Object.fromEntries(Object.entries(actors).map(([k, a]) => [k, { visible: a.root.visible, position: a.root.position.toArray(), rotationY: a.root.rotation.y, clip: a.clipName, clips: a.clips.map((c) => c.name) }])),
    getInfo: () => ({ renderCount, camera: camera.position.toArray(), clipNames: Object.fromEntries(Object.entries(actors).map(([k, a]) => [k, a.clips.map((c) => c.name)])) }),
  };
  window.__bgReady = true;
  console.log('[bg] ready');
} catch (error) {
  console.error('[bg] init failed', error);
  fail(error && error.stack || error);
}
