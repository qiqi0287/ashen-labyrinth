import * as THREE from 'three';

// Night sky dome: a procedurally animated gradient/stars/moon shader sampling a generated
// cloud texture and a generated moon texture. The dome follows the camera but never rotates
// with it; cloud motion and the lunar cycle use the elapsed game time.
export const NIGHT_CYCLE_SECONDS = 600;
const CLOUD_URL = new URL('../assets/sky/night_clouds.png', import.meta.url).href;
const MOON_URL = new URL('../assets/sky/night_moon.png', import.meta.url).href;
const TAU = Math.PI * 2;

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
  // Clouds: three layered samples of the generated alpha texture with wind drift.
  '  float uC = az / TAU + 0.5;',
  '  float vC = clamp(elev / 0.86, 0.0, 1.0);',
  '  vec2 cuv1 = vec2(uC + uTime * 0.00110, 0.06 + vC * 0.84);',
  '  vec2 cuv2 = vec2(uC * 1.9 - uTime * 0.00170 + 0.13, 0.10 + vC * 0.80);',
  '  vec2 cuv3 = vec2(uC * 0.55 + uTime * 0.00048 + 0.41, 0.20 + vC * 0.66);',
  '  vec4 cloudA = texture2D(uCloudTex, cuv1);',
  '  float cl = cloudA.a * 0.55 + texture2D(uCloudTex, cuv2).a * 0.22 + texture2D(uCloudTex, cuv3).a * 0.25;',
  '  cl = smoothstep(0.20, 0.94, cl);',
  '  cl *= smoothstep(0.01, 0.16, elev) * (1.0 - smoothstep(0.66, 0.96, elev));',
  '  cl *= 1.0 - (1.0 - smoothstep(1.35, 3.2, moonDist)) * 0.82;',
  '  float moonLight = pow(max(cosAng, 0.0), 5.0);',
  '  vec3 cloudCol = mix(vec3(0.028, 0.039, 0.064), vec3(0.32, 0.41, 0.57), 0.24 + 0.40 * vC + 0.52 * moonLight);',
  '  cloudCol *= mix(0.78, 1.08, cloudA.r);',
  '  col = mix(col, cloudCol, clamp(cl, 0.0, 1.0) * 0.76);',
  '  float below = 1.0 - smoothstep(-0.25, 0.0, d.y);',
  '  col = mix(col, horizon * 0.45, below);',
  '  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0;',
  '  gl_FragColor = vec4(max(col, 0.0), 1.0);',
  '}',
].join('\n');

export async function setupNightSky({ scene, renderer }) {
  const loader = new THREE.TextureLoader();
  let cloudTex = null, moonTex = null;
  try {
    [cloudTex, moonTex] = await Promise.all([loader.loadAsync(CLOUD_URL), loader.loadAsync(MOON_URL)]);
    cloudTex.wrapS = THREE.RepeatWrapping;
    cloudTex.wrapT = THREE.ClampToEdgeWrapping;
    cloudTex.minFilter = THREE.LinearMipmapLinearFilter;
    cloudTex.magFilter = THREE.LinearFilter;
    cloudTex.anisotropy = Math.min(4, renderer?.capabilities?.getMaxAnisotropy?.() || 1);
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
  return { mesh, material, cloudTex, moonTex };
}

export function updateNightSky(sky, { time, phase, camera, moonDir }) {
  if (!sky) return;
  if (camera) sky.mesh.position.copy(camera.position);
  const u = sky.material.uniforms;
  u.uTime.value = time;
  u.uPhase.value = phase;
  u.uMoonDir.value.copy(moonDir);
}
