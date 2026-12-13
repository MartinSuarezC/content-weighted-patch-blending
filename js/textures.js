// Texturas de ejemplo. Las primeras se generan con código (ruido + formas); la arena es una foto.

import { clamp } from "./stats.js";

const S = 256; // lado de las texturas generadas

/* ---------- Azar y ruido ---------- */

// Generador con semilla (mulberry32), así cada textura sale siempre igual
function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function valueNoise(R, cells) {
  const n = cells + 1, g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = R();
  return (x, y) => {
    const fx = x * cells, fy = y * cells;
    const ix = Math.min(cells - 1, Math.floor(fx)), iy = Math.min(cells - 1, Math.floor(fy));
    let tx = fx - ix, ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = g[iy * n + ix], b = g[iy * n + ix + 1], c = g[(iy + 1) * n + ix], d = g[(iy + 1) * n + ix + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
}

// Suma de octavas de ruido (fBm)
function fbm(R, octaves, base) {
  const ns = [];
  for (let o = 0; o < octaves; o++) ns.push(valueNoise(R, base << o));
  return (x, y) => {
    let s = 0, amp = 0.5, norm = 0;
    for (const f of ns) { s += f(x, y) * amp; norm += amp; amp *= 0.5; }
    return s / norm;
  };
}

// Mapa de colores por tramos: stops = [[t, [r, g, b]], ...]
function ramp(stops, t) {
  t = clamp(t, 0, 1);
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, c0] = stops[i - 1], [t1, c1] = stops[i];
      const k = (t - t0) / (t1 - t0 || 1);
      return [c0[0] + (c1[0] - c0[0]) * k, c0[1] + (c1[1] - c0[1]) * k, c0[2] + (c1[2] - c0[2]) * k];
    }
  }
  return stops[stops.length - 1][1];
}

const rgb = (c) => `rgb(${clamp(c[0] | 0, 0, 255)},${clamp(c[1] | 0, 0, 255)},${clamp(c[2] | 0, 0, 255)})`;

function newCanvas() { const c = document.createElement("canvas"); c.width = c.height = S; return c; }

function paintPixels(ctx, fn) {
  const im = ctx.createImageData(S, S), d = im.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const c = fn(x, y), i = (y * S + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
}

/* ---------- Texturas ---------- */

function gravel(seed) {
  const R = rng(seed), c = newCanvas(), x = c.getContext("2d");
  x.fillStyle = "rgb(56,52,47)"; x.fillRect(0, 0, S, S);
  const pal = [[152, 144, 132], [124, 116, 104], [178, 163, 140], [112, 98, 84], [160, 122, 92], [98, 98, 104], [136, 128, 120]];
  for (let i = 0; i < 1100; i++) {
    const r = 3 + Math.pow(R(), 2.2) * 15, px = R() * S, py = R() * S, rot = R() * Math.PI, sq = 0.6 + 0.4 * R();
    const j = (R() - 0.5) * 30, col = pal[(R() * pal.length) | 0].map((v) => v + j);
    x.fillStyle = "rgba(0,0,0,0.35)";
    x.beginPath(); x.ellipse(px + r * 0.2, py + r * 0.25, r, r * sq, rot, 0, Math.PI * 2); x.fill();
    const g = x.createRadialGradient(px - r * 0.35, py - r * 0.35, r * 0.1, px, py, r * 1.05);
    g.addColorStop(0, rgb(col.map((v) => v + 38))); g.addColorStop(0.6, rgb(col)); g.addColorStop(1, rgb(col.map((v) => v * 0.6)));
    x.fillStyle = g;
    x.beginPath(); x.ellipse(px, py, r, r * sq, rot, 0, Math.PI * 2); x.fill();
  }
  return c;
}

function grass(seed) {
  const R = rng(seed), c = newCanvas(), x = c.getContext("2d"), f = fbm(R, 5, 3);
  paintPixels(x, (i, j) => ramp([[0, [20, 34, 13]], [1, [56, 82, 30]]], (f(i / S, j / S) - 0.5) * 2 + 0.5));
  x.lineCap = "round";
  for (let i = 0; i < 9000; i++) {
    const x0 = R() * S, y0 = R() * S, len = 5 + R() * 13, ang = -Math.PI / 2 + (R() - 0.5) * 1.0, bend = (R() - 0.5) * 6;
    x.strokeStyle = `hsl(${78 + R() * 40},${35 + R() * 30}%,${16 + R() * 32}%)`;
    x.lineWidth = 0.7 + R() * 1.2;
    x.beginPath(); x.moveTo(x0, y0);
    x.quadraticCurveTo(x0 + Math.cos(ang) * len * 0.5 + bend, y0 + Math.sin(ang) * len * 0.5,
      x0 + Math.cos(ang) * len + bend * 1.5, y0 + Math.sin(ang) * len);
    x.stroke();
  }
  x.fillStyle = "rgba(214,206,120,0.7)";
  for (let i = 0; i < 260; i++) { x.beginPath(); x.arc(R() * S, R() * S, 0.6 + R() * 0.9, 0, Math.PI * 2); x.fill(); }
  return c;
}

function dirt(seed) {
  const R = rng(seed), c = newCanvas(), x = c.getContext("2d"), f = fbm(R, 6, 4), f2 = fbm(R, 3, 2);
  const st = [[0, [56, 38, 26]], [0.45, [108, 78, 54]], [0.7, [146, 110, 76]], [1, [182, 150, 112]]];
  paintPixels(x, (i, j) => {
    const v = (0.75 * f(i / S, j / S) + 0.25 * f2(i / S, j / S) - 0.5) * 2.0 + 0.5;
    let col = ramp(st, v); const r = R();
    if (r < 0.02) col = col.map((k) => k * 0.62); else if (r < 0.03) col = col.map((k) => k * 1.25);
    return col;
  });
  for (let i = 0; i < 170; i++) {
    const r = 1 + R() * 3.5, px = R() * S, py = R() * S, t = 150 + R() * 60;
    x.fillStyle = "rgba(0,0,0,0.35)"; x.beginPath(); x.ellipse(px + 0.8, py + 1, r, r * 0.75, R() * 3, 0, Math.PI * 2); x.fill();
    x.fillStyle = rgb([t, t * 0.88, t * 0.74]); x.beginPath(); x.ellipse(px, py, r, r * 0.75, R() * 3, 0, Math.PI * 2); x.fill();
  }
  return c;
}

function moss(seed) {
  const R = rng(seed), c = newCanvas(), x = c.getContext("2d"), f = fbm(R, 6, 6), g = fbm(R, 4, 16);
  const st = [[0, [24, 32, 13]], [0.35, [58, 76, 22]], [0.65, [110, 128, 34]], [0.85, [160, 170, 60]], [1, [206, 200, 110]]];
  paintPixels(x, (i, j) => ramp(st, (0.7 * f(i / S, j / S) + 0.3 * g(i / S, j / S) - 0.5) * 2.4 + 0.5));
  x.fillStyle = "rgba(226,222,130,0.5)";
  for (let i = 0; i < 1800; i++) { x.beginPath(); x.arc(R() * S, R() * S, 0.6 + R(), 0, Math.PI * 2); x.fill(); }
  return c;
}

// Estructurada a propósito: muestra dónde falla el método
function bricks(seed) {
  const R = rng(seed), c = newCanvas(), x = c.getContext("2d"), f = fbm(R, 4, 16);
  const bh = 32, bw = 64, m = 4, tints = [];
  for (let k = 0; k < 64; k++) {
    const b = 0.85 + R() * 0.3;
    tints.push([(148 + (R() - 0.5) * 40) * b, (60 + (R() - 0.5) * 24) * b, (42 + (R() - 0.5) * 18) * b]);
  }
  paintPixels(x, (i, j) => {
    const row = Math.floor(j / bh), off = (row % 2) * bw / 2, col = Math.floor((i + off) / bw);
    const lx = (i + off) % bw, ly = j % bh, n = f(i / S, j / S);
    if (lx < m || ly < m) return [186, 180, 170].map((k) => k * (0.8 + 0.35 * n));
    return tints[(row * 8 + col) % 64].map((k) => k * (0.75 + 0.5 * n));
  });
  return c;
}

export const GENERATED = [
  { name: "Grava", tag: "estocástica", make: () => gravel(7) },
  { name: "Pasto", tag: "estocástica", make: () => grass(11) },
  { name: "Tierra", tag: "estocástica", make: () => dirt(3) },
  { name: "Musgo", tag: "estocástica", make: () => moss(5) },
  { name: "Ladrillos", tag: "estructurada", make: () => bricks(9) },
];

// Fotos que se cargan de img/. Si falta alguna, la demo sigue sin ella.
export const PHOTOS = [
  { name: "Arena", tag: "foto", url: "img/arena.jpg" },
];

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${url}`));
    img.src = url;
  });
}

// Recorta el centro en cuadrado y lo achica a maxSide como mucho
export function toSquareCanvas(img, maxSide = 512) {
  const side = Math.min(img.naturalWidth, img.naturalHeight), out = Math.min(maxSide, side);
  const c = document.createElement("canvas"); c.width = c.height = out;
  c.getContext("2d").drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
  return c;
}
