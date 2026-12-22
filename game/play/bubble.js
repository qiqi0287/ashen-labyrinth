import * as THREE from 'three';

/* Iridescent water-bubble material shared by Dania's projectiles, trapped monsters and stealth shells. */
export function createBubbleMaterial(options = {}) {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: options.opacity ?? 1.0 },
      uIridescence: { value: options.iridescence ?? 0.75 },
      uWobble: { value: options.wobble ?? 0.035 },
      uTint: { value: new THREE.Color(options.tint ?? 0x7fdcff) },
    },
    vertexShader: [
      'uniform float uTime;',
      'uniform float uWobble;',
      'varying vec3 vNormal;',
      'varying vec3 vViewPosition;',
      'void main() {',
      '  vec3 p = position;',
      '  float wave = sin(uTime * 5.2 + position.y * 11.0 + position.x * 8.0) * 0.65 + sin(uTime * 3.1 + position.z * 13.0) * 0.35;',
      '  p += normal * wave * uWobble;',
      '  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);',
      '  vNormal = normalize(normalMatrix * normal);',
      '  vViewPosition = -mvPosition.xyz;',
      '  gl_Position = projectionMatrix * mvPosition;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'uniform float uTime;',
      'uniform float uOpacity;',
      'uniform float uIridescence;',
      'uniform vec3 uTint;',
      'varying vec3 vNormal;',
      'varying vec3 vViewPosition;',
      'void main() {',
      '  vec3 N = normalize(vNormal);',
      '  vec3 V = normalize(vViewPosition);',
      '  float ndv = clamp(dot(N, V), 0.0, 1.0);',
      '  float fresnel = pow(1.0 - ndv, 2.4);',
      '  float phase = ndv * 1.7 + fresnel * 2.2 + uTime * 0.075;',
      '  float film = 0.5 + 0.5 * sin(phase * 6.2831853);',
      '  vec3 irid = mix(vec3(0.24, 0.76, 1.0), vec3(0.94, 0.67, 1.0), film);',
      '  vec3 base = mix(uTint * 0.54, vec3(0.84, 0.97, 1.0), ndv);',
      '  vec3 col = mix(base, irid, uIridescence * (0.22 + 0.60 * fresnel));',
      '  vec3 L = normalize(vec3(0.32, 0.72, 0.55));',
      '  vec3 H = normalize(L + V);',
      '  float spec = pow(max(dot(N, H), 0.0), 72.0);',
      '  float spec2 = pow(max(dot(N, normalize(vec3(-0.3, 0.45, -0.6) + V)), 0.0), 38.0);',
      '  float alpha = clamp(0.05 + fresnel * 0.63 + spec * 0.48, 0.0, 0.86) * uOpacity;',
      '  gl_FragColor = vec4(col * (0.56 + fresnel * 0.52) + vec3((spec + spec2 * 0.45) * 0.62), alpha);', 
      '}',
    ].join('\n'),
    transparent: true,
    blending: options.blending ?? THREE.NormalBlending,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
  });
  material.name = options.name || 'AshenBubbleMaterial';
  return material;
}

export function createBubbleMesh(radius = 0.4, options = {}) {
  const geometry = new THREE.SphereGeometry(radius, options.widthSegments || 32, options.heightSegments || 22);
  const material = options.material || createBubbleMaterial(options);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = options.renderOrder ?? 8;
  mesh.frustumCulled = false;
  return mesh;
}

export function setBubbleTime(material, time) {
  if (material && material.uniforms && material.uniforms.uTime) material.uniforms.uTime.value = time;
}

/* Lightweight expanding foam ring used when a bubble hits something. */
export function createBubbleBurst(scene, position, initialRadius = 0.35) {
  const material = new THREE.MeshBasicMaterial({
    color: 0xaeeeff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending,
    depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(initialRadius * 0.55, initialRadius * 0.72, 32), material);
  ring.position.copy(position);
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 9;
  scene.add(ring);
  return { ring, material, age: 0, duration: 0.45, initialRadius };
}
