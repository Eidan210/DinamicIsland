# Notch Studio — prueba experimental

Rama local: `experimental/premium-island`. No se han creado commits.

## Probar

Desde la raíz del proyecto:

```powershell
npm.cmd run preview:studio
```

El panel se abre automáticamente y se cierra al hacer clic fuera, también en la prueba.
Se puede cerrar con Escape y volver a abrir con **Ctrl+Alt+Shift+T**.
Las páginas usan **Ctrl+Alt+Shift+1…6**. La ventana aparece en Alt+Tab.

El perfil está en `out/studio-preview-profile/`. Notas, ajustes y distribución
de widgets de la prueba se guardan ahí. Los ajustes iniciales y enlaces se copian
del proyecto una sola vez. No se copian las notas personales. La conexión de
sesiones de IA usa el puerto 47824; los hooks del perfil habitual no se modifican.

`npm.cmd start` sigue siendo el arranque normal y utiliza el perfil habitual,
con el código de la rama que esté actualmente en el directorio.

## Respaldo anterior al rediseño

[Release de respaldo en borrador](https://github.com/Eidan210/DinamicIsland/releases/tag/untagged-c73a0b0abaf1fb71a1d2)

Archivo: **notch-before-premium-2026-11-10.zip**. También está en `out/backups/`.
Incluye 189 archivos de código y sus cambios sin commit, verificados antes de
comenzar. Se excluyen dependencias, compilaciones, datos personales del perfil,
secretos `.env` y exportaciones de conversaciones.

SHA-256:

```
1927d355675748219d3d3f3b5dae0f1d34d675b8838a99245397400d717a7acf
```

El respaldo es el **ZIP adjunto**; los enlaces automáticos “Source code” de
GitHub representan el commit remoto y no los cambios locales que había.
Cambiar de rama no guarda los cambios sin commit: para recuperar exactamente
la versión previa hay que usar este ZIP. No hacer `git reset --hard` para ello.

## Cambios

- Superficies de grafito, acentos suaves, encabezado de dos líneas, navegación
  compacta, tarjetas y controles coherentes; temas oscuro y claro.
- Paneles de 320 y 420 px, manteniendo 720 px de ancho y espacio para las sombras.
- Apertura de 380 ms, entradas breves por bloques y transiciones cancelables.
- Se conservan Clawd, sus disfraces, bailes, escenas y las funciones existentes.
- Fondos ambientales estáticos; sin seguimiento luminoso del cursor ni brillos
  de entrada por tarjeta. Sin nuevas dependencias, fuentes web ni imágenes pesadas.
- El progreso musical usa una animación HTML de compositor; ya no reconstruye
  un trazado SVG 24 veces por segundo. El ecualizador sigue usando el reloj común.
- La luz ambiental usa 8 actualizaciones por segundo; el micrófono conserva 24.
- La suspensión combina pausa, pantalla completa y visibilidad. Salir de pantalla
  completa no reactiva el reloj si la aplicación sigue pausada u oculta.

## Verificación

- 73/73 pruebas dirigidas. Incluyen cierre por pérdida de foco en el perfil
  habitual y el experimental, y protección durante un selector de archivos.
- 21 comprobaciones ocultas en Electron de Música, AirPods, IA, Home, dictado,
  IA rápida, respuestas de ambos proveedores, teclado y movimiento reducido.
- Suite general: 386/389; los tres fallos también se reproducen en el respaldo
  (expectativas antiguas del fondo de IA, prueba nativa de micrófono y prueba
  de clima dependiente de la configuración local).

Referencia de la primera iteración, anterior a las mejoras de movimiento del
11 de noviembre. Muestra orientativa de 5 segundos con música y datos simulados, en Electron
offscreen; no mide el consumo completo de la aplicación con todos los servicios:

| Métrica del renderer | Respaldo | Studio |
| --- | ---: | ---: |
| Trabajo del hilo principal | 579.58 ms | 476.85 ms |
| Layout | 32.74 ms | 13.35 ms |
| Recalcular estilos | 220.69 ms | 181.25 ms |
| Heap JS | 2.65 MB | 2.52 MB |
| Working set del renderer | 394.18 MB | 338.79 MB |

Una muestra de reposo compacto registró 0.49 ms de trabajo del renderer en
3 segundos. Las cifras varían con otras aplicaciones, música, hardware y cachés.
No se promete una reducción de 100 veces ni un límite fijo de RAM.

Capturas y resultados de esta revisión: `out/studio-review/`.

## Mejoras del 11 de noviembre

- El clic fuera vuelve a cerrar también la ventana de prueba; la excepción que
  mantenía abierto ese perfil se eliminó.
- Más movimiento al entrar en Home y Música, cambiar de canción y pestaña, e
  interactuar con tarjetas y controles. El progreso musical tiene una onda de
  luz de compositor mientras se reproduce; no reconstruye geometría en JS.
- AirPods presenta producto, baterías independientes, carga, estado de conexión
  y modos de ruido. Acceso desde Música. Las acciones siguen dependiendo de las
  capacidades y confirmaciones reales del dispositivo. El escaneo se detiene
  al cerrar u ocultar la vista.
- Navegación con indicador de color, muelle, foco y flechas/Home/End.
- Home muestra Personalizar, catálogo con búsqueda, diseños con miniaturas,
  Deshacer y Cancelar para recuperar la distribución al entrar en edición.
  Alt+flechas permite ordenar widgets; Ctrl+Z deshace. Los guardados se encolan.
- Dictado con botón visible para terminar, ondas reactivas, transición de
  transcripción y tarjeta de resultado con acciones.
- IA rápida tiene envío visible, sugerencias, selección de proveedor, crecimiento
  acotado del texto y bloqueo mientras trabaja. Con Ambos conserva las dos
  respuestas y espera a que ambas terminen.

Resultados actualizados: `out/studio-motion-review/results.json`, `targeted.log`
y `suite.log`. Todas las comprobaciones de esta iteración fueron ocultas y
terminaron cerrando sus procesos. No se inicia automáticamente una prueba visible.

## Notch Motion (11 de noviembre, segunda iteración)

Medido en la app real (pantalla de 144–240 Hz): una animación continua redibuja la
ventana transparente en cada fotograma. Con música, la versión anterior gastaba
123–175 % de un núcleo y el proceso de la página subía de ~180 MB a ~1 GB.

- Regla nueva (`renderer/motion.css`): lo que responde a una acción es corto y
  fluido; lo que dura va a saltos con `steps()`; nada se mueve si no se ve.
- El progreso de la canción (`glide.js`) y las posturas de Clawd van a saltos;
  los colores de la carátula cambian en 8 pasos; `preload.js` libera la memoria
  que Blink acumula (umbral de 96 MB, revisado cada 30 s).
- Navegación centrada también en Home (Personalizar pasa a botón de icono con
  etiqueta al acercar el ratón), indicador que se estira entre pestañas y un
  gesto propio por icono.
- Entradas en cascada en Home, Música, Focus, Portapapeles y Notas; anillos que
  se dibujan; widgets que se inclinan hacia el ratón; destello al crecer la isla.
- Clawd: girar, asomarse, asentir, meneo, voltereta y destellos; reacciona al
  cambiar de página y al acercarle el ratón. Casa de Clawd: secciones en
  cascada y Clawd que parpadea y saluda.

Resultado con música (isla cerrada): 122,8 % → 22,3 % de un núcleo y
790 MB → 523 MB; panel abierto: 1223 MB → ~400 MB. Reposo: ~1,3 % y ~360 MB.
Datos y guiones: `out/motion-plus-review/` (`profile-baseline.json`,
`profile-final.json`, `review.cjs`). Pruebas: 394/396 (los dos fallos son previos).

## Actividades a la vista (12 de noviembre)

La cabecera permite volver a Música, Focus e IA con un clic y muestra su estado.
Se añade un botón para contraer la isla, se corrige el foco entre páginas y se
mejoran el contraste del tema claro y el reloj de 12 horas. El panel conserva
sus dimensiones y los indicadores usan los eventos y el reloj existentes.

[Referencias, alcance y comprobaciones](live-activities-design.md).
Capturas y resultados: `out/live-activities-review/`.
