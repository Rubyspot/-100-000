// What three r187 still lacks for a headset session on WebGPU. Nothing here
// touches WebGL2, nor what a flat page shows.
export function completeWebGPUSessions(renderer) {
  const { backend } = renderer;
  if (backend.isWebGPUBackend !== true) return;
  shareEyes(backend.bindingUtils);
  if (!('setStencilReference' in GPURenderBundleEncoder.prototype)) stencilInBundles(backend);
}

// With two eyes the camera's matrices are lists in buffers of their own. Three
// gives one group of them to every shader that reads the same lists, but open
// only to the stages (vertex or fragment) of the shader it was made for, so
// another one can fail and its object stays invisible. Here a shared buffer is
// open to all stages, as three has it for its other uniforms.
function shareEyes(bindingUtils) {
  const { createBindingsLayout } = bindingUtils, { VERTEX, FRAGMENT, COMPUTE } = GPUShaderStage;
  bindingUtils.createBindingsLayout = function (group) {
    for (const binding of group.bindings) {
      if (binding.isUniformBuffer && binding.groupNode?.shared) binding.setVisibility(VERTEX | FRAGMENT | COMPUTE);
    }
    return createBindingsLayout.call(this, group);
  };
}

// The stencil. Three records what each eye sees in a render bundle and plays
// it in that eye's pass. A bundle can't set the stencil reference, in WebGPU
// only the pass can; three tries all the same, and the first masked thing (the
// portal is a stencil mask) ends every frame with an error. Here a bundle ends
// where the reference changes, and the pass sets it before it plays the next
// piece. It stays one pass an eye.
function stencilInBundles(backend) {
  const { beginRender, draw, _finishArrayCameraBundleEncoders: finish } = backend;
  const { beginRenderPass } = GPUCommandEncoder.prototype, { executeBundles } = GPURenderPassEncoder.prototype;

  // On this frame's own encoder and passes, in place of WebGPU's methods.
  function play(bundles) {
    if (!Array.isArray(bundles[0])) return executeBundles.call(this, bundles);
    for (const piece of bundles[0]) {
      this.setStencilReference(piece.ref);
      executeBundles.call(this, [piece.bundle]);
    }
  }
  function begin(descriptor) {
    const pass = beginRenderPass.call(this, descriptor);
    pass.executeBundles = play;
    return pass;
  }

  backend.beginRender = function (context) {
    beginRender.call(this, context);
    const data = this.get(context);
    if (data.bundleEncoders === undefined) return; // not a session's picture
    data.encoder.beginRenderPass = begin;
    data.pieces = []; // { ref, bundles: one for each eye }
    data.drawn = false;
  };

  backend.draw = function (renderObject, info) {
    const { context, material } = renderObject, data = this.get(context);
    if (data.bundleEncoders !== undefined) {
      if (context.stencil === true && material.stencilWrite === true && data.currentStencilRef !== material.stencilRef) {
        if (data.drawn) {
          data.pieces.push({ ref: data.currentStencilRef, bundles: finish.call(this, data) });
          this._createArrayCameraBundleEncoders(context, data);
          data.drawn = false;
        }
        data.currentStencilRef = material.stencilRef;
      }
      data.drawn = true;
    }
    draw.call(this, renderObject, info);
  };

  // For each eye the list of its pieces, where three has one bundle.
  backend._finishArrayCameraBundleEncoders = function (data) {
    const eyes = finish.call(this, data).map((bundle, i) => [
      ...data.pieces.map((piece) => ({ ref: piece.ref, bundle: piece.bundles[i] })),
      { ref: data.currentStencilRef, bundle },
    ]);
    data.pieces = [];
    data.drawn = false;
    return eyes;
  };
}
