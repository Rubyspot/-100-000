// Money rain: thousands of $100 bills (12,000 on WebGPU, 3,000 on WebGL2) fluttering down and piling up on the
// floor, simulated on the GPU.
//
// Each bill's position, tumble and landing time live in GPU storage buffers.
// One compute pass a frame moves every bill (a swaying, tumbling fall at about
// half a metre a second), lays it flat where it reaches the floor, and after a
// while lifts a landed bill back up to fall again. The draw reads the same
// buffers, so nothing goes back and forth between the CPU and the GPU: the
// cost is about the same for 500 bills or 20,000.
//
// On three's WebGL2 backend the same compute pass runs as a vertex pass with
// transform feedback; it works, but with fewer bills.

import * as THREE from 'three/webgpu';
import {
  Fn, If, instancedArray, instanceIndex, uniform, vec2, vec3, float, hash, sin, cos, sqrt,
  rotate, positionLocal, texture, uv, frontFacing, PI2, PI, floor as tslFloor,
} from 'three/tsl';

const BILL_W = 0.156 * 1.15; // a real bill is 15.6 x 6.6 cm; a little bigger reads better in the headset
const BILL_H = 0.066 * 1.15;

export function createMoneyRain({ count, billTexture, center = new THREE.Vector3(), radius = 2.2, top = 3.4, floorY = 0 }) {
  const pos = instancedArray(count, 'vec3');
  const spin = instancedArray(count, 'vec4'); // tumble angles xyz, w = this bill's random 0..1
  const state = instancedArray(count, 'vec2'); // x = time it landed, or -1 while falling

  const uTime = uniform(0);
  const uDt = uniform(0);
  const uFloor = uniform(floorY);
  const uTop = uniform(top);
  const uRadius = uniform(radius);
  const uCenter = uniform(center.clone());
  const uRespawn = uniform(1); // 1: landed bills go back up after a while; 0: the pile stays
  const uSpeed = uniform(1);

  // A spot over the floor disc for bill i, from a seed that changes each respawn.
  const spot = (i, seed) => {
    const a = hash(i.add(seed)).mul(PI2);
    const r = sqrt(hash(i.add(seed).add(7919))).mul(uRadius);
    return vec2(cos(a).mul(r), sin(a).mul(r)).add(uCenter.xz);
  };

  const init = Fn(() => {
    const i = instanceIndex;
    const p = pos.element(i);
    const s = spin.element(i);
    const st = state.element(i);
    const xz = spot(i, float(0));
    // Spread over 9 m of height, so the first bills land in a few seconds and
    // the rest keep coming for about twenty.
    p.assign(vec3(xz.x, uTop.add(hash(i.add(104729)).mul(9)), xz.y));
    s.assign(vec3(hash(i.add(3)).mul(PI2), hash(i.add(5)).mul(PI2), hash(i.add(11)).mul(PI2)).xyzz);
    s.w.assign(hash(i.add(15485863)));
    st.assign(vec2(-1, 0));
  })().compute(count);

  const update = Fn(() => {
    const i = instanceIndex;
    const p = pos.element(i);
    const s = spin.element(i);
    const st = state.element(i);
    const r = s.w;
    const dt = uDt.mul(uSpeed);

    If(st.x.lessThan(0), () => {
      // Falling: sway on two slow sines, sink at 0.45 to 0.8 m/s, tumble.
      const t = uTime.mul(r.mul(0.6).add(0.7)).add(r.mul(50));
      const sway = vec3(sin(t.mul(2.3)).mul(0.45), r.mul(0.35).add(0.45).negate(), cos(t.mul(1.9)).mul(0.45));
      p.addAssign(sway.mul(dt));
      s.xyz.addAssign(vec3(r.mul(2).add(1.7), 0.9, float(2.3).sub(r)).mul(dt).mul(2));
      If(p.y.lessThanEqual(uFloor), () => {
        // Landed: lie flat, slightly stacked so they don't flicker into each other.
        p.y.assign(uFloor.add(0.002).add(r.mul(0.004)));
        s.x.assign(PI.mul(-0.5));
        s.z.assign(0);
        st.x.assign(uTime);
      });
    }).Else(() => {
      If(uRespawn.greaterThan(0.5).and(uTime.sub(st.x).greaterThan(r.mul(8).add(10))), () => {
        const xz = spot(i, tslFloor(uTime));
        p.assign(vec3(xz.x, uTop.add(hash(i.add(tslFloor(uTime)).add(31)).mul(2)), xz.y));
        st.x.assign(-1);
      });
    });
  })().compute(count);

  // The bill: a flat card with the photo of a real $100 on both faces (the
  // picture's top half is its front, the bottom half its back).
  const geo = new THREE.PlaneGeometry(BILL_W, BILL_H);
  const material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  const front = texture(billTexture, vec2(uv().x, uv().y.mul(0.5).add(0.5)));
  const back = texture(billTexture, vec2(float(1).sub(uv().x), uv().y.mul(0.5)));
  material.colorNode = frontFacing.select(front, back);
  material.positionNode = Fn(() => {
    const s = spin.toAttribute();
    const p = pos.toAttribute();
    return rotate(positionLocal, s.xyz).add(p);
  })();

  const mesh = new THREE.InstancedMesh(geo, material, count);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.name = 'money-rain';

  let started = false;
  return {
    mesh,
    count,
    get raining() { return started; },
    async start(renderer) {
      if (started) return;
      await renderer.computeAsync(init);
      started = true;
      mesh.visible = true;
    },
    setPile(keep) { uRespawn.value = keep ? 0 : 1; },
    // Where it rains: the middle of the floor disc and the height bills start from.
    place(c, topY) {
      uCenter.value.copy(c);
      uFloor.value = c.y;
      if (topY !== undefined) uTop.value = topY;
    },
    // Gone until the next start, which begins a new shower.
    stop() { started = false; mesh.visible = false; },
    update(renderer, time, dt) {
      if (!started) return;
      uTime.value = time;
      uDt.value = Math.min(dt, 0.05);
      renderer.compute(update);
    },
  };
}
