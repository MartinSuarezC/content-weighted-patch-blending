// WebGL2: compila los shaders, sube las texturas y dibuja un triángulo que cubre cada panel.

import { VS, FS_BLEND } from "./blend-shader.js";
import { FS_MIX } from "./mix-shader.js?v=5";
import { LUTN } from "./stats.js";

const BLEND_UNIFORMS = ["uInput", "uGauss", "uLut", "uMode", "uView", "uZoom", "uOffset", "uGrid", "uShowGrid",
  "uMean", "uEig", "uCenter", "uLo", "uHi", "uSeed"];
const MIX_UNIFORMS = ["uTA", "uTB", "uLA", "uLB", "uView", "uZoom", "uOffset", "uGrid", "uShowGrid", "uEig", "uCenter",
  "uLoA", "uHiA", "uLoB", "uHiB", "uSeed", "uP", "uSharp", "uGradient", "uMethod"];

export class Renderer {
  constructor(canvas) {
    this.gl = canvas.getContext("webgl2", { antialias: false, preserveDrawingBuffer: true });
    this.tex = {};
  }

  init() {
    const gl = this.gl;
    this.blend = this.#link(FS_BLEND, BLEND_UNIFORMS);
    gl.useProgram(this.blend.prog);
    gl.uniform1i(this.blend.u.uInput, 0); gl.uniform1i(this.blend.u.uGauss, 1); gl.uniform1i(this.blend.u.uLut, 2);

    this.mix = this.#link(FS_MIX, MIX_UNIFORMS);
    gl.useProgram(this.mix.prog);
    gl.uniform1i(this.mix.u.uTA, 3); gl.uniform1i(this.mix.u.uTB, 4); gl.uniform1i(this.mix.u.uLA, 5); gl.uniform1i(this.mix.u.uLB, 6);

    // Un solo triángulo que tapa toda la pantalla
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  #compile(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  #link(fs, names) {
    const gl = this.gl, prog = gl.createProgram();
    gl.attachShader(prog, this.#compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, this.#compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const u = {};
    for (const n of names) u[n] = gl.getUniformLocation(prog, n);
    return { prog, u };
  }

  // Sube una textura RGBA8. Las de imagen repiten y tienen mipmaps; las LUT no.
  #upload(name, data, w, h, isImage) {
    const gl = this.gl;
    if (this.tex[name]) gl.deleteTexture(this.tex[name]);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    // Las muestras incluidas no son periódicas: reflejarlas evita saltos de color
    // en sus bordes sin cambiar la entrada ni las comparaciones entre métodos.
    const wrap = isImage ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, isImage ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (isImage) gl.generateMipmap(gl.TEXTURE_2D);
    this.tex[name] = t;
  }

  setInput(px, w, h) { this.#upload("input", px, w, h, true); }

  setGauss(stats, w, h) {
    this.#upload("T", stats.T, w, h, true);
    this.#upload("lut", stats.lut, LUTN, 1, false);
  }

  setPair(ga, wa, ha, gb, wb, hb) {
    this.#upload("TA", ga.T, wa, ha, true);
    this.#upload("TB", gb.T, wb, hb, true);
    this.#upload("LA", ga.lut, LUTN, 1, false);
    this.#upload("LB", gb.lut, LUTN, 1, false);
  }

  #bind(unit, name) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
  }

  #common(u, v) {
    const gl = this.gl;
    gl.uniform1f(u.uZoom, v.zoom);
    gl.uniform2f(u.uOffset, v.offset[0], v.offset[1]);
    gl.uniform1f(u.uGrid, v.grid);
    gl.uniform1f(u.uShowGrid, v.showGrid ? 1 : 0);
    gl.uniform2f(u.uSeed, v.seed[0], v.seed[1]);
  }

  // panels: [{ mode, r: [x, y, ancho, alto] }]
  drawBlend(v, stats, panels) {
    const gl = this.gl, { prog, u } = this.blend;
    gl.useProgram(prog);
    this.#bind(0, "input"); this.#bind(1, "T"); this.#bind(2, "lut");
    this.#common(u, v);
    gl.uniform3fv(u.uMean, stats.mean);
    gl.uniformMatrix3fv(u.uEig, false, stats.eigCols);
    gl.uniform3fv(u.uCenter, stats.center);
    gl.uniform3fv(u.uLo, stats.lo);
    gl.uniform3fv(u.uHi, stats.hi);
    gl.enable(gl.SCISSOR_TEST);
    for (const p of panels) {
      const [x, y, w, h] = p.r;
      gl.viewport(x, y, w, h); gl.scissor(x, y, w, h);
      gl.uniform1i(u.uMode, p.mode);
      gl.uniform4f(u.uView, x, y, w, h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  drawMix(v, pair, mix, W, H) {
    const gl = this.gl, { prog, u } = this.mix;
    gl.useProgram(prog);
    this.#bind(3, "TA"); this.#bind(4, "TB"); this.#bind(5, "LA"); this.#bind(6, "LB");
    this.#common(u, v);
    gl.uniformMatrix3fv(u.uEig, false, pair.eigCols);
    gl.uniform3fv(u.uCenter, pair.center);
    gl.uniform3fv(u.uLoA, pair.ga.lo); gl.uniform3fv(u.uHiA, pair.ga.hi);
    gl.uniform3fv(u.uLoB, pair.gb.lo); gl.uniform3fv(u.uHiB, pair.gb.hi);
    gl.uniform1f(u.uP, mix.p);
    gl.uniform1f(u.uSharp, mix.sharp);
    gl.uniform1f(u.uGradient, mix.gradient ? 1 : 0);
    gl.uniform1i(u.uMethod, mix.method);
    gl.viewport(0, 0, W, H);
    gl.uniform4f(u.uView, 0, 0, W, H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  read(x, y, w, h) {
    const buf = new Uint8Array(w * h * 4);
    this.gl.readPixels(x, y, w, h, this.gl.RGBA, this.gl.UNSIGNED_BYTE, buf);
    return buf;
  }
}
