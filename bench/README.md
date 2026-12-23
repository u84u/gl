# Rendering benchmark

Draws the same 1,000,000 moving 4x4px rectangles at 1920x1080 with Canvas 2D, WebGL2 and WebGPU, and compares frame times.

```bash
npm run bench                                   # from the repository root, both GPUs, about 40s
npm run bench -- --gpu=low                      # integrated GPU only (or --gpu=high)
npm run bench -- --count=100000 --target=10
```

It opens a visible Chrome window with a temporary profile. Close other heavy apps and plug the laptop in first.

## Results

Lenovo 83F3, Core Ultra 7 255HX, Windows 11, Chrome 159, 2026-12-23. Mean frame time in ms, including waiting for the GPU to finish. Speedup is against the faster Canvas 2D mode on that GPU.

| | Intel Graphics | RTX 5060 Laptop |
|---|---|---|
| Canvas 2D (GPU mode) | 635.1 | 243.7 |
| Canvas 2D (CPU mode) | 271.2 | 268.1 |
| WebGL2 | 6.9 (39.5x) | 1.4 (168.9x) |
| WebGPU | 7.0 (39.0x) | 1.6 (153.7x) |

Raw numbers are in [`results`](results).

## How it is kept fair

- Every version draws the same seeded scene. Each run compares the final pixels; under 0.01% differ.
- Canvas 2D gets its fastest path: whole-pixel positions and one `fillStyle` change per colour.
- Canvas 2D runs in both GPU and CPU (`willReadFrequently`) modes, and the faster one is the baseline.
- The frame-rate cap is off, and at most two WebGL2 or WebGPU frames are queued at once.

## What it does not show

- **JS changing every rectangle each frame.** Here the GPU versions upload once and the vertex shader works out the motion. Rewriting all 36 MB per frame would be much slower.
- **Large or overlapping shapes.** These rectangles are tiny, so filling pixels is cheap.
- **Text, images, layout or events.**
- **Phones.** Nothing here was run on mobile hardware.
