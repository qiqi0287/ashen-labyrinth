import * as THREE from 'three';

// Night sky dome: a procedurally animated gradient/stars/moon shader plus layered ray-plane
// clouds. Cloud coverage is sampled in world direction space at several virtual heights, giving
// parallax and a sense of volume. The same layer field is evaluated on the CPU at the moon
// direction so the gameplay moonlight can be intermittently blocked by drifting clouds.
export const NIGHT_CYCLE_SECONDS = 600;
const CLOUD_URL = new URL('../assets/sky/night_clouds.png', import.meta.url).href;
const MOON_URL = new URL('../assets/sky/night_moon.png', import.meta.url).href;
const TAU = Math.PI * 2;
const CLOUD_MIN_ELEVATION = 0.04;
const CLOUD_HORIZON = [0.012, 0.12];

// Cloud layers, ordered from the far/high haze to the near billows. Values are shared by the GLSL
// shader and the CPU moon-transmission sampler. The field is in ray-plane coordinates
// p = direction.xz / direction.y. Drift is in texture UV per second.
const CLOUD_LAYERS = [
  { scale: 0.100, offset: [0.17, 0.66], drift: [0.00115, 0.00030], low: 0.00, high: 0.93, opacity: 0.16, lightShift: 0.040, gain: 0.65, shade: 0.52 },
  { scale: 0.145, offset: [0.63, 0.21], drift: [0.00185, 0.00048], low: 0.07, high: 0.93, opacity: 0.30, lightShift: 0.037, gain: 0.85, shade: 0.42 },
  { scale: 0.220, offset: [0.42, 0.83], drift: [0.00265, -0.00038], low: 0.14, high: 0.95, opacity: 0.40, lightShift: 0.034, gain: 1.00, shade: 0.30 },
  { scale: 0.320, offset: [0.86, 0.44], drift: [0.00335, 0.00076], low: 0.22, high: 0.97, opacity: 0.46, lightShift: 0.031, gain: 1.15, shade: 0.20 },
];

// A thin, continuous high-altitude mist bank. It fills the gaps between the discrete cloud layers,
// gives the night a humid glow and keeps the moon from ever sitting in a completely empty sky.
const CLOUD_HAZE = { scale: 0.075, offset: [0.29, 0.53], drift: [0.00075, 0.00022], low: 0.08, high: 0.85, base: 0.06, extra: 0.09 };

function fmt(value, digits = 4) { return Number(value).toFixed(digits); }

/** Moon direction for a 0..1 cycle. Always above the horizon; loops seamlessly at 1 -> 0. */
export function computeMoonDirection(phase, target) {
  const p = ((Number(phase) || 0) % 1 + 1) % 1;
  const az = p * TAU + 0.70;
  const el = 0.62 + 0.16 * Math.sin(p * TAU + 0.65);
  const ce = Math.cos(el);
  const dir = target || new THREE.Vector3();
  // Three.js camera forward at yaw=0 is -Z, so put the moon toward -Z with a leftward azimuth.
  return dir.set(ce * Math.sin(az), Math.sin(el), -ce * Math.cos(az)).normalize();
}

const vertexShader = [
  'varying vec3 vDir;',
  'void main() {',
  '  vDir = normalize(position);',
  '  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);',
  '}',
].join('\n');

function cloudLayerGlsl(layer) {
  return [
    '{',
    '  vec2 cuv = cloudP * ' + fmt(layer.scale) + ' + vec2(' + fmt(layer.offset[0]) + ', ' + fmt(layer.offset[1]) + ') + uTime * vec2(' + fmt(layer.drift[0], 5) + ', ' + fmt(layer.drift[1], 5) + ');',
    '  vec4 ctex = texture2D(uCloudTex, cuv);',
    '  float dens = smoothstep(' + fmt(layer.low, 3) + ', ' + fmt(layer.high, 3) + ', ctex.a) * horizonFade;',
    '  float densShadow = smoothstep(' + fmt(layer.low, 3) + ', ' + fmt(layer.high, 3) + ', texture2D(uCloudTex, cuv + lightDirUV * ' + fmt(layer.lightShift, 3) + ').a) * horizonFade;',
    '  float rim = clamp(dens - densShadow, 0.0, 1.0);',
    '  vec3 ambient = mix(vec3(0.010, 0.015, 0.028), vec3(0.075, 0.105, 0.175), clamp(' + fmt(layer.shade, 3) + ' + 0.28 * ctex.g, 0.0, 1.0));',
    '  ambient *= mix(1.0, 0.62, densShadow);',
    '  float direct = dens * (0.02 + 0.11 * moonPhase) + rim * (0.12 + 0.64 * moonPhase) + dens * moonTight * 0.36;',
    '  vec3 layerCol = ambient * (0.80 + 0.26 * ctex.r) + vec3(0.58, 0.72, 0.95) * direct * ' + fmt(layer.gain, 3) + ';',
    '  cloudGlow += vec3(0.58, 0.72, 0.98) * (rim * (0.10 + 0.64 * moonPhase) + dens * moonTight * 0.16) * ' + fmt(layer.gain, 3) + ' * 0.34;',
    '  float layerAlpha = clamp(dens * ' + fmt(layer.opacity, 3) + ', 0.0, 1.0);',
    '  cloudRGB = layerCol * layerAlpha + cloudRGB * (1.0 - layerAlpha);',
    '  cloudA = layerAlpha + cloudA * (1.0 - layerAlpha);',
    '}',
  ].join('\n');
}

const cloudLayersGLSL = CLOUD_LAYERS.map(cloudLayerGlsl).join('\n');

const fragmentShader = [
  'uniform float uTime;',
  'uniform float uPhase;',
  'uniform vec3 uMoonDir;',
  'uniform sampler2D uCloudTex;',
  'uniform sampler2D uMoonTex;',
  'varying vec3 vDir;',
  'const float PI = 3.14159265359;',
  'const float TAU = 6.28318530718;',
  'float hash21(vec2 p) {',
  '  p = fract(p * vec2(123.34, 456.21));',
  '  p += dot(p, p + 45.32);',
  '  return fract(p.x * p.y);',
  '}',
  'void main() {',
  '  vec3 d = normalize(vDir);',
  '  float elev = clamp(d.y, 0.0, 1.0);',
  '  float hour = 0.5 + 0.5 * cos(uPhase * TAU);',
  '  float az = atan(d.z, d.x);',
  '  vec3 zenith = mix(vec3(0.015, 0.023, 0.052), vec3(0.028, 0.037, 0.076), hour * 0.75);',
  '  vec3 horizon = mix(vec3(0.050, 0.068, 0.100), vec3(0.078, 0.095, 0.135), hour * 0.55);',
  '  vec3 col = mix(horizon, zenith, smoothstep(0.0, 0.72, elev));',
  '  col += vec3(0.022, 0.032, 0.054) * pow(1.0 - elev, 5.0);',
  '  vec2 st = vec2(az / TAU + 0.5, asin(clamp(d.y, -1.0, 1.0)) / (PI * 0.5));',
  '  float starFade = smoothstep(0.02, 0.26, d.y);',
  '  float stars = 0.0;',
  '  for (int i = 0; i < 3; i++) {',
  '    float fi = float(i);',
  '    vec2 grid = vec2(310.0 + fi * 140.0, 135.0 + fi * 55.0);',
  '    vec2 g = st * grid;',
  '    vec2 id = floor(g);',
  '    vec2 f = fract(g) - 0.5;',
  '    float rnd = hash21(id + vec2(fi * 17.0, 3.0));',
  '    float present = step(0.993 - fi * 0.0015, rnd);',
  '    vec2 off = (vec2(hash21(id + 1.3), hash21(id + 5.7)) - 0.5) * 0.55;',
  '    float dist = length(f - off);',
  '    float mag = 0.030 + 0.052 * hash21(id + 9.1);',
  '    float tw = 0.55 + 0.45 * sin(uTime * (1.15 + fi * 0.65) + rnd * 45.0);',
  '    stars += (1.0 - smoothstep(0.0, mag, dist)) * present * tw * (1.0 - fi * 0.22);',
  '  }',
  '  col += vec3(0.64, 0.74, 0.96) * stars * starFade;',
  // Moon tangent-plane disc.
  '  vec3 md = normalize(uMoonDir);',
  '  vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), md));',
  '  vec3 upv = normalize(cross(md, right));',
  '  float cosAng = clamp(dot(d, md), -1.0, 1.0);',
  '  float ang = acos(cosAng);',
  '  float moonRadius = 0.048;',
  '  vec2 mp = vec2(dot(d, right), dot(d, upv)) / moonRadius;',
  '  float moonDist = length(mp);',
  '  float moonMask = 1.0 - smoothstep(0.95, 1.0, moonDist);',
  '  if (moonMask > 0.001) {',
  '    vec2 muv = clamp(mp * 0.5 + 0.5, 0.0, 1.0);',
  '    vec4 mt = texture2D(uMoonTex, muv);',
  '    col = mix(col, mt.rgb, moonMask * mt.a * 0.97);',
  '  }',
  '  col += vec3(0.20, 0.27, 0.43) * pow(max(0.0, 1.0 - ang / (moonRadius * 4.5)), 2.5) * 0.82;',
  // Layered clouds: planar ray intersections at several virtual heights.
  '  float horizonFade = smoothstep(' + fmt(CLOUD_HORIZON[0], 3) + ', ' + fmt(CLOUD_HORIZON[1], 3) + ', d.y);',
  '  vec2 cloudP = d.xz / max(d.y, ' + fmt(CLOUD_MIN_ELEVATION, 3) + ');',
  '  vec2 lightDirUV = normalize(vec2(uMoonDir.x, uMoonDir.z) + vec2(0.0001));',
  '  float moonPhase = pow(max(dot(d, md), 0.0), 6.0);',
  '  float moonTight = pow(max(dot(d, md), 0.0), 32.0);',
  '  vec3 cloudRGB = vec3(0.0);',
  '  vec3 cloudGlow = vec3(0.0);',
  '  float cloudA = 0.0;',
  // Far mist bank: faint, everywhere, catching the moon before the discrete clouds are layered on top.
  '  {',
  '    vec2 huv = cloudP * ' + fmt(CLOUD_HAZE.scale) + ' + vec2(' + fmt(CLOUD_HAZE.offset[0]) + ', ' + fmt(CLOUD_HAZE.offset[1]) + ') + uTime * vec2(' + fmt(CLOUD_HAZE.drift[0], 5) + ', ' + fmt(CLOUD_HAZE.drift[1], 5) + ');',
  '    vec4 htex = texture2D(uCloudTex, huv);',
  '    float haze = (' + fmt(CLOUD_HAZE.base, 3) + ' + ' + fmt(CLOUD_HAZE.extra, 3) + ' * smoothstep(' + fmt(CLOUD_HAZE.low, 3) + ', ' + fmt(CLOUD_HAZE.high, 3) + ', htex.a)) * horizonFade;',
  '    vec3 hazeCol = mix(vec3(0.018, 0.026, 0.047), vec3(0.070, 0.095, 0.155), 0.48 + 0.36 * htex.r);',
  '    hazeCol += vec3(0.42, 0.55, 0.82) * (0.10 * moonPhase + 0.55 * moonTight) * horizonFade;',
  '    col = mix(col, hazeCol, clamp(haze, 0.0, 0.35));',
  '  }',
  cloudLayersGLSL,
  '  col = col * (1.0 - clamp(cloudA, 0.0, 1.0)) + cloudRGB + cloudGlow;',
  '  float below = 1.0 - smoothstep(-0.25, 0.0, d.y);',
  '  col = mix(col, horizon * 0.45, below);',
  '  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;',
  '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
  '}',
].join('\n');

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function readAlphaTexture(texture) {
  try {
    const image = texture && texture.image;
    if (!image || typeof document === 'undefined') return null;
    const width = image.width || image.naturalWidth;
    const height = image.height || image.naturalHeight;
    if (!width || !height) return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(image, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0, j = 3; i < alpha.length; i += 1, j += 4) alpha[i] = pixels[j];
    return { width, height, alpha };
  } catch (error) {
    console.warn('[ashen] night cloud CPU sampler unavailable', error && error.message);
    return null;
  }
}

function sampleAlphaBilinear(cloudData, u, v) {
  const width = cloudData.width;
  const height = cloudData.height;
  const x = (u % 1 + 1) % 1 * width - 0.5;
  const y = (v % 1 + 1) % 1 * height - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const x0w = ((x0 % width) + width) % width;
  const x1w = ((x0 + 1) % width + width) % width;
  const y0w = ((y0 % height) + height) % height;
  const y1w = ((y0 + 1) % height + height) % height;
  const row0 = y0w * width;
  const row1 = y1w * width;
  const a00 = cloudData.alpha[row0 + x0w] / 255;
  const a10 = cloudData.alpha[row0 + x1w] / 255;
  const a01 = cloudData.alpha[row1 + x0w] / 255;
  const a11 = cloudData.alpha[row1 + x1w] / 255;
  return (a00 * (1 - fx) + a10 * fx) * (1 - fy) + (a01 * (1 - fx) + a11 * fx) * fy;
}

function computeMoonTransmission(cloudData, moonDir, time) {
  if (!cloudData) return 1;
  const dy = moonDir.y;
  if (!(dy > 0)) return 1;
  const horizonFade = smoothstep(CLOUD_HORIZON[0], CLOUD_HORIZON[1], dy);
  if (horizonFade <= 0) return 1;
  const px = moonDir.x / Math.max(dy, CLOUD_MIN_ELEVATION);
  const py = moonDir.z / Math.max(dy, CLOUD_MIN_ELEVATION);
  const hazeU = px * CLOUD_HAZE.scale + CLOUD_HAZE.offset[0] + time * CLOUD_HAZE.drift[0];
  const hazeV = py * CLOUD_HAZE.scale + CLOUD_HAZE.offset[1] + time * CLOUD_HAZE.drift[1];
  const hazeTex = sampleAlphaBilinear(cloudData, hazeU, hazeV);
  const hazeDensity = (CLOUD_HAZE.base + CLOUD_HAZE.extra * smoothstep(CLOUD_HAZE.low, CLOUD_HAZE.high, hazeTex)) * horizonFade;
  let visibility = 1 - Math.min(1, Math.max(0, hazeDensity));
  for (const layer of CLOUD_LAYERS) {
    const u = px * layer.scale + layer.offset[0] + time * layer.drift[0];
    const v = py * layer.scale + layer.offset[1] + time * layer.drift[1];
    const alpha = sampleAlphaBilinear(cloudData, u, v);
    const density = smoothstep(layer.low, layer.high, alpha) * horizonFade;
    visibility *= 1 - Math.min(1, density * layer.opacity);
    if (visibility < 0.002) break;
  }
  return Math.max(0, Math.min(1, visibility));
}

export async function setupNightSky({ scene, renderer }) {
  const loader = new THREE.TextureLoader();
  let cloudTex = null;
  let moonTex = null;
  try {
    [cloudTex, moonTex] = await Promise.all([loader.loadAsync(CLOUD_URL), loader.loadAsync(MOON_URL)]);
    cloudTex.wrapS = THREE.RepeatWrapping;
    cloudTex.wrapT = THREE.RepeatWrapping;
    // Ray-plane UVs look up the cloud image directly; disabling flipY lets the CPU sampler use
    // the same row orientation as the GPU texture lookup.
    cloudTex.flipY = false;
    cloudTex.colorSpace = THREE.NoColorSpace;
    cloudTex.minFilter = THREE.LinearMipmapLinearFilter;
    cloudTex.magFilter = THREE.LinearFilter;
    cloudTex.generateMipmaps = true;
    cloudTex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    cloudTex.needsUpdate = true;
    // Raw display-space moon colors are composited directly by our shader.
    moonTex.colorSpace = THREE.NoColorSpace;
    moonTex.wrapS = THREE.ClampToEdgeWrapping;
    moonTex.wrapT = THREE.ClampToEdgeWrapping;
    moonTex.minFilter = THREE.LinearFilter;
    moonTex.magFilter = THREE.LinearFilter;
    moonTex.generateMipmaps = false;
  } catch (error) {
    console.warn('[ashen] night sky textures failed to load', error && error.message);
  }
  const cloudData = readAlphaTexture(cloudTex);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 }, uPhase: { value: 0 },
      uMoonDir: { value: computeMoonDirection(0) },
      uCloudTex: { value: cloudTex }, uMoonTex: { value: moonTex },
    },
    vertexShader, fragmentShader,
    side: THREE.BackSide, depthTest: false, depthWrite: false, transparent: false, toneMapped: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(280, 48, 32), material);
  mesh.name = 'Ashen_NightSky';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  scene.add(mesh);
  return { mesh, material, cloudTex, moonTex, cloudData, moonTransmission: 1, cloudLayers: CLOUD_LAYERS.length };
}

export function updateNightSky(sky, { time, phase, camera, moonDir }) {
  if (!sky) return;
  if (camera) sky.mesh.position.copy(camera.position);
  const u = sky.material.uniforms;
  u.uTime.value = time;
  u.uPhase.value = phase;
  u.uMoonDir.value.copy(moonDir);
  sky.moonTransmission = computeMoonTransmission(sky.cloudData, moonDir, time);
}
