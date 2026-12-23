import { BACKGROUND, HEIGHT, STRIDE, WIDTH } from "./scene.js";

const SHADER = `
struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) color: vec4<f32>,
}
@group(0) @binding(0) var<uniform> time: f32;

@vertex
fn vertex_main(
  @location(0) corner: vec2<f32>,
  @location(1) path: vec4<f32>,
  @location(2) timing: vec2<f32>,
  @location(3) size: vec2<f32>,
  @location(4) color: vec4<f32>,
) -> VertexOutput {
  let t = 1.0 - abs(2.0 * fract((time - timing.x) / timing.y) - 1.0);
  let pixel = floor(mix(path.xy, path.zw, t)) + corner * size;
  let ndc = pixel / vec2<f32>(${WIDTH}.0, ${HEIGHT}.0) * 2.0 - 1.0;
  return VertexOutput(vec4<f32>(ndc.x, -ndc.y, 0.0, 1.0), color);
}

@fragment
fn fragment_main(@location(0) color: vec4<f32>) -> @location(0) vec4<f32> {
  return color;
}`;

export async function createWebGPU(canvas, scene, { powerPreference } = {}) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference });
  if (!adapter) throw new Error("WebGPU is unavailable");
  const canTime = adapter.features.has("timestamp-query");
  const device = await adapter.requestDevice({ requiredFeatures: canTime ? ["timestamp-query"] : [] });
  const errors = [];
  device.addEventListener("uncapturederror", (event) => errors.push(event.error.message));

  const context = canvas.getContext("webgpu");
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: "opaque" });

  const module = device.createShaderModule({ code: SHADER });
  const pipeline = await device.createRenderPipelineAsync({
    layout: "auto",
    vertex: {
      module,
      buffers: [
        { arrayStride: 8, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }] },
        {
          arrayStride: STRIDE,
          stepMode: "instance",
          attributes: [
            { shaderLocation: 1, offset: 0, format: "float32x4" },
            { shaderLocation: 2, offset: 16, format: "float32x2" },
            { shaderLocation: 3, offset: 24, format: "float32x2" },
            { shaderLocation: 4, offset: 32, format: "unorm8x4" },
          ],
        },
      ],
    },
    fragment: { module, targets: [{ format }] },
    primitive: { topology: "triangle-strip" },
  });

  function upload(data, usage) {
    const buffer = device.createBuffer({ size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }
  const corners = upload(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), GPUBufferUsage.VERTEX);
  const instances = upload(scene.buffer, GPUBufferUsage.VERTEX);
  const uniform = upload(new Float32Array(4), GPUBufferUsage.UNIFORM);
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: uniform } }],
  });

  const times = [];
  const submitted = [];
  const querySet = canTime ? device.createQuerySet({ type: "timestamp", count: 2 }) : null;
  const resolved = canTime
    ? device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC })
    : null;
  const free = canTime
    ? Array.from({ length: 4 }, () => device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }))
    : [];
  const clearValue = { r: BACKGROUND[0] / 255, g: BACKGROUND[1] / 255, b: BACKGROUND[2] / 255, a: 1 };
  const { vendor, architecture, description } = adapter.info;

  return {
    gpu: [vendor, architecture, description].filter(Boolean).join(" "),
    render(time) {
      device.queue.writeBuffer(uniform, 0, new Float32Array([time]));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{ view: context.getCurrentTexture().createView(), clearValue, loadOp: "clear", storeOp: "store" }],
        ...(querySet ? { timestampWrites: { querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {}),
      });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.setVertexBuffer(0, corners);
      pass.setVertexBuffer(1, instances);
      pass.draw(4, scene.count);
      pass.end();
      const readback = free.pop();
      if (readback) {
        encoder.resolveQuerySet(querySet, 0, 2, resolved, 0);
        encoder.copyBufferToBuffer(resolved, 0, readback, 0, 16);
      }
      device.queue.submit([encoder.finish()]);
      submitted.push(device.queue.onSubmittedWorkDone());
      readback?.mapAsync(GPUMapMode.READ).then(() => {
        const [begin, end] = new BigInt64Array(readback.getMappedRange());
        if (end > begin) times.push(Number(end - begin) / 1e6);
        readback.unmap();
        free.push(readback);
      });
    },
    // Same limit as WebGL2: at most two frames in flight.
    async throttle() {
      while (submitted.length > 2) await submitted.shift();
    },
    async finish() {
      await device.queue.onSubmittedWorkDone();
      if (errors.length > 0) throw new Error(`WebGPU: ${errors[0]}`);
    },
    gpuTimes: () => times,
  };
}
