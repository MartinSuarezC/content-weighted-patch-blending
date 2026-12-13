# Heitz–Neyret: blending que preserva el histograma

Implementación de **"High-Performance By-Example Noise using a Histogram-Preserving Blending Operator"** (Eric Heitz y Fabrice Neyret, HPG 2018), con una extensión: **mezclar dos texturas** (por ejemplo, pasto y tierra). Incluye el primer intento por vértice y una mejora con máscara continua e irregular para comparar ambos resultados.

La idea y el diseño de la comparación están resumidos en [docs/propuesta-mejora.md](docs/propuesta-mejora.md).

## Cómo correrlo

Necesita un servidor local, porque los módulos de JavaScript no cargan si abrís el `index.html` con doble clic.

```bash
cd Histogram-Preserving-Blending-main
python -m http.server 8000 --bind 127.0.0.1
```

Después entrá a **http://127.0.0.1:8000**.

- `--bind 127.0.0.1` hace que solo tu compu vea el servidor (sin eso, queda visible para toda la red, por ejemplo el wifi de la facultad).
- No necesita internet: no usa librerías. Sin conexión solo cambian las tipografías.
- Necesita un navegador con WebGL2 (cualquier Chrome, Edge, Firefox o Safari reciente).

## Cómo se usa

**Un método (el paper):**
1. Elegí una textura de entrada, o subí una imagen con **Tu imagen**.
2. Elegí el método: **Tiling**, **Blend lineal**, **Preserva varianza** o **Preserva histograma** (el del paper).
3. Abajo se ven la entrada, la entrada gaussianizada **T** con su LUT inversa, y el histograma de luminancia de la entrada contra el del render.

**Comparar 4:** los cuatro métodos a la vez, con los mismos offsets. En el histograma se ve que el blend lineal pierde contraste (σ más bajo) y el del paper no.

**Mezclar 2 (la extensión):**
1. Elegí la **Textura A** y la **Textura B**.
2. **Cobertura aproximada de B**: en 0 es todo A, en 1 es todo B. En la máscara orgánica, el porcentaje intermedio depende también de la semilla y de la región visible.
3. **Ancho de la transición**: bordes más duros o más suaves entre las dos.
4. **Gradiente de A a B**: aparece una frontera de izquierda a derecha, deformada por la máscara irregular.
5. Elegí entre **Por vértice (primer intento)**, **Máscara orgánica (mejora)** y **Dos salidas + lerp**. Las tres usan las mismas texturas, grilla y semilla.

**Parámetros:**
- **Escala**: cuántas veces entra la textura en el cuadro.
- **Densidad de la grilla**: el tamaño de los triángulos. Por defecto 2√3 ≈ 3,46, el valor de la implementación posterior de los autores (Deliot y Heitz, 2019). El paper (sección 5.3) usa tiles de radio cercano a la mitad del ancho de la entrada; con menos densidad los triángulos son más grandes.
- **Mostrar grilla triangular**: dibuja la grilla encima. En la mezcla, además, marca cada vértice en celeste (A) o naranja (B).
- **Decorrelar color (PCA)**: alinea los canales con los ejes principales de los colores antes de gaussianizar (ver la diferencia con el paper más abajo). Sin esto, pueden aparecer colores que no estaban en la entrada.
- **Nueva semilla de offsets**: cambia de qué parte de la entrada lee cada vértice.

## Estructura del código

```
heitz-neyret/
├── index.html          La página: render, controles y el panel de precómputo
├── css/styles.css      Estilos
├── img/arena.jpg       Foto de arena (textura de ejemplo)
└── js/
    ├── stats.js        ★ Precómputo: PCA, gaussianización y LUT inversa
    ├── blend-shader.js ★ Shaders del paper: grilla triangular y los 4 métodos de blending
    ├── mix-shader.js   ★ La extensión: primer intento, máscara orgánica y comparación
    ├── renderer.js     WebGL2: compila los shaders, sube las texturas y dibuja
    ├── histogram.js    El gráfico del histograma
    ├── textures.js     Texturas de ejemplo (generadas con ruido, y las fotos de img/)
    └── main.js         Estado, controles y el bucle de dibujo
```

Para entenderlo, conviene leer en este orden: `stats.js` → `blend-shader.js` → `mix-shader.js` → `renderer.js` → `main.js`.

## Dónde está cada parte del paper

| Paper | Qué es | Código |
|---|---|---|
| Sección 1.1 y 5.1 | Tiling and blending: grilla triangular (la de simplex noise), cada vértice con un parche al azar de la entrada | `blend-shader.js`, `triangleGrid()` |
| Sección 5.4, Algoritmo 1 | Vértices y pesos del triángulo, offset aleatorio por vértice con un hash | `blend-shader.js`, `triangleGrid()` y `hash()` |
| Sección 3.1, ec. 3 | Blend lineal: baja el contraste y puede crear colores nuevos | `blend-shader.js`, `uMode == 1` |
| Sección 3.2, ec. 8 y 13 | Blend que preserva la varianza; con entradas gaussianas también preserva el histograma | `blend-shader.js`, `uMode == 2` |
| Sección 3.3, ec. 16–18 | El operador del paper: gaussianizar, blend con varianza preservada y volver con T⁻¹ | `blend-shader.js`, `uMode == 3` |
| Figura 5 | Comparación de los operadores de blending | la vista **Comparar 4** |
| Sección 4.2, ec. 20 | Gaussiana con media ½ y desvío ⅙ en cada canal | `stats.js`, `STD` y `gaussianize()` |
| Sección 4 (ver la diferencia abajo) | Transformación del histograma T | `stats.js`, `basis()` y `gaussianize()` |
| Sección 4.3, ec. 22 | Inversa T⁻¹ guardada en una LUT, que se lee con la CDF de la gaussiana | `stats.js`, `gaussianize()`, y `invA()` en los shaders |
| Sección 5.4 | Mipmaps con las derivadas de uv calculadas *antes* de sumar los offsets | `textureGrad(..., dx, dy)` en los shaders |
| Sección 5.3 y Figura 15 | La entrada tiene que ser estacionaria; falla con patrones o repeticiones | la textura **Ladrillos** |

**Una diferencia importante: cómo se gaussianiza.** El paper calcula T con **transporte óptimo en 3D** (secciones 4.1 y 4.2) y guarda T⁻¹ en una **LUT 3D de 32³** (sección 4.3). Acá se usa la alternativa más simple que el paper menciona en la sección 2: decorrelar los colores con PCA (Heeger y Bergen, 1995) y ecualizar cada canal por separado, con **3 LUT 1D** de 512 entradas. La sección 4 dice que el método de blending no depende de esta elección y que se puede cambiar por uno más simple. La diferencia: PCA deja los canales decorrelados pero no independientes, así que con colores muy correlacionados de forma no lineal pueden aparecer tonos que no estaban en la entrada. El transporte óptimo no tiene ese problema, pero tarda minutos en precalcularse (Tabla 1).

**Lo que no está:** el filtrado a distancia más allá de los mipmaps. Como los mipmaps de T promedian valores gaussianos y la LUT no conmuta con ese promedio, de lejos (escala alta) la textura pierde contraste. El paper no lo trata; lo resuelve un trabajo posterior (Deliot y Heitz, 2019) con una LUT por nivel de mipmap.

## Cómo funciona la extensión: mezcla de dos texturas

### Primer intento: categorías por vértice

```
textura A ─┐                                      ┌─► T_A  y  LUT T_A⁻¹
           ├─► PCA común (A ∪ B) ─► gaussianizar ─┤
textura B ─┘                                      └─► T_B  y  LUT T_B⁻¹

en cada píxel:
  grilla triangular ──► 3 vértices, pesos w₁ w₂ w₃
  cada vértice ──► ¿A o B? (al azar, con probabilidad p de ser B) ──► bᵢ
  cada vértice lee SU textura: T_bᵢ(uv + hᵢ)
                    │
                    ▼
  G = ½ + Σ wᵢ (T_bᵢ(uv + hᵢ) − ½) / √Σ wᵢ²      (el blend del paper)
  λ = Σ wᵢ bᵢ                                      (cuánto pesa B en el píxel)
                    │
                    ▼
  color = (1 − λ) · T_A⁻¹(G) + λ · T_B⁻¹(G)
```

1. **Cada vértice es A o B.** La etiqueta sale de un hash del vértice. El slider es la probabilidad de que un vértice sea B. En el gradiente, la probabilidad se evalúa en la posición de cada vértice, para que su etiqueta no cambie dentro de un triángulo.
2. **Un solo blend gaussiano.** Los tres parches se mezclan con el operador del paper, cada uno leyendo la T de su textura. Como las dos T tienen la misma distribución (gaussiana con μ = ½, σ = ⅙), la mezcla sigue siendo gaussiana y no pierde contraste en la transición.
3. **Volver al color interpolando las LUT.** λ dice cuánto de B hay en el píxel. Interpolar las funciones cuantil (las LUT inversas) canal por canal es lo mismo que interpolar los histogramas de A y B por transporte óptimo en 1D. El resultado tiene un histograma intermedio, en vez de dos imágenes superpuestas.
4. **Base PCA común.** A y B se gaussianizan sobre la misma base de color (el PCA de la unión de sus píxeles). Si cada una tuviera su propia base, el canal 1 de A y el canal 1 de B serían colores distintos y mezclarlos no tendría sentido.

El inconveniente visual es que `λ = Σ wᵢ bᵢ` cambia linealmente dentro de cada triángulo. Los bordes entre A y B revelan la grilla aunque el histograma de las muestras gaussianas se mantenga.

### Mejora: máscara orgánica y seis pesos gaussianos

La nueva variante reemplaza las etiquetas A/B por una máscara continua `m(uv)` hecha con dos escalas de ruido interpolado. La máscara depende de la posición y de la semilla, **no del color de los parches**; por eso sus fronteras no siguen los triángulos. En modo gradiente, deforma una frontera que cruza la pantalla.

En cada píxel se leen tres muestras gaussianizadas de A y tres de B. Cada par de muestras tiene pesos `(1−m)wᵢ` y `mwᵢ`. Se corrige la varianza total antes de volver al color:

```text
v = Σ wᵢ² · ((1−m)² + m²)
G = ½ + Σ wᵢ[(1−m)(T_Aᵢ−½) + m(T_Bᵢ−½)] / √v
color = (1−m)·T_A⁻¹(G) + m·T_B⁻¹(G)
```

La normalización conserva la distribución gaussiana **bajo el supuesto ideal** de muestras independientes y gaussianas. En la práctica, las texturas son finitas y sus píxeles están correlacionados; la calidad del histograma debe medirse. En la transición tampoco existe un único histograma objetivo: el color interpola los cuantiles de A y B por canal. Esta variante usa seis lecturas de parches y seis consultas a LUT 1D (tres por material). El paper original usa tres lecturas de parches y una LUT 3D; nuestra implementación de un material ya necesita tres consultas a LUT 1D. Hay que medir el costo real en la GPU usada para el póster.

**Comparación ingenua:** **Dos salidas + lerp** usa la misma máscara orgánica, sintetiza A y B por separado con el método del paper y promedia los colores. Puede perder contraste y mostrar ambas texturas superpuestas. La nueva variante mezcla primero en espacio gaussiano y corrige la varianza antes de consultar las LUT.

## Limitaciones

- **Solo texturas estocásticas.** Con estructura definida (ladrillos, o las ondas de la arena) la mezcla corta las formas en los bordes de los triángulos. Bajar la densidad de la grilla lo disimula.
- **Zonas con forma de triángulo en el primer intento**: la máscara orgánica evita que la frontera A/B siga la grilla, pero la síntesis de cada textura sigue basada en tres parches por triángulo.
- **Texturas de entrada no periódicas**: la demo usa repetición reflejada para evitar saltos rectos al envolver las muestras. Eso altera las correlaciones espaciales y no sustituye una entrada realmente repetible.
- **Sin filtrado a distancia** más allá de los mipmaps (ver arriba).

## Créditos

- Las texturas de grava, pasto, tierra, musgo y ladrillos se generan con código en `js/textures.js`.
- `img/arena.jpg`: foto de iStock (istockphoto-946957600), recortada. Si el repositorio es público, conviene reemplazarla por una foto con licencia libre (por ejemplo, de [Poly Haven](https://polyhaven.com/textures), CC0). Si falta el archivo, la demo funciona igual, sin esa textura.
