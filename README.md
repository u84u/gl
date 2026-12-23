# gl

A statically-typed shading language, and the GPU-rendered UI work being built on it.

| Folder | What it is | Status |
|--------|------------|--------|
| [`packages/gl`](packages/gl) | `@u84u/gl`: compiles `gl` to GLSL 4.50, GLSL ES 3.00 and WGSL | Published |
| `packages/renderer` | Batched WebGPU/WebGL2 renderer | Placeholder |
| `packages/glx` | JSX UI framework on the renderer (working title) | Placeholder |
| [`bench`](bench) | Canvas 2D, WebGPU and WebGL2 rendering benchmark | In progress |

## Development

Requires **Node.js 22.12.0 or newer**. Run these from the repository root:

```bash
npm ci                      # install every workspace
npm run install:browsers    # once: Playwright Chromium for render tests
npm run typecheck
npm test
npm run build
npm run test:package        # pack, install and smoke-test @u84u/gl
```

Add `-w @u84u/gl` to run a script in one package, for example `npm run test:render -w @u84u/gl`.

## License

MIT
