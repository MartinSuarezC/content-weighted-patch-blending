// Estado, controles y el bucle de dibujo.

import { LUTN, clamp, basis, colsOf, analyze, gaussianize, lumHist } from "./stats.js";
import { GENERATED, PHOTOS, loadImage, toSquareCanvas } from "./textures.js";
import { Renderer } from "./renderer.js?v=5";
import { drawHistogram } from "./histogram.js";

const MODES = [
  { name: "Tiling", c: "--m0",
    desc: "Repite la entrada tal cual. Es lo más barato, pero los bordes y la repetición se ven enseguida.",
    formula: "color = I(uv)" },
  { name: "Blend lineal", c: "--m1",
    desc: "Mezcla tres parches desplazados con pesos baricéntricos. Rompe la repetición, pero promediar baja el contraste.",
    formula: "color = Σ wᵢ · I(uv + hᵢ)" },
  { name: "Preserva varianza", c: "--m2",
    desc: "Normaliza por √Σwᵢ² para mantener la varianza. Anda con ruido gaussiano; con colores reales aparecen tonos que no estaban.",
    formula: "color = μ + Σ wᵢ (I(uv + hᵢ) − μ) / √Σ wᵢ²" },
  { name: "Preserva histograma", c: "--m3",
    desc: "Heitz & Neyret: mezcla con varianza preservada sobre la entrada gaussianizada T y vuelve con la LUT inversa. El histograma se mantiene.",
    formula: "G = ½ + Σ wᵢ (T(uv + hᵢ) − ½) / √Σ wᵢ²    →    color = T⁻¹(G)" },
];

const $ = (id) => document.getElementById(id);

const state = {
  sample: 0, view: "single", mode: 3, zoom: 4, grid: 3.464, showGrid: false, pca: true, anim: false,
  seed: [0, 0], offset: [0, 0],
  mixA: 1, mixB: 2, mixP: 0.5, mixSharp: 0.25, mixGrad: false, mixMethod: 2,
};

const canvas = $("view");
const renderer = new Renderer(canvas);
const TEX = [];          // texturas elegibles: { name, tag, canvas, url }
let builtInCount = 0;    // cuántas trae la demo; "Tu imagen" va después
let src = null;          // textura actual: { px, w, h, url }
let stats = null;        // su precómputo (analyze)
let inHist = null;
let pair = null;         // precómputo de A y B para la mezcla

/* ---------- Precómputo ---------- */

function pixelsOf(c) {
  const px = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
  return { px, w: c.width, h: c.height, N: c.width * c.height };
}

function loadSource(c) {
  const p = pixelsOf(c);
  src = { ...p, url: c.toDataURL() };
  inHist = lumHist(p.px, 1);
  renderer.setInput(p.px, p.w, p.h);
  reanalyze();
}

function reanalyze() {
  stats = analyze(src.px, src.N, state.pca);
  renderer.setGauss(stats, src.w, src.h);

  // Vista previa de T
  const tc = document.createElement("canvas"); tc.width = src.w; tc.height = src.h;
  const tctx = tc.getContext("2d"), im = tctx.createImageData(src.w, src.h);
  im.data.set(stats.T); tctx.putImageData(im, 0, 0);
  stats.tURL = tc.toDataURL();

  // La LUT inversa como tira de colores
  const lc = $("lutStrip").getContext("2d"), lim = lc.createImageData(LUTN, 1), E = stats.eigCols;
  for (let i = 0; i < LUTN; i++) {
    const d = [0, 1, 2].map((k) => stats.lo[k] + (stats.lut[i * 4 + k] / 255) * (stats.hi[k] - stats.lo[k]));
    for (let r = 0; r < 3; r++) {
      const v = stats.center[r] + E[r] * d[0] + E[3 + r] * d[1] + E[6 + r] * d[2];
      lim.data[i * 4 + r] = Math.round(255 * clamp(v, 0, 1));
    }
    lim.data[i * 4 + 3] = 255;
  }
  lc.putImageData(lim, 0, 0);
  updatePipeline();
  requestRender(true);
}

// Extensión: A y B se gaussianizan sobre la misma base de color
function reanalyzePair() {
  const A = TEX[state.mixA], B = TEX[state.mixB];
  const pa = pixelsOf(A.canvas), pb = pixelsOf(B.canvas);
  const Bs = basis([pa, pb], state.pca);
  const ga = gaussianize(pa.px, pa.N, Bs.E, Bs.center);
  const gb = gaussianize(pb.px, pb.N, Bs.E, Bs.center);
  renderer.setPair(ga, pa.w, pa.h, gb, pb.w, pb.h);
  pair = { eigCols: colsOf(Bs.E), center: Bs.center, ga, gb, A, B, histA: lumHist(pa.px, 1), histB: lumHist(pb.px, 1) };
  updatePipeline(); updateLabels(); requestRender(true);
}

/* ---------- Dibujo ---------- */

let W = 0, H = 0, raf = 0, histDirty = true, lastHist = 0, lastT = 0, outHists = [];

function panels() {
  if (state.view !== "compare") return [{ mode: state.mode, r: [0, 0, W, H] }];
  const hw = Math.floor(W / 2), hh = Math.floor(H / 2);
  return [
    { mode: 0, r: [0, hh, hw, H - hh] }, { mode: 1, r: [hw, hh, W - hw, H - hh] },
    { mode: 2, r: [0, 0, hw, hh] }, { mode: 3, r: [hw, 0, W - hw, hh] },
  ];
}

function drawAll(showGrid) {
  const v = { zoom: state.zoom, offset: state.offset, grid: state.grid, seed: state.seed, showGrid };
  if (state.view === "mix") {
    if (pair) renderer.drawMix(v, pair, { p: state.mixP, sharp: state.mixSharp, gradient: state.mixGrad, method: state.mixMethod }, W, H);
  } else {
    renderer.drawBlend(v, stats, panels());
  }
}

function frame(t) {
  raf = 0;
  if (!stats || !W) return;
  if (state.anim) {
    const dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 0;
    state.offset[0] += dt * 0.12; state.offset[1] += dt * 0.045;
    lastT = t;
  }
  // El histograma se calcula sobre el render sin la grilla dibujada encima
  const now = performance.now();
  const updateHist = histDirty && (!state.anim || now - lastHist > 400);
  if (updateHist) {
    // Leer el render actual, no el frame anterior ni el canvas vacío del arranque.
    drawAll(false);
    outHists = panels().map((p) => ({ mode: p.mode, ...lumHist(renderer.read(...p.r), 3) }));
    drawHist();
    histDirty = state.anim; lastHist = now;
  }
  if (!updateHist || state.showGrid) drawAll(state.showGrid);
  if (state.anim) raf = requestAnimationFrame(frame);
}

function requestRender(hist) {
  if (hist) histDirty = true;
  if (!raf) raf = requestAnimationFrame(frame);
}

function drawHist() {
  if (!inHist) return;
  const mixView = state.view === "mix" && pair;
  const fills = mixView
    ? [{ ...pair.histA, name: `A · ${pair.A.name}`, c: "--m3" }, { ...pair.histB, name: `B · ${pair.B.name}`, c: "--m0" }]
    : [{ ...inHist, name: "Entrada", c: "--muted" }];
  const lines = outHists.map((o) => mixView
    ? { ...o, name: "Render", c: "--accent" }
    : { ...o, name: MODES[o.mode].name, c: MODES[o.mode].c });
  drawHistogram($("hist"), $("legend"), fills, lines);
}

/* ---------- Interfaz ---------- */

function updatePipeline() {
  const mix = state.view === "mix" && pair;
  $("lutStrip").hidden = !!mix;
  if (mix) {
    $("imgIn").src = pair.A.url; $("cap1").textContent = "Textura A"; $("inSize").textContent = pair.A.name;
    $("imgT").src = pair.B.url; $("cap2").textContent = "Textura B"; $("cap2t").textContent = pair.B.name;
  } else if (src && stats) {
    $("imgIn").src = src.url; $("cap1").textContent = "Entrada"; $("inSize").textContent = `${src.w} × ${src.h} px`;
    $("imgT").src = stats.tURL; $("cap2").textContent = "T y T⁻¹";
    $("cap2t").textContent = "Entrada gaussianizada (μ = ½, σ = ⅙) y la LUT inversa que devuelve cada valor a su color.";
  }
}

function updateLabels() {
  const L = $("labels"), spans = L.querySelectorAll("span");
  const v = state.view;
  L.classList.toggle("single", v !== "compare");
  $("mixGroup").hidden = v !== "mix";
  $("texGroup").hidden = v === "mix";
  $("modes").hidden = v === "mix";
  $("modes").disabled = v !== "single";

  if (v === "mix") {
    const per = state.mixMethod === 0, organic = state.mixMethod === 2, usesMask = !per;
    spans[0].textContent = organic ? "Máscara orgánica" : per ? "Mezcla por vértice" : "Dos salidas + lerp";
    spans[0].style.setProperty("--c", "var(--accent)");
    $("desc").textContent = organic
      ? "Una máscara de ruido continuo define dónde aparece cada textura, sin seguir la grilla. Las seis muestras se combinan en espacio gaussiano y se normalizan por su varianza antes de volver al color."
      : per
        ? "Primer intento: cada vértice de la grilla es A o B al azar. La proporción se interpola dentro de cada triángulo; por eso aparece un patrón geométrico."
        : "Base de comparación con la misma máscara orgánica: se sintetizan A y B por separado con Heitz–Neyret y se interpolan sus colores. En la transición puede bajar el contraste y verse ambas superpuestas.";
    $("formula").textContent = organic
      ? "m = máscara(uv)    G = ½ + Σ wᵢ[(1−m)(T_Aᵢ−½)+m(T_Bᵢ−½)] / √[Σwᵢ²((1−m)²+m²)]    color = (1−m)T_A⁻¹(G)+mT_B⁻¹(G)"
      : per
        ? "λ = Σ wᵢ bᵢ    G = ½ + Σ wᵢ (T_bᵢ(uv + hᵢ) − ½) / √Σ wᵢ²    color = (1 − λ)·T_A⁻¹(G) + λ·T_B⁻¹(G)"
        : "color = (1 − λ)·HN_A(uv) + λ·HN_B(uv)";
    $("mixPLabel").textContent = `${usesMask ? "Cobertura aprox." : "Proporción"} de ${TEX[state.mixB].name.toLowerCase()}`;
    $("mixPHint").textContent = usesMask
      ? "Cobertura aproximada de B con la máscara orgánica. En 0 es todo A; en 1, todo B."
      : "Probabilidad de que cada vértice de la grilla sea B. En 0 es todo A; en 1, todo B.";
    $("mixPOut").textContent = state.mixGrad ? "gradiente" : `${Math.round(state.mixP * 100)} %`;
    $("mixSharpOut").textContent = state.mixSharp.toFixed(2).replace(".", ",");
    $("mixP").disabled = state.mixGrad;
    return;
  }

  const order = v === "single" ? [state.mode] : [0, 1, 2, 3];
  spans.forEach((s, i) => {
    const m = order[i] ?? 0;
    s.textContent = MODES[m].name; s.style.setProperty("--c", `var(${MODES[m].c})`);
  });
  const m = MODES[state.mode];
  $("desc").textContent = v === "single" ? m.desc
    : "Arriba: tiling y blend lineal. Abajo: preserva varianza y preserva histograma. Mismos offsets en los cuatro.";
  $("formula").textContent = v === "single" ? m.formula : MODES[3].formula;
}

function fillSelects() {
  for (const key of ["mixA", "mixB"]) {
    const sel = $(key);
    sel.innerHTML = TEX.map((t, i) => `<option value="${i}">${t.name}</option>`).join("");
    sel.value = String(state[key]);
  }
}

function markSwatch(id) {
  document.querySelectorAll(".swatch").forEach((b) => b.setAttribute("aria-pressed", b.id === id ? "true" : "false"));
}

function selectSample(i) {
  state.sample = i;
  markSwatch(`sample-${i}`);
  loadSource(TEX[i].canvas);
}

function buildUI() {
  const sw = $("swatches");
  TEX.forEach((s, i) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "swatch"; b.id = `sample-${i}`;
    b.setAttribute("aria-pressed", i === state.sample ? "true" : "false");
    b.innerHTML = `<img alt="" src="${s.url}"><span>${s.name}</span><span class="tag">${s.tag}</span>`;
    b.addEventListener("click", () => selectSample(i));
    sw.appendChild(b);
  });
  const up = document.createElement("button");
  up.type = "button"; up.className = "swatch"; up.id = "sample-upload"; up.setAttribute("aria-pressed", "false");
  up.innerHTML = `<span class="up" aria-hidden="true">+</span><span>Tu imagen</span><span class="tag">subir</span>`;
  up.addEventListener("click", () => $("file").click());
  sw.appendChild(up);

  const seg = $("modeSeg");
  MODES.forEach((m, i) => {
    const l = document.createElement("label");
    l.innerHTML = `<input type="radio" name="mode" id="mode-${i}" value="${i}" ${i === state.mode ? "checked" : ""}><span><i style="--c:var(${m.c})"></i>${m.name}</span>`;
    l.querySelector("input").addEventListener("change", () => { state.mode = i; updateLabels(); requestRender(true); });
    seg.appendChild(l);
  });

  document.querySelectorAll('input[name="view"]').forEach((r) =>
    r.addEventListener("change", () => {
      state.view = r.value; updateLabels();
      if (state.view === "mix" && !pair) reanalyzePair();
      updatePipeline(); requestRender(true);
    }));

  // Mezcla de dos texturas
  fillSelects();
  $("mixA").addEventListener("change", (e) => { state.mixA = +e.target.value; reanalyzePair(); });
  $("mixB").addEventListener("change", (e) => { state.mixB = +e.target.value; reanalyzePair(); });
  $("mixP").addEventListener("input", (e) => { state.mixP = +e.target.value; updateLabels(); requestRender(true); });
  $("mixSharp").addEventListener("input", (e) => { state.mixSharp = +e.target.value; updateLabels(); requestRender(true); });
  $("mixGrad").addEventListener("change", (e) => { state.mixGrad = e.target.checked; updateLabels(); requestRender(true); });
  document.querySelectorAll('input[name="mixMethod"]').forEach((r) =>
    r.addEventListener("change", () => { state.mixMethod = +r.value; updateLabels(); requestRender(true); }));

  // Parámetros
  const zoom = $("zoom"), grid = $("grid");
  const fmt = (v, d) => Number(v).toLocaleString("es-AR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const syncZoom = () => { state.zoom = +zoom.value; $("zoomOut").textContent = `${fmt(state.zoom, 1)} repeticiones`; requestRender(true); };
  const syncGrid = () => { state.grid = +grid.value; $("gridOut").textContent = fmt(state.grid, 2); requestRender(true); };
  zoom.addEventListener("input", syncZoom); grid.addEventListener("input", syncGrid);
  syncZoom(); syncGrid();

  $("showGrid").addEventListener("change", (e) => { state.showGrid = e.target.checked; requestRender(true); });
  $("pca").addEventListener("change", (e) => {
    state.pca = e.target.checked; pair = null; reanalyze();
    if (state.view === "mix") reanalyzePair();
  });
  $("anim").addEventListener("change", (e) => {
    state.anim = e.target.checked; lastT = 0;
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    requestRender(true);
  });
  $("reseed").addEventListener("click", () => {
    state.seed = [Math.random() * 97, Math.random() * 97];
    requestRender(true);
  });

  // Subir una imagen propia
  $("file").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    const url = URL.createObjectURL(f);
    try {
      const c = toSquareCanvas(await loadImage(url), 512);
      TEX[builtInCount] = { name: "Tu imagen", tag: "subida", canvas: c, url: c.toDataURL() };
      fillSelects();
      if (state.mixA === builtInCount || state.mixB === builtInCount) pair = null;
      markSwatch("sample-upload");
      loadSource(c);
    } catch (err) {
      console.error(err);
    } finally {
      URL.revokeObjectURL(url);
    }
  });

  updateLabels();
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (w !== W || h !== H) { W = canvas.width = w; H = canvas.height = h; requestRender(true); }
  drawHist();
}

/* ---------- Arranque ---------- */

async function start() {
  for (const g of GENERATED) TEX.push({ name: g.name, tag: g.tag, canvas: g.make() });
  for (const p of PHOTOS) {
    try { TEX.push({ name: p.name, tag: p.tag, canvas: toSquareCanvas(await loadImage(p.url), 512) }); }
    catch (err) { console.warn(err.message); }
  }
  for (const t of TEX) t.url = t.canvas.toDataURL();
  builtInCount = TEX.length;

  buildUI();
  if (!renderer.gl) { $("nogl").hidden = false; return; }
  try {
    renderer.init();
  } catch (err) {
    $("nogl").textContent = "No se pudo compilar el shader: " + err.message;
    $("nogl").hidden = false;
    return;
  }
  selectSample(0);
  new ResizeObserver(resize).observe($("vp"));
  resize();
}

const redrawTheme = () => drawHist();
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", redrawTheme);
new MutationObserver(redrawTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

start();
