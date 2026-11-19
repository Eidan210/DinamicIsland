# DinamicIsland — Reglas de ingeniería y contratos visuales

## 1. Presupuesto de animación y tests de rendimiento (`npm test`)
- Toda animación CSS `infinite` en `renderer/styles.css`, `renderer/studio.css` o `renderer/motion.css` debe declarar `steps(...)` explícito (en línea o mediante selector equivalente en `renderer/motion.css`) y detenerse/pausarse bajo `:root[data-reduce-motion="true"]` o `.stage[data-light-suspended="true"]` (verifica `test/motion-budget.test.js`).
- En `renderer/styles.css`, desde la sección `Fase F · Luz de escucha` hasta el final del archivo, queda prohibido usar `filter:` (salvo `filter: none`) y `animation: ... infinite` (verifica `test/fase-f-light.test.js`).
- `renderer/modules/wave.js` (`createWave`) y `renderer/modules/glide.js` (`createGlide`) no pueden leer propiedades de geometría o layout (`clientWidth`, `getBoundingClientRect`), deben aceptar un reloj compartido (`getNow` / `now`) cuando múltiples capas avanzan juntas en el mismo tick y deben tolerar mocks mínimos (`{ style: {} }`) usados en `test/studio-performance.test.js` y `test/musica-barra-luz.test.js`.

## 2. Iluminación: contención estricta vs. excepción Foto 1
- Estados generales y pestañas (`activity`, `expanded`, `music`, avisos y burbujas) mantienen contención estricta dentro del contorno de la isla (`outsideAny === 0`, con `#island-bottom-spill` apagado y `overflow: hidden`).
- El derrame inferior hacia abajo (`#island-bottom-spill`) estilo Foto 1 se permite únicamente en `data-shape="voice"` y `data-shape="ai-input"`, suprimiendo simultáneamente el borde perimetral de 4 lados mientras el derrame esté activo.
- Toda capa interna animada mediante `transform` dentro de `.island-halo` (especialmente desplazamientos horizontales como `writing`) debe acotarse con `clip-path: inset(0 round <radio>)` acorde al `border-radius` del estado para evitar fugas fuera de las esquinas redondeadas en Blink/Chromium.

## 3. Sincronización DOM/foco en IA Rápida
- Sincronizar siempre `dataset.quickProvider` y `dataset.quickPhase` en ambos nodos (`#island` y `#stage`), ya que `#island-bottom-spill` es hermano de `#island` dentro de `#stage`.
- Mantener `#stage`/`#island` sin scroll accidental al enfocar entradas en `ai-quick.js` usando `focus({ preventScroll: true })` y restableciendo `island.scrollTop = 0`.
- No mostrar ni habilitar botones de acción (`Copiar` / `Pegar`) ni abrir `#ai-input-response-wrap` vacío mientras `phase === "working"` o ante errores sin texto útil; cancelar streaming pendiente (`chat.cancel()`) al cerrar.

## 4. Verificación visual y contractual antes de dar por listo un cambio de UI
- Ejecutar `npm test` completo tras el último cambio CSS/JS.
- Para cambios de luz, animaciones o disposición visual en Dark/Light/Glass, verificar en Electron real (`node out/foto-visual-review/review.cjs`), incluyendo comparación de píxeles entre frames consecutivos para confirmar animaciones en vivo y revisión visual directa de las capturas PNG regeneradas.
