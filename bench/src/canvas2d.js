import { BACKGROUND, HEIGHT, PALETTE, WIDTH } from "./scene.js";

const css = ([r, g, b]) => `rgb(${r} ${g} ${b})`;

export function createCanvas2D(canvas, scene, { cpu = false } = {}) {
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: cpu });
  const { count, perColor, f32 } = scene;
  return {
    render(time) {
      ctx.fillStyle = css(BACKGROUND);
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      for (let c = 0; c < PALETTE.length; c++) {
        ctx.fillStyle = css(PALETTE[c]);
        const end = Math.min((c + 1) * perColor, count);
        for (let i = c * perColor; i < end; i++) {
          const o = i * 9;
          const phase = (time - f32[o + 4]) / f32[o + 5];
          const t = 1 - Math.abs(2 * (phase - Math.floor(phase)) - 1);
          const x = f32[o] + (f32[o + 2] - f32[o]) * t;
          const y = f32[o + 1] + (f32[o + 3] - f32[o + 1]) * t;
          ctx.fillRect(Math.floor(x), Math.floor(y), f32[o + 6], f32[o + 7]);
        }
      }
    },
    // Reading this canvas directly would make Chrome move it to the CPU after
    // two reads, so sync through a throwaway canvas instead.
    async finish() {
      const probe = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
      probe.drawImage(canvas, 0, 0, 1, 1);
      probe.getImageData(0, 0, 1, 1);
    },
    gpuTimes: () => [],
  };
}
