// ★ La extensión: comparar la mezcla por vértice con una máscara orgánica continua.
//
// Primer intento: cada vértice de la grilla es A o B; los tres parches se
// mezclan en un espacio gaussiano común y las LUT se interpolan según λ = Σ wᵢ bᵢ.
// Mejora: una máscara continua independiente de la grilla pesa seis muestras
// gaussianas y se normaliza por su varianza antes de interpolar las LUT.
// Interpolar funciones cuantil canal por canal equivale a interpolar los histogramas por transporte óptimo en 1D.

import { GRID_GLSL } from "./blend-shader.js";

export const FS_MIX = `#version 300 es
precision highp float;
uniform sampler2D uTA;      // T de la textura A
uniform sampler2D uTB;      // T de la textura B
uniform sampler2D uLA;      // LUT inversa de A
uniform sampler2D uLB;      // LUT inversa de B
uniform vec4 uView;
uniform float uZoom;
uniform vec2 uOffset;
uniform float uGrid;
uniform float uShowGrid;
uniform mat3 uEig;          // base PCA común a A y B
uniform vec3 uCenter;
uniform vec3 uLoA;
uniform vec3 uHiA;
uniform vec3 uLoB;
uniform vec3 uHiB;
uniform vec2 uSeed;
uniform float uP;           // proporción de B (0 = todo A, 1 = todo B)
uniform float uSharp;       // ancho de la transición
uniform float uGradient;    // 1: la proporción va de 0 a 1 de izquierda a derecha
uniform int uMethod;        // 0: primer intento por vértice · 1: dos salidas + lerp · 2: máscara orgánica
out vec4 outColor;
${GRID_GLSL}
// Etiqueta de cada vértice: un número al azar en [0, 1), distinto del hash de los offsets
float hash1(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 15731.7431); }

// Ruido continuo en coordenadas de textura. No depende de los colores de A ni de B.
float valueNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash1(i), b = hash1(i + vec2(1.0, 0.0));
  float c = hash1(i + vec2(0.0, 1.0)), d = hash1(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float organicMask(vec2 uv, vec2 local) {
  vec2 p = uv * uGrid * 0.50 + uSeed * 0.13;
  float n = 0.7 * valueNoise(p) + 0.3 * valueNoise(p * 2.03 + vec2(8.7, 4.2));
  n = clamp(0.5 + 2.2 * (n - 0.5), 0.0, 1.0);
  float width = max(0.01, uSharp * 0.45);
  if (uGradient > 0.5) {
    // Una frontera de izquierda a derecha, deformada por el ruido continuo.
    float field = local.x + 0.35 * (n - 0.5);
    return smoothstep(0.5 - width, 0.5 + width, field);
  }
  if (uP <= 0.0) return 0.0;
  if (uP >= 1.0) return 1.0;
  return smoothstep(1.0 - uP - width, 1.0 - uP + width, n);
}

// En el primer intento, la etiqueta debe ser fija por vértice. En modo gradiente
// se calcula la probabilidad en el vértice, no en cada píxel del triángulo.
float vertexLabel(vec2 v) {
  float screenX = ((v.x + 0.5 * v.y) / uGrid - uOffset.x) / uZoom;
  float p = uGradient > 0.5 ? clamp((screenX - 0.1) / 0.8, 0.0, 1.0) : uP;
  if (p <= 0.0) return 0.0;
  if (p >= 1.0) return 1.0;
  return step(hash1(v + uSeed), p);
}

vec3 invA(vec3 G) {
  return mix(uLoA, uHiA, vec3(texture(uLA, vec2(G.r, 0.5)).r, texture(uLA, vec2(G.g, 0.5)).g, texture(uLA, vec2(G.b, 0.5)).b));
}
vec3 invB(vec3 G) {
  return mix(uLoB, uHiB, vec3(texture(uLB, vec2(G.r, 0.5)).r, texture(uLB, vec2(G.g, 0.5)).g, texture(uLB, vec2(G.b, 0.5)).b));
}
// Blend que preserva la varianza (el del paper) para tres valores gaussianos
vec3 gblend(vec3 g1, vec3 g2, vec3 g3, vec3 w) {
  return clamp((w.x * g1 + w.y * g2 + w.z * g3 - 0.5) * inversesqrt(dot(w, w)) + 0.5, 0.0, 1.0);
}

void main() {
  vec2 local = (gl_FragCoord.xy - uView.xy) / uView.z;
  vec2 uv = local * uZoom + uOffset;
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  vec3 w; vec2 v1, v2, v3;
  triangleGrid(uv, w, v1, v2, v3);
  vec2 u1 = uv + hash(v1 + uSeed);
  vec2 u2 = uv + hash(v2 + uSeed);
  vec2 u3 = uv + hash(v3 + uSeed);

  // bᵢ = 1 si el vértice i es de B. Se conserva como primer intento y comparación.
  vec3 b = vec3(vertexLabel(v1), vertexLabel(v2), vertexLabel(v3));
  float vertexLambda = dot(w, b);
  float vertexMask = smoothstep(0.5 - uSharp, 0.5 + uSharp, vertexLambda);
  float mask = uMethod == 0 ? vertexMask : organicMask(uv, local);

  vec3 a1 = textureGrad(uTA, u1, dx, dy).rgb, a2 = textureGrad(uTA, u2, dx, dy).rgb, a3 = textureGrad(uTA, u3, dx, dy).rgb;
  vec3 b1 = textureGrad(uTB, u1, dx, dy).rgb, b2 = textureGrad(uTB, u2, dx, dy).rgb, b3 = textureGrad(uTB, u3, dx, dy).rgb;

  vec3 d;
  if (uMethod == 0) {
    // Primer intento: un solo blend gaussiano donde cada vértice lee su textura, y después
    // se interpolan las funciones cuantil: (1 − λ)·T_A⁻¹(G) + λ·T_B⁻¹(G)
    vec3 G = gblend(mix(a1, b1, b.x), mix(a2, b2, b.y), mix(a3, b3, b.z), w);
    d = mix(invA(G), invB(G), mask);
  } else if (uMethod == 1) {
    // Base de comparación: sintetizar A y B por separado y mezclar los colores
    d = mix(invA(gblend(a1, a2, a3, w)), invB(gblend(b1, b2, b3, w)), mask);
  } else {
    // Máscara continua: seis muestras gaussianas con pesos (1−m)wᵢ y mwᵢ.
    // Su varianza es Σwᵢ² · ((1−m)² + m²), si las muestras son independientes.
    vec3 A = w.x * (a1 - 0.5) + w.y * (a2 - 0.5) + w.z * (a3 - 0.5);
    vec3 B = w.x * (b1 - 0.5) + w.y * (b2 - 0.5) + w.z * (b3 - 0.5);
    float v = dot(w, w) * ((1.0 - mask) * (1.0 - mask) + mask * mask);
    vec3 G = clamp(0.5 + ((1.0 - mask) * A + mask * B) * inversesqrt(v), 0.0, 1.0);
    d = mix(invA(G), invB(G), mask);
  }
  vec3 col = clamp(uCenter + uEig * d, 0.0, 1.0);

  if (uShowGrid > 0.5) {
    float m = min(w.x, min(w.y, w.z));
    float f = fwidth(m);
    col = mix(col, vec3(1.0), (1.0 - smoothstep(f * 0.5, f * 1.8, m)) * 0.75);
    if (uMethod == 0) {
      // Las variantes con máscara orgánica no asignan A/B a los vértices.
      float wm = max(w.x, max(w.y, w.z));
      float bv = w.x == wm ? b.x : (w.y == wm ? b.y : b.z);
      float fm = fwidth(wm);
      float dotMask = smoothstep(0.87 - fm, 0.87 + fm, wm);
      col = mix(col, mix(vec3(0.35, 0.85, 1.0), vec3(1.0, 0.55, 0.12), bv), dotMask);
    }
  }
  outColor = vec4(col, 1.0);
}`;
