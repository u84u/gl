import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { cpus } from "node:os";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright";

const { values: args } = parseArgs({
  options: {
    gpu: { type: "string", default: "both" },
    count: { type: "string", default: "1000000" },
    channel: { type: "string", default: "chrome" },
    target: { type: "string", default: "10" },
  },
});
const count = Number(args.count);
const target = Number(args.target);
const root = dirname(fileURLToPath(import.meta.url));

const GPUS = {
  low: { powerPreference: "low-power", flags: ["--force_low_power_gpu", "--use-webgpu-power-preference=force-low-power"] },
  high: { powerPreference: "high-performance", flags: ["--force_high_performance_gpu", "--use-webgpu-power-preference=force-high-performance"] },
};
const COMMON_FLAGS = [
  "--disable-frame-rate-limit",
  "--disable-gpu-vsync",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--enable-webgpu-developer-features",
  "--start-maximized",
];
const MIME = { ".html": "text/html", ".js": "text/javascript" };

const server = createServer((request, response) => {
  const path = normalize(join(root, request.url === "/" ? "index.html" : request.url.split("?")[0]));
  const type = MIME[extname(path)];
  if (!path.startsWith(root + sep) || !type) return void response.writeHead(404).end();
  try {
    // Cross-origin isolation gives performance.now() its finest resolution.
    response.writeHead(200, {
      "Content-Type": type,
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    }).end(readFileSync(path));
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/`;

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}
const ms = (value) => (value === null ? "-" : value.toFixed(2)).padStart(9);

async function runGpu(name) {
  const { powerPreference, flags } = GPUS[name];
  const browser = await chromium.launch({ channel: args.channel, headless: false, args: [...COMMON_FLAGS, ...flags] });
  try {
    const withPage = async (task) => {
      const page = await browser.newPage({ viewport: null });
      try {
        await page.goto(url);
        await page.waitForFunction(() => window.bench);
        return await task(page);
      } finally {
        await page.close();
      }
    };
    const renderer = await withPage((page) => page.evaluate(() => window.bench.webglRenderer()));
    const pixels = await withPage((page) => page.evaluate(([n, o]) => window.bench.verify(n, o), [count, { powerPreference }]));
    const cases = {};
    for (const backend of ["canvas2d", "canvas2d-cpu", "webgl2", "webgpu"]) {
      const raw = await withPage((page) => page.evaluate(([b, o]) => window.bench.measure(b, o), [backend, { count, powerPreference }]));
      cases[backend] = {
        frames: raw.intervals.length,
        median: percentile(raw.intervals, 0.5),
        p95: percentile(raw.intervals, 0.95),
        drainedMean: raw.drainedMean,
        jsMedian: percentile(raw.js, 0.5),
        gpuMedian: percentile(raw.gpu, 0.5),
        ...(raw.adapter ? { adapter: raw.adapter } : {}),
      };
    }
    return { gpu: name, renderer, browser: browser.version(), pixels, cases };
  } finally {
    await browser.close();
  }
}

const results = [];
try {
  for (const name of args.gpu === "both" ? ["low", "high"] : [args.gpu]) results.push(await runGpu(name));
} finally {
  server.close();
}

let passed = true;
for (const { gpu, renderer, pixels, cases } of results) {
  const baseline = Math.min(cases["canvas2d"].drainedMean, cases["canvas2d-cpu"].drainedMean);
  console.log(`\n${gpu.toUpperCase()}  ${renderer}\n        WebGPU adapter: ${cases["webgpu"].adapter}`);
  console.log(`${"".padEnd(14)}${["median", "p95", "mean*", "JS", "GPU"].map((h) => h.padStart(9)).join("")}   frames  speedup  pixels differing`);
  for (const [backend, c] of Object.entries(cases)) {
    const speedup = baseline / c.drainedMean;
    const isGpu = !backend.startsWith("canvas2d");
    if (isGpu && speedup < target) passed = false;
    const diff = pixels[backend] ? `${pixels[backend].differentPercent.toFixed(3)}%` : "reference";
    console.log(`${backend.padEnd(14)}${[c.median, c.p95, c.drainedMean, c.jsMedian, c.gpuMedian].map(ms).join("")}${String(c.frames).padStart(9)}${`${speedup.toFixed(1)}x`.padStart(9)}  ${diff}`);
  }
}
console.log(`\n${count.toLocaleString("en")} rectangles. Times in ms. *mean includes waiting for the GPU to finish; speedup uses it, against the faster Canvas 2D mode.`);
console.log(`Gate (${target}x on every GPU and backend): ${passed ? "PASS" : "MISS"}`);

const date = new Date().toISOString();
mkdirSync(join(root, "results"), { recursive: true });
const file = join(root, "results", `${date.replace(/[:.]/g, "-")}.json`);
writeFileSync(file, `${JSON.stringify({ date, count, cpu: cpus()[0]?.model.trim(), results }, null, 2)}\n`);
console.log(`Saved ${file}`);
