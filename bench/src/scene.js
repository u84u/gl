export const WIDTH = 1920;
export const HEIGHT = 1080;
export const SIZE = 4;

/** Bytes per rectangle: start.xy, end.xy, t0, duration, size.xy as f32, then rgba8. */
export const STRIDE = 36;

export const BACKGROUND = [17, 17, 17];
export const PALETTE = [
  [239, 71, 111], [255, 209, 102], [6, 214, 160], [17, 138, 178],
  [155, 93, 229], [241, 91, 181], [254, 228, 64], [0, 187, 249],
];

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Builds the same scene for every backend. Rectangles are grouped by colour so
 * Canvas 2D only changes fillStyle once per colour, and the draw order (and so
 * the final image) is identical everywhere.
 */
export function createScene(count) {
  const random = mulberry32(1);
  const buffer = new ArrayBuffer(count * STRIDE);
  const f32 = new Float32Array(buffer);
  const u8 = new Uint8Array(buffer);
  const perColor = Math.ceil(count / PALETTE.length);
  for (let i = 0; i < count; i++) {
    const o = i * 9;
    f32[o] = random() * (WIDTH - SIZE);
    f32[o + 1] = random() * (HEIGHT - SIZE);
    f32[o + 2] = random() * (WIDTH - SIZE);
    f32[o + 3] = random() * (HEIGHT - SIZE);
    f32[o + 4] = -random() * 6;
    f32[o + 5] = 2 + random() * 4;
    f32[o + 6] = SIZE;
    f32[o + 7] = SIZE;
    const color = PALETTE[Math.floor(i / perColor)];
    u8.set([color[0], color[1], color[2], 255], o * 4 + 32);
  }
  return { count, perColor, buffer, f32 };
}
