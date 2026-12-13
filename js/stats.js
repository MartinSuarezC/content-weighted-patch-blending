// Precómputo (en CPU, una vez por textura):
//  1. Decorrelar los colores con PCA (opcional).
//  2. Gaussianizar cada canal: T = G⁻¹(H(I)), con media ½ y desvío ⅙ (ec. 20 del paper).
//  3. Guardar la LUT inversa T⁻¹, que en el shader devuelve cada valor gaussiano a su color (sección 4.3).
//
// Diferencia con el paper: el paper calcula T con transporte óptimo en 3D y guarda T⁻¹ en una LUT 3D de 32³.
// Acá se usa la alternativa más simple que menciona en la sección 2 (PCA + ecualización por canal, 3 LUT 1D).

export const STD = 1 / 6;   // desvío de la gaussiana (sección 4.2 del paper)
export const LUTN = 512;    // entradas de la LUT inversa
export const BINS = 48;     // barras del histograma que se dibuja abajo

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/* ---------- Gaussiana: CDF y su inversa ---------- */

function erf(x) {
  // Abramowitz y Stegun 7.1.26
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
}

// CDF de la normal estándar
export const Phi = (x) => 0.5 * (1 + erf(x / Math.SQRT2));

// Inversa de la CDF de la normal estándar (algoritmo de Acklam)
export function invPhi(p) {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  if (p < pl) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= 1 - pl) {
    const q = p - 0.5, r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/* ---------- PCA del color ---------- */

// Autovectores de una matriz simétrica 3×3 (método de Jacobi). Devuelve V con los autovectores en columnas.
function eigSym3(A) {
  const a = A.map((r) => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    if (Math.abs(a[0][1]) + Math.abs(a[0][2]) + Math.abs(a[1][2]) < 1e-14) break;
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(a[p][q]) < 1e-18) continue;
      const th = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const kp = a[k][p], kq = a[k][q]; a[k][p] = c * kp - s * kq; a[k][q] = s * kp + c * kq; }
      for (let k = 0; k < 3; k++) { const pk = a[p][k], qk = a[q][k]; a[p][k] = c * pk - s * qk; a[q][k] = s * pk + c * qk; }
      for (let k = 0; k < 3; k++) { const kp = V[k][p], kq = V[k][q]; V[k][p] = c * kp - s * kq; V[k][q] = s * kp + c * kq; }
    }
  }
  return V;
}

// Base de color común a una o más texturas: PCA sobre la unión de sus píxeles.
// Con una sola textura es el PCA de siempre (Heeger y Bergen); con dos (la extensión) hace que los
// canales gaussianos de A y B signifiquen lo mismo.
export function basis(list, usePca) {
  const mean = [0, 0, 0]; let n = 0;
  for (const s of list) {
    for (let i = 0; i < s.N; i++) for (let k = 0; k < 3; k++) mean[k] += s.px[i * 4 + k] / 255;
    n += s.N;
  }
  for (let k = 0; k < 3; k++) mean[k] /= n;
  if (!usePca) return { E: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], center: [0, 0, 0], mean };

  const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const s of list) for (let i = 0; i < s.N; i++) {
    const v = [s.px[i * 4] / 255 - mean[0], s.px[i * 4 + 1] / 255 - mean[1], s.px[i * 4 + 2] / 255 - mean[2]];
    for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) C[r][q] += v[r] * v[q];
  }
  for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) C[r][q] /= n;
  return { E: eigSym3(C), center: mean.slice(), mean };
}

// Matriz en el orden por columnas que espera uniformMatrix3fv
export const colsOf = (E) => [E[0][0], E[1][0], E[2][0], E[0][1], E[1][1], E[2][1], E[0][2], E[1][2], E[2][2]];

/* ---------- Gaussianización y LUT inversa ---------- */

// px: RGBA (Uint8ClampedArray), N píxeles. E y center: la base de color.
// Devuelve T (RGBA, cada canal con distribución N(½, ⅙)), la LUT inversa y el rango [lo, hi]
// de cada canal en la base E (la LUT guarda valores normalizados a ese rango).
export function gaussianize(px, N, E, center) {
  const T = new Uint8Array(N * 4), lut = new Uint8Array(LUTN * 4), lo = [0, 0, 0], hi = [0, 0, 0];
  const vals = new Float32Array(N), idx = new Uint32Array(N);
  for (let j = 0; j < 3; j++) {
    // Proyectar cada píxel sobre el eje j de la base
    for (let i = 0; i < N; i++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += E[k][j] * (px[i * 4 + k] / 255 - center[k]);
      vals[i] = s; idx[i] = i;
    }
    // Ordenar: la posición de cada píxel en el orden es su valor de la CDF empírica H(I)
    idx.sort((p, q) => vals[p] - vals[q]);
    lo[j] = vals[idx[0]]; hi[j] = vals[idx[N - 1]];
    const span = hi[j] - lo[j] || 1;

    // T = G⁻¹(H(I)): el píxel de rango r recibe el cuantil (r + ½) / N de la gaussiana
    for (let r = 0; r < N; r++) {
      T[idx[r] * 4 + j] = Math.round(255 * clamp(0.5 + STD * invPhi((r + 0.5) / N), 0, 1));
    }
    // T⁻¹ = H⁻¹(G(x)): para cada valor gaussiano x, el color que tiene ese cuantil en la entrada
    for (let i = 0; i < LUTN; i++) {
      const u = Phi(((i + 0.5) / LUTN - 0.5) / STD);
      const r = clamp(Math.floor(u * N), 0, N - 1);
      lut[i * 4 + j] = Math.round(255 * (vals[idx[r]] - lo[j]) / span);
    }
  }
  for (let i = 0; i < N; i++) T[i * 4 + 3] = 255;
  for (let i = 0; i < LUTN; i++) lut[i * 4 + 3] = 255;
  return { T, lut, lo, hi };
}

// El precómputo completo de una textura
export function analyze(px, N, usePca) {
  const B = basis([{ px, N }], usePca);
  return { mean: B.mean, eigCols: colsOf(B.E), center: B.center, ...gaussianize(px, N, B.E, B.center) };
}

/* ---------- Histograma de luminancia (para el gráfico) ---------- */

export function lumHist(px, stride) {
  const h = new Float32Array(BINS); let n = 0, s = 0, s2 = 0;
  for (let i = 0; i < px.length; i += 4 * stride) {
    const L = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
    h[Math.min(BINS - 1, Math.floor(L / 256 * BINS))]++; n++; s += L; s2 += L * L;
  }
  for (let b = 0; b < BINS; b++) h[b] /= n;
  const m = s / n;
  return { h, sd: Math.sqrt(Math.max(0, s2 / n - m * m)) };
}
