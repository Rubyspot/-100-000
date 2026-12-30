// Jane's scan on her jetski. Spark is made for scans that stand still: in a
// headset it moves a scan only after the picture is drawn, so at speed she
// trailed her jetski and jumped back and forth, and in the one pass for both
// eyes (vendor/three.module.js, MULTIVIEW) both got the same view of her.
// Here the scan lives in a world of its own, where it never moves; the picture
// is taken from where each eye is as seen from her jetski, this very frame.
// Spark works on it again only when she is seen from another side.
import * as THREE from 'three';

const TURN = Math.cos(0.03); // sorted again after this much of a turn, seen from her (1.7 degrees)
const NEARER = 0.06;         // or when this much nearer or farther

export function createScan({ renderer, SparkRenderer, rider, options = {} }) {
  const spark = new SparkRenderer({ renderer, ...options });
  spark.autoUpdate = false;
  const own = new THREE.Scene();
  own.add(rider.mesh); // keeps its place: her stand is at the middle of this world
  own.updateMatrixWorld(true);

  const eyes = { scanQuat: { value: [new THREE.Quaternion(), new THREE.Quaternion()] }, scanPos: { value: [new THREE.Vector3(), new THREE.Vector3()] }, scanBasis: { value: [new THREE.Matrix3(), new THREE.Matrix3()] } };
  const names = { renderToViewQuat: ['vec4', 'scanQuat'], renderToViewPos: ['vec3', 'scanPos'], renderToViewBasis: ['mat3', 'scanBasis'] };
  let code = spark.material.vertexShader;
  for (const [name, [type, each]] of Object.entries(names)) {
    code = code.replace(`uniform ${type} ${name};`, `#ifdef MULTIVIEW\nuniform ${type} ${each}[2];\n#define ${name} ${each}[gl_ViewID_OVR]\n#else\nuniform ${type} ${name};\n#endif`);
  }
  spark.material.vertexShader = code;
  Object.assign(spark.material.uniforms, eyes);

  const inv = new THREE.Matrix4(), m = new THREE.Matrix4(), unit = new THREE.Vector3();
  const seen = { viewport: undefined, near: 0.1, far: 1000, matrixWorld: new THREE.Matrix4() };
  const base = spark.onBeforeRender;
  spark.onBeforeRender = function (r, scene, camera) {
    inv.copy(rider.stand.matrixWorld).invert();
    seen.viewport = camera.viewport; seen.near = camera.near; seen.far = camera.far;
    seen.matrixWorld.multiplyMatrices(inv, camera.matrixWorld);
    base.call(spark, r, scene, seen);
    for (let i = 0; i < 2; i++) {
      const eye = camera.isArrayCamera && camera.cameras[i] ? camera.cameras[i] : camera;
      m.copy(eye.matrixWorld).invert().multiply(rider.stand.matrixWorld);
      if (!spark.display.extSplats) m.multiply(inv.makeTranslation(spark.display.viewOrigin));
      m.decompose(eyes.scanPos.value[i], eyes.scanQuat.value[i], unit);
      eyes.scanBasis.value[i].setFromMatrix4(m);
    }
  };

  const eye = new THREE.PerspectiveCamera(), at = new THREE.Vector3(), was = new THREE.Vector3();
  let busy = false, far = 0, remade = 0;
  // Every frame, once her jetski is placed.
  function update(camera) {
    if (busy) return;
    rider.stand.updateWorldMatrix(true, false);
    m.copy(rider.stand.matrixWorld).invert().multiply((renderer.xr.isPresenting ? renderer.xr.getCamera() : camera).matrixWorld);
    const d = at.setFromMatrixPosition(m).length();
    if (spark.activeSplats > 0 && Math.abs(d / far - 1) < NEARER && at.dot(was) > TURN * d * far) return;
    was.copy(at); far = d; busy = true; remade++;
    m.decompose(eye.position, eye.quaternion, eye.scale); eye.scale.setScalar(1);
    eye.updateMatrixWorld();
    // After this picture, so that it isn't late.
    setTimeout(() => spark.update({ scene: own, camera: eye }).catch(() => {}).finally(() => { busy = false; }), 1);
  }
  return { spark, update, get remade() { return remade; } };
}
