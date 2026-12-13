// Los shaders del paper. Todo lo que pasa por píxel en tiempo real está acá.

export const VS = `#version 300 es
in vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

// Grilla triangular y offsets aleatorios. Lo comparten el shader del paper y el de la extensión.
export const GRID_GLSL = `
// Grilla de triángulos equiláteros, la de simplex noise (secciones 5.1 y 5.4 del paper).
// Devuelve los pesos baricéntricos w y los 3 vértices del triángulo que contiene a uv.
void triangleGrid(vec2 uv, out vec3 w, out vec2 v1, out vec2 v2, out vec2 v3) {
  uv *= uGrid;
  const mat2 gridToSkewed = mat2(1.0, 0.0, -0.57735027, 1.15470054);
  vec2 s = gridToSkewed * uv;
  vec2 base = floor(s);
  vec3 t = vec3(fract(s), 0.0);
  t.z = 1.0 - t.x - t.y;
  if (t.z > 0.0) {
    w = vec3(t.z, t.y, t.x);
    v1 = base; v2 = base + vec2(0.0, 1.0); v3 = base + vec2(1.0, 0.0);
  } else {
    w = vec3(-t.z, 1.0 - t.y, 1.0 - t.x);
    v1 = base + vec2(1.0, 1.0); v2 = base + vec2(1.0, 0.0); v3 = base + vec2(0.0, 1.0);
  }
}

// Offset aleatorio de cada vértice (Algoritmo 1): dónde lee la entrada el parche de ese vértice
vec2 hash(vec2 p) { return fract(sin(p * mat2(127.1, 311.7, 269.5, 183.3)) * 43758.5453); }
`;

// Los 4 métodos, para compararlos:
//   0 tiling · 1 blend lineal · 2 preserva varianza · 3 preserva histograma (el paper)
export const FS_BLEND = `#version 300 es
precision highp float;
uniform sampler2D uInput;   // la textura original
uniform sampler2D uGauss;   // T, la entrada gaussianizada
uniform sampler2D uLut;     // T⁻¹, la LUT inversa (LUTN × 1)
uniform int uMode;
uniform vec4 uView;         // rectángulo del panel en píxeles (x, y, ancho, alto)
uniform float uZoom;
uniform vec2 uOffset;
uniform float uGrid;
uniform float uShowGrid;
uniform vec3 uMean;
uniform mat3 uEig;          // base de color (PCA), autovectores en columnas
uniform vec3 uCenter;
uniform vec3 uLo;
uniform vec3 uHi;
uniform vec2 uSeed;
out vec4 outColor;
${GRID_GLSL}
void main() {
  vec2 local = (gl_FragCoord.xy - uView.xy) / uView.z;
  vec2 uv = local * uZoom + uOffset;
  vec2 dx = dFdx(uv), dy = dFdy(uv);   // derivadas de uv sin offsets, para elegir bien el mipmap (sección 5.4)

  vec3 w; vec2 v1, v2, v3;
  triangleGrid(uv, w, v1, v2, v3);
  vec2 u1 = uv + hash(v1 + uSeed);
  vec2 u2 = uv + hash(v2 + uSeed);
  vec2 u3 = uv + hash(v3 + uSeed);

  vec3 col;
  if (uMode == 0) {
    col = textureGrad(uInput, uv, dx, dy).rgb;
  } else if (uMode == 1) {
    col = w.x * textureGrad(uInput, u1, dx, dy).rgb
        + w.y * textureGrad(uInput, u2, dx, dy).rgb
        + w.z * textureGrad(uInput, u3, dx, dy).rgb;
  } else if (uMode == 2) {
    vec3 c = w.x * (textureGrad(uInput, u1, dx, dy).rgb - uMean)
           + w.y * (textureGrad(uInput, u2, dx, dy).rgb - uMean)
           + w.z * (textureGrad(uInput, u3, dx, dy).rgb - uMean);
    col = clamp(c * inversesqrt(dot(w, w)) + uMean, 0.0, 1.0);
  } else {
    // El operador del paper (ec. 18). Blend que preserva la varianza, sobre T: G = ½ + Σ wᵢ (T(uᵢ) − ½) / √Σ wᵢ²
    vec3 G = w.x * textureGrad(uGauss, u1, dx, dy).rgb
           + w.y * textureGrad(uGauss, u2, dx, dy).rgb
           + w.z * textureGrad(uGauss, u3, dx, dy).rgb;
    G = clamp((G - 0.5) * inversesqrt(dot(w, w)) + 0.5, 0.0, 1.0);
    // Volver al histograma original: T⁻¹(G), canal por canal
    vec3 n = vec3(texture(uLut, vec2(G.r, 0.5)).r,
                  texture(uLut, vec2(G.g, 0.5)).g,
                  texture(uLut, vec2(G.b, 0.5)).b);
    // De la base PCA a RGB
    col = clamp(uCenter + uEig * mix(uLo, uHi, n), 0.0, 1.0);
  }

  if (uShowGrid > 0.5) {
    float m = min(w.x, min(w.y, w.z));
    float f = fwidth(m);
    col = mix(col, vec3(1.0), (1.0 - smoothstep(f * 0.5, f * 1.8, m)) * 0.75);
  }
  outColor = vec4(col, 1.0);
}`;
