import { BACKGROUND, HEIGHT, STRIDE, WIDTH } from "./scene.js";

const VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 path;
layout(location = 2) in vec2 timing;
layout(location = 3) in vec2 size;
layout(location = 4) in vec4 color;
uniform float time;
out vec4 v_color;
void main() {
  float t = 1.0 - abs(2.0 * fract((time - timing.x) / timing.y) - 1.0);
  vec2 pixel = floor(mix(path.xy, path.zw, t)) + corner * size;
  vec2 ndc = pixel / vec2(${WIDTH}.0, ${HEIGHT}.0) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
  v_color = color;
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in vec4 v_color;
out vec4 frag_color;
void main() { frag_color = v_color; }`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
  return shader;
}

export function createWebGL2(canvas, scene) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) throw new Error("WebGL2 is unavailable");
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERTEX));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const timeLocation = gl.getUniformLocation(program, "time");

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, scene.buffer, gl.STATIC_DRAW);
  const attributes = [[1, 4, gl.FLOAT, 0], [2, 2, gl.FLOAT, 16], [3, 2, gl.FLOAT, 24], [4, 4, gl.UNSIGNED_BYTE, 32]];
  for (const [location, size, type, offset] of attributes) {
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, type, type === gl.UNSIGNED_BYTE, STRIDE, offset);
    gl.vertexAttribDivisor(location, 1);
  }
  gl.viewport(0, 0, WIDTH, HEIGHT);
  gl.clearColor(BACKGROUND[0] / 255, BACKGROUND[1] / 255, BACKGROUND[2] / 255, 1);

  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const pending = [];
  const times = [];
  const fences = [];
  const nextTask = () => new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => { port1.close(); resolve(); };
    port2.postMessage(null);
  });
  function collect() {
    while (pending.length > 0 && gl.getQueryParameter(pending[0], gl.QUERY_RESULT_AVAILABLE)) {
      const query = pending.shift();
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) times.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(query);
    }
  }
  return {
    render(time) {
      const query = timer ? gl.createQuery() : null;
      if (query) gl.beginQuery(timer.TIME_ELAPSED_EXT, query);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(timeLocation, time);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, scene.count);
      if (query) {
        gl.endQuery(timer.TIME_ELAPSED_EXT);
        pending.push(query);
        collect();
      }
      fences.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
      gl.flush();
    },
    // With the frame cap off, Chrome lets WebGL queue frames without limit,
    // which makes frame intervals meaningless. Allow at most two in flight.
    async throttle() {
      while (fences.length > 2) {
        if (gl.getSyncParameter(fences[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(fences.shift());
        else await nextTask();
      }
    },
    async finish() {
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      if (gl.getError() !== gl.NO_ERROR) throw new Error("WebGL2 reported an error");
    },
    gpuTimes: () => times,
  };
}
