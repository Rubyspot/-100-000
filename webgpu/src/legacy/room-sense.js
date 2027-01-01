// The opening's mixed-reality part uses the player's real room (Dec 23 2026,
// "wow" plan item 1). On a Quest 3 the browser can share what the headset
// knows about the room (its room setup: walls, floor, furniture, the room
// mesh) and a live depth picture. With them:
//
// - Portal light: the open portal throws a warm, shimmering light onto the
//   real floor, walls and furniture around it, strongest nearby and on the
//   surfaces that face it. Without room data, a pool of light on the floor.
// - Shadows: the gull and the bill cast soft shadows on the real floor, or
//   on a table or sofa under them when room setup knows it.
// - Hands in front: real hands (and anything else real) in front of the
//   gull, the bill or the portal hide them, through depth sensing.
//
// All of it is only for the start in the real room; it switches off once
// the player is through the portal. ?sense=0 asks the headset for none of
// the room data, ?occlusion=0 for no depth.
import * as THREE from 'three';

const WARM = new THREE.Color(1.0, 0.74, 0.42);

// Light on real surfaces: added on top of passthrough (colour and alpha
// added, as the portal's ring does; see GLOW_BLEND in main.js). Drawn before
// the gull and bill in the opaque pass, with no depth test (the depth
// sensor's own picture of the same surfaces would flicker against it), and
// never inside the portal's disk (stencil 1).
function glowMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    transparent: false, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
    vertexShader: /* glsl */`
      varying vec3 vWorld; varying vec3 vNormal;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        vNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 center; uniform vec3 normalP; uniform float radius; uniform float strength; uniform float time; uniform vec3 color;
      varying vec3 vWorld; varying vec3 vNormal;
      void main() {
        vec3 L = center - vWorld;
        float d = length(L);
        vec3 l = L / max(d, 1e-4);
        // Facing the light (either side of a surface: room data has no outside).
        float face = 0.3 + 0.7 * abs(dot(normalize(vNormal), l));
        // Only in front of the portal: its back gives no light.
        float front = smoothstep(-0.1, 0.25, dot(-l, normalP));
        float fall = 2.2 * radius * radius / (d * d + 0.2);
        float flick = 0.86 + 0.14 * sin(time * 2.3 + vWorld.x * 3.0) * sin(time * 1.7 + vWorld.z * 2.0);
        float k = clamp(strength * fall * face * front * flick, 0.0, 0.6);
        vec3 c = color * k;
        gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)) * 0.6);
      }`,
  });
}

// A soft round shadow, darkening passthrough under it.
function shadowTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(0,0,0,1)'); grd.addColorStop(0.45, 'rgba(0,0,0,0.55)'); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

// Point in polygon (x, z pairs), for the surfaces under a shadow.
function inside(poly, x, z) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

export const SENSE_FEATURES = ['plane-detection', 'mesh-detection'];
export const DEPTH_INIT = {
  depthSensing: { usagePreference: ['gpu-optimized'], dataFormatPreference: [] },
};

// rig: the player rig (reference space coordinates are its local space).
// portal: the portal group (scaled to its radius, facing +Z).
export function createRoomSense({ renderer, scene, rig, portal, occlusion = true }) {
  const uniforms = {
    center: { value: new THREE.Vector3() }, normalP: { value: new THREE.Vector3(0, 0, 1) },
    radius: { value: 0.55 }, strength: { value: 0 }, time: { value: 0 }, color: { value: WARM },
  };
  const glowMat = glowMaterial(uniforms);
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // Floor pool: for when the headset shares no room data.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), glowMat);
  floor.rotation.x = -Math.PI / 2;
  floor.renderOrder = -60;
  group.add(floor);

  // Room data from the headset, by object: { mesh, kind, poly?, y? }.
  const known = new Map();
  const surfaces = []; // horizontal planes in world space: { y, poly: [[x, z]...] }

  // Inside the portal's disk the depth buffer goes back to far away, so the
  // world behind it isn't hidden by the real wall behind the portal (the depth
  // sensor's picture). Where something real is in front of the disk, the disk
  // fails its depth test and keeps the real thing in front.
  const clearDepth = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.ShaderMaterial({
    colorWrite: false, depthWrite: true, depthTest: true, depthFunc: THREE.AlwaysDepth, side: THREE.DoubleSide,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.EqualStencilFunc,
    stencilFail: THREE.KeepStencilOp, stencilZFail: THREE.KeepStencilOp, stencilZPass: THREE.KeepStencilOp,
    vertexShader: 'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'void main() { gl_FragDepth = 0.9999999; gl_FragColor = vec4(0.0); }',
  }));
  clearDepth.renderOrder = -99;
  portal.add(clearDepth);

  // Shadows under the gull and the bill.
  const shadowTex = shadowTexture();
  const makeShadow = () => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: shadowTex, color: 0x000000, transparent: false, depthWrite: false, depthTest: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    }));
    m.rotation.x = -Math.PI / 2;
    m.renderOrder = -61;
    m.visible = false;
    group.add(m);
    return m;
  };
  const shadows = [makeShadow(), makeShadow()];

  const m4 = new THREE.Matrix4(), v = new THREE.Vector3();
  let haveRoom = false;

  function trackPlanes(frame, ref) {
    const planes = frame.detectedPlanes;
    const meshes = frame.detectedMeshes;
    const seen = new Set();
    const add = (obj, build) => {
      seen.add(obj);
      let k = known.get(obj);
      const changed = (obj.lastChangedTime ?? 0) !== k?.changed;
      if (!k || changed) {
        if (k) { k.mesh.geometry.dispose(); group.remove(k.mesh); }
        k = build();
        if (!k) return null;
        k.changed = obj.lastChangedTime ?? 0;
        k.mesh.matrixAutoUpdate = false;
        k.mesh.renderOrder = -60;
        group.add(k.mesh);
        known.set(obj, k);
      }
      const pose = frame.getPose(obj.meshSpace || obj.planeSpace, ref);
      if (pose) {
        k.mesh.matrix.multiplyMatrices(rig.matrixWorld, m4.fromArray(pose.transform.matrix));
        k.mesh.matrixWorldNeedsUpdate = true;
        k.matrix = k.mesh.matrix;
      }
      return k;
    };
    if (meshes && meshes.size) {
      for (const xm of meshes) {
        add(xm, () => {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(xm.vertices), 3));
          g.setIndex(new THREE.BufferAttribute(new Uint32Array(xm.indices), 1));
          g.computeVertexNormals();
          return { mesh: new THREE.Mesh(g, glowMat), kind: 'mesh' };
        });
      }
    }
    surfaces.length = 0;
    if (planes && planes.size) {
      for (const p of planes) {
        const k = add(p, () => {
          const pts = p.polygon.map((d) => new THREE.Vector2(d.x, d.z));
          if (pts.length < 3) return null;
          const shape = new THREE.Shape(pts);
          const g = new THREE.ShapeGeometry(shape);
          g.rotateX(Math.PI / 2); // shape x,y is the plane's x,z
          const mesh = new THREE.Mesh(g, glowMat);
          return { mesh, kind: 'plane', horizontal: p.orientation === 'horizontal', local: pts };
        });
        // With a room mesh the planes are only for shadows.
        if (k) k.mesh.visible = !(meshes && meshes.size);
        if (k && k.horizontal && k.matrix) {
          const poly = k.local.map((pt) => { v.set(pt.x, 0, pt.y).applyMatrix4(k.matrix); return [v.x, v.z]; });
          v.set(0, 0, 0).applyMatrix4(k.matrix);
          surfaces.push({ y: v.y, poly });
        }
      }
    }
    for (const [obj, k] of known) {
      if (!seen.has(obj)) { k.mesh.geometry.dispose(); group.remove(k.mesh); known.delete(obj); }
    }
    haveRoom = known.size > 0;
  }

  // The surface a shadow at (x, z) falls on: the highest one below `below`.
  function groundUnder(x, z, below) {
    let y = 0;
    for (const s of surfaces) if (s.y < below - 0.05 && s.y > y && inside(s.poly, x, z)) y = s.y;
    return y;
  }

  // mr: still in the real room (before the portal is crossed). open: 0..1, how
  // far the portal is open. casters: [{ object, size }], the things that cast shadows.
  function update(frame, ref, { t, mr, open, casters = [] }) {
    const xrOn = renderer.xr.isPresenting;
    const depthMesh = xrOn ? renderer.xr.getDepthSensingMesh() : null;
    if (depthMesh) depthMesh.visible = occlusion && mr;
    clearDepth.visible = mr;
    group.visible = mr;
    if (!mr) return;
    if (frame && ref && xrOn) {
      try { trackPlanes(frame, ref); } catch (err) { console.warn('Room data:', err); }
    }
    portal.updateMatrixWorld(true);
    portal.getWorldPosition(uniforms.center.value);
    uniforms.normalP.value.set(0, 0, 1).transformDirection(portal.matrixWorld);
    uniforms.radius.value = Math.max(0.05, portal.scale.x);
    uniforms.strength.value = open;
    uniforms.time.value = t;
    floor.visible = !haveRoom || !frame?.detectedMeshes?.size;
    if (floor.visible) {
      floor.position.set(uniforms.center.value.x, 0.003, uniforms.center.value.z);
      floor.updateMatrix();
    }
    casters.forEach((c, i) => {
      const sh = shadows[i];
      if (!sh) return;
      if (!c.object.visible) { sh.visible = false; return; }
      c.object.getWorldPosition(v);
      const gy = groundUnder(v.x, v.z, v.y);
      const h = Math.max(0, v.y - gy);
      const a = 0.42 * Math.max(0, 1 - h / 2.4);
      sh.visible = a > 0.01;
      sh.position.set(v.x, gy + 0.004, v.z);
      const size = c.size * (1 + h * 0.6);
      sh.scale.set(size, size * (c.long || 1), 1);
      sh.material.opacity = a; // through the texture's alpha
      sh.updateMatrix();
    });
  }

  return {
    update,
    get haveRoom() { return haveRoom; },
    get depth() { return !!(renderer.xr.isPresenting && renderer.xr.hasDepthSensing()); },
  };
}
