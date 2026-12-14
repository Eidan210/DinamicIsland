# Sistema visual Michi Pro

Una sola voz visual para la isla, la Casa de Clawd (ajustes) y la web. La idea es la de un
producto de sistema bien hecho: superficies limpias, un solo color para actuar, jerarquía
clara y movimiento corto. Es un estilo propio inspirado en interfaces de sistema; no usa
recursos, iconos ni marcas de terceros.

Cada superficie tiene una hoja que se carga la última y solo pisa lo necesario:

| Superficie | Hoja | Dónde se enlaza |
| --- | --- | --- |
| Isla y panel | `renderer/michi-pro.css` | `renderer/index.html` |
| Casa de Clawd | `renderer/casa-pro.css` | `renderer/casa-clawd.html` |
| Web | `landing/pro.css` | todas las páginas de `landing/` y `server.cjs` |

`test/michi-pro.test.js` vigila el orden de carga y las reglas de abajo.

## Tipografía

- Letra: Inter variable (`assets/fonts/InterVariable.woff2`), con Segoe UI de respaldo.
- Títulos grandes de página: 28 px, peso 700, interletrado −0,025 em.
- Hora del inicio de la isla: 50 px, peso 650, cifras tabulares.
- Texto de filas: 13–13,5 px peso 500; subtítulos 11–12 px en etiqueta secundaria.
- Grupos del menú lateral en minúscula de frase (no en mayúsculas), 11 px.
- Nunca menos de 10 px.

## Color

| Papel | Oscuro | Claro |
| --- | --- | --- |
| Acento (acciones, selección) | `#0a84ff` | `#007aff` |
| Éxito / interruptor activo | `#30d158` | `#34c759` |
| Peligro | `#ff453a` | `#ff3b30` |
| Etiqueta principal | `#ffffff` | `#000000` |
| Etiqueta secundaria | `rgba(235,235,245,.62)` | `rgba(60,60,67,.6)` |
| Separador | `rgba(84,84,88,.55)` | `rgba(60,60,67,.18)` |
| Isla | `#000000` | — |
| Tarjeta / grupo | `#1c1c1e` / `#2c2c2e` | `#ffffff` / `#f2f2f7` |

- Un solo acento azul para actuar: botón principal, selección del menú, enlaces, foco.
- Cada sección de la Casa lleva un icono en cuadrado redondeado de su propio color
  (`--nav-tint`), como la lista de ajustes de un sistema.
- En la web el acento es `#0071e3` (claro) / `#2997ff` (oscuro); el coral de antes pasa
  a ese azul a través de los mismos tokens.
- Sin morado.

## Premium

El dorado (`#f6d78f → #d6a243`) es solo de Premium: el título y la etiqueta «Michi Premium»
de su página, el marco de la tarjeta de licencia, las insignias y, en la web, la tarjeta de
precio, «Canjear código» y la columna Premium de la comparativa. En tema claro el título
usa un dorado más oscuro para que se lea bien.

## Radios

6 · 8 · 12 · 16 · 22 px, y cápsula (999 px) para botones, pestañas y la barra superior.
Las filas de ajustes se agrupan en bloques de 12 px con separadores que empiezan a 16 px.
Las tarjetas grandes del panel usan 22 px y los mosaicos de control 14 px.

## Materiales y sombras

- Superficies opacas, sin desenfoques nuevos ni halos radiales (rendimiento en equipos
  modestos, ver `AGENTS.md`).
- Borde de luz de 0,5 px (`inset 0 0.5px 0`) en lugar de bordes de 1 px.
- Sombras solo en lo que flota: el indicador de la pestaña activa, diálogos y el aviso de
  privacidad de la web.

## Movimiento

- Curva `cubic-bezier(0.22, 1, 0.36, 1)`; 160 ms para estados, 240 ms para cambios de
  tamaño.
- Al pulsar, escala 0,97.
- Sin animaciones infinitas. Con «reducir movimiento» (sistema o ajuste propio) las
  transiciones y la escala se apagan.

## Iconos

Trazo de 1,75 px del set propio. En el panel, cada mosaico lleva su icono blanco dentro de
un círculo de color de 28 px; en la Casa, un cuadrado redondeado de 22 px.

## Accesibilidad

- Foco visible: contorno de 2 px en el color de acento.
- Modo de contraste alto (`forced-colors`): bordes y colores del sistema.
- Contraste de texto AA en ambos temas.
