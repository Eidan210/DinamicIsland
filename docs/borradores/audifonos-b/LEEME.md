# Sección Audífonos · opción B (tres tarjetas) — para la sesión de la nube

Eidan eligió la opción B el 22 dic 2026. Borrador: el video audifonos-b-borrador-v1.mp4 (grabado en la app real con este código; está en la carpeta del proyecto de Eidan; aquí van sus cuadros, audifonos-b-borrador-v1-cuadros.jpg) y la imagen audifonos-direcciones-v1.png, en esta misma carpeta (las 3 opciones; B abajo a la izquierda).

## Código
Ya está aplicado en esta rama (audifonos-b, creada desde 123d136 de michi-rediseno-apple). Toca solo:
- `renderer/vendor/michi-isla.js`: nueva `audLayout(W, k)` (medidas compartidas, exportada en `H`) y `CONTENT.panelAudifonos` rehecho.
- `renderer/modules/michi-panel.js`: los clics de la sección usan `M.H.audLayout` (modos `aud:mode:i` y Bluetooth `aud:bt`, con hover).

## Qué hace
- Cabecera: nombre de los audífonos, punto verde y estado («Audio conectado»/«Sin conexión»), botón «Bluetooth de Windows» a la derecha (160×28).
- Tres tarjetas (izquierdo, derecho, estuche) con la foto oficial recortada (assets/airpods-pro-2-left/right.png) o el estuche dibujado; porcentaje grande, nombre, barrita verde (roja si ≤ 20 %), rayo si el estuche carga; «—» sin dato.
- Modos de ruido: el elegido se ensancha (×2,2, con el resorte `ancK` que ya existe) y muestra su nombre; los demás solo el ícono. Debajo, la descripción del modo.
- Animaciones: cabecera sube y aparece; tarjetas entran una detrás de otra con rebote (0,07 s entre cada una); los números cuentan desde 0 y las barras se llenan; la foto flota suave; el nombre del modo aparece solo cuando el botón ya casi tiene su ancho (sin letras cortadas).

## Falta / revisar
- Se probó en Linux con datos simulados (82/79/64 %, estuche cargando). Verificar en Windows con AirPods reales.
- Pruebas: con este código, 1060 bien y 1 falla conocida del calendario (igual que antes).
- Commits solo como Eidan210, sin Co-Authored-By.
