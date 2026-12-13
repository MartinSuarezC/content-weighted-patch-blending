# Propuesta para el póster: mezcla orgánica de texturas

**Paper de base:** Eric Heitz y Fabrice Neyret, *High-Performance By-Example Noise using a Histogram-Preserving Blending Operator* (HPG 2018).  
**Aporte propio:** transiciones entre dos texturas con una máscara continua y una mezcla gaussiana que corrige la varianza.

## 1. ¿Qué hace el paper?

El problema es generar una textura extensa y no repetitiva a partir de una imagen pequeña, sin perder sus colores, contraste y detalles. El método está pensado para texturas **estocásticas** como musgo, granito o arena. No pretende reconstruir patrones largos y reconocibles, como una pared de ladrillos.

Heitz y Neyret dividen el plano en una grilla triangular. A cada vértice le asignan, mediante un hash, un parche desplazado de la imagen de entrada. Cada píxel consulta los **tres parches** de su triángulo y los combina con pesos baricéntricos $w_1,w_2,w_3$. Un promedio directo reduciría el contraste y podría inventar colores que no aparecen en la entrada.

La solución del paper tiene tres etapas: (1) transformar los colores de entrada a una distribución gaussiana mediante $T$; (2) mezclar las tres muestras gaussianas y dividir por $\sqrt{w_1^2+w_2^2+w_3^2}$, conservando su varianza; (3) recuperar los colores originales con $T^{-1}$, guardada en una tabla de búsqueda. Su implementación usa transporte óptimo de color en 3D para precalcular $T$ y una LUT 3D para la inversa. En el shader necesita tres lecturas de parches y una de LUT por píxel. La garantía estadística supone muestras gaussianas independientes y una entrada aproximadamente estacionaria a la escala de cada parche.

## 2. Problema que encontramos

Nuestro primer intento extiende el método para mezclar dos materiales, A y B. Cada vértice de la grilla recibe aleatoriamente la etiqueta A o B. Si $b_i$ vale 1 para B y 0 para A, la proporción local es $\lambda=\sum_i w_i b_i$. Aunque el color se mezcla en espacio gaussiano, **la frontera entre materiales revela triángulos**: $\lambda$ varía linealmente dentro de cada uno. En pasto y tierra se ven regiones con bordes geométricos. Conservamos esta versión para comparar.

## 3. Mejora propuesta

Reemplazamos las etiquetas por vértice por una **máscara continua e irregular** $m(uv)\in[0,1]$, obtenida con ruido suave de dos escalas y sin entrenar ninguna red. La máscara depende de la posición y de la semilla, no de los colores; por eso su frontera puede curvarse sin seguir los lados de la grilla. $m=0$ elige A, $m=1$ elige B y los valores intermedios forman la transición.

Gaussianizamos A y B en una **base de color común**. En cada píxel leemos tres muestras de A y tres de B. A la muestra $i$ de A le damos peso $(1-m)w_i$, y a la de B, $mw_i$. La varianza conjunta se corrige con:

$$
V=\left(\sum_{i=1}^{3}w_i^2\right)\bigl((1-m)^2+m^2\bigr),\qquad
G=\tfrac12+\frac{\sum_i w_i\bigl[(1-m)(G_{Ai}-\tfrac12)+m(G_{Bi}-\tfrac12)\bigr]}{\sqrt V}.
$$

Por último, interpolamos los colores recuperados por las dos transformaciones inversas: $C=(1-m)T_A^{-1}(G)+mT_B^{-1}(G)$. En los extremos, el resultado coincide con la síntesis individual de A o B. Bajo el supuesto ideal de muestras gaussianas independientes, la normalización mantiene la distribución de $G$. **No afirmamos que toda la transición tenga el histograma de A o el de B:** allí se genera una distribución intermedia.

El [prototipo](../js/mix-shader.js) utiliza PCA y LUT 1D por canal como precálculo más simple que el transporte óptimo 3D del paper. Esta aproximación puede perder correlaciones de color. También usa repetición reflejada porque las imágenes de ejemplo no son periódicas; eso elimina saltos rectos de color, pero modifica las correlaciones espaciales.

## 4. Cómo evaluarla

Compararemos, con las mismas texturas y semillas: **(a)** primer intento por vértice, **(b)** dos resultados separados interpolados con la misma máscara orgánica, y **(c)** nuestra mezcla gaussiana normalizada. Mostraremos ampliaciones de las fronteras y mediremos contraste *dentro de la transición*, diferencia de histogramas y tiempo de render. Probaremos varias semillas y texturas estocásticas para evitar que la conclusión dependa de una sola imagen.

**Hipótesis:** la máscara reducirá el patrón triangular; la normalización conservará mejor el contraste que un fundido de colores. **Costo:** la variante actual usa seis lecturas de parches y seis consultas a LUT 1D (tres canales para cada material). El paper original usa tres lecturas de parches y una LUT 3D. La comparación de tiempos debe hacerse entre variantes de la misma demo y medirse en GPU: no sería válido atribuir toda la diferencia al nuevo operador.

## Referencia

Heitz, E. y Neyret, F. (2018). [*High-Performance By-Example Noise using a Histogram-Preserving Blending Operator*](https://doi.org/10.1145/3233304). *Proceedings of the ACM on Computer Graphics and Interactive Techniques*, 1(2), artículo 31.
