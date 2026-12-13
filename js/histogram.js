// Dibuja el histograma de luminancia: áreas para las entradas, líneas para lo que se ve en el render.

import { BINS } from "./stats.js";

const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();

// fills y lines: [{ h, sd, name, c }], donde c es el nombre de una variable de color de CSS
export function drawHistogram(canvas, legend, fills, lines) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = canvas.clientWidth, ch = canvas.clientHeight;
  if (!cw) return;
  canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
  const x = canvas.getContext("2d");
  x.setTransform(dpr, 0, 0, dpr, 0, 0);
  x.clearRect(0, 0, cw, ch);

  const padB = 18, padT = 6, plotH = ch - padB - padT;
  let max = 0;
  for (const s of [...fills, ...lines]) for (const v of s.h) max = Math.max(max, v);
  max = max || 1;
  const X = (b) => (b + 0.5) / BINS * cw;
  const Y = (v) => padT + plotH - (v / max) * plotH;
  const muted = css("--muted");

  // Grilla
  x.strokeStyle = css("--line"); x.lineWidth = 1;
  for (let g = 1; g <= 3; g++) {
    const yy = Math.round(padT + plotH * g / 4) + 0.5;
    x.beginPath(); x.moveTo(0, yy); x.lineTo(cw, yy); x.stroke();
  }
  x.strokeStyle = muted;
  x.beginPath(); x.moveTo(0, padT + plotH + 0.5); x.lineTo(cw, padT + plotH + 0.5); x.stroke();

  // Entradas: áreas
  for (const f of fills) {
    x.beginPath(); x.moveTo(X(0), Y(0));
    for (let b = 0; b < BINS; b++) x.lineTo(X(b), Y(f.h[b]));
    x.lineTo(X(BINS - 1), Y(0)); x.closePath();
    x.globalAlpha = 0.28; x.fillStyle = css(f.c); x.fill(); x.globalAlpha = 1;
  }
  // Render: líneas
  for (const o of lines) {
    x.strokeStyle = css(o.c); x.lineWidth = 2; x.lineJoin = "round";
    x.beginPath();
    for (let b = 0; b < BINS; b++) { const px = X(b), py = Y(o.h[b]); b ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.stroke();
  }

  x.fillStyle = muted; x.font = `11px ${css("--f-mono") || "monospace"}`; x.textBaseline = "bottom";
  x.textAlign = "left"; x.fillText("oscuro", 0, ch);
  x.textAlign = "right"; x.fillText("claro", cw, ch);

  legend.innerHTML = fills.map((f) => `<li><i class="fill" style="--c:var(${f.c})"></i>${f.name} <span class="num">σ ${f.sd.toFixed(1)}</span></li>`)
    .concat(lines.map((o) => `<li><i style="--c:var(${o.c})"></i>${o.name} <span class="num">σ ${o.sd.toFixed(1)}</span></li>`))
    .join("");
}
