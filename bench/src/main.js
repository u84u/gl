import { createCanvas2D } from "./canvas2d.js";
import { BACKGROUND, HEIGHT, WIDTH, createScene } from "./scene.js";
import { createWebGL2 } from "./webgl2.js";
import { createWebGPU } from "./webgpu.js";

const BACKENDS = {
  "canvas2d": (canvas, scene) => createCanvas2D(canvas, scene),
  "canvas2d-cpu": (canvas, scene) => createCanvas2D(canvas, scene, { cpu: true }),
  "webgl2": (canvas, scene) => createWebGL2(canvas, scene),
  "webgpu": (canvas, scene, options) => createWebGPU(canvas, scene, options),
};

function addCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  document.body.replaceChildren(canvas);
  return canvas;
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/**
 * Renders continuously and records the time between frames. The browser runs
 * without a frame-rate cap, so the interval covers JS, raster and GPU work.
 * `drainedMean` also waits for the GPU to finish everything that was queued,
 * so work cannot hide in the queue.
 */
async function measure(backend, { count, warmup = 5, minFrames = 10, targetMs = 2000, ...options }) {
  const renderer = await BACKENDS[backend](addCanvas(), createScene(count), options);
  let frame = 0;
  const draw = () => renderer.render(frame++ / 60);
  for (let i = 0; i < warmup; i++) {
    await nextFrame();
    draw();
    await renderer.throttle?.();
  }
  await renderer.finish();
  const warmupGpuTimes = renderer.gpuTimes().length;

  const intervals = [];
  const js = [];
  await nextFrame();
  const start = performance.now();
  let last = start;
  while (intervals.length < minFrames || last - start < targetMs) {
    const before = performance.now();
    draw();
    js.push(performance.now() - before);
    await renderer.throttle?.();
    await nextFrame();
    const now = performance.now();
    intervals.push(now - last);
    last = now;
  }
  await renderer.finish();
  const drainedMean = (performance.now() - start) / intervals.length;
  return { intervals, js, gpu: renderer.gpuTimes().slice(warmupGpuTimes), drainedMean, adapter: renderer.gpu ?? null };
}

/** Draws one fixed moment and returns its pixels, to prove the backends agree. */
async function capture(backend, count, options) {
  const canvas = addCanvas();
  const renderer = await BACKENDS[backend](canvas, createScene(count), options);
  await nextFrame();
  renderer.render(1.25);
  const copy = new OffscreenCanvas(WIDTH, HEIGHT).getContext("2d", { willReadFrequently: true });
  copy.drawImage(canvas, 0, 0);
  await renderer.finish();
  return copy.getImageData(0, 0, WIDTH, HEIGHT).data;
}

async function verify(count, options) {
  const expected = await capture("canvas2d-cpu", count, options);
  const result = {};
  for (const backend of ["canvas2d", "webgl2", "webgpu"]) {
    const actual = await capture(backend, count, options);
    let different = 0;
    let drawn = 0;
    for (let i = 0; i < expected.length; i += 4) {
      if (actual[i] !== BACKGROUND[0] || actual[i + 1] !== BACKGROUND[1]) drawn++;
      if (Math.abs(actual[i] - expected[i]) > 2 || Math.abs(actual[i + 1] - expected[i + 1]) > 2 || Math.abs(actual[i + 2] - expected[i + 2]) > 2) different++;
    }
    result[backend] = { differentPercent: (different / (WIDTH * HEIGHT)) * 100, drawnPercent: (drawn / (WIDTH * HEIGHT)) * 100 };
  }
  return result;
}

function webglRenderer() {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
}

window.bench = { measure, verify, webglRenderer };
