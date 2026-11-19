# Actividades a la vista — revisión del 12 de noviembre

Esta iteración continúa `experimental/premium-island` y conserva los cambios
anteriores. La copia de los cinco archivos modificados en esta revisión está
en `out/live-activities-review/before/`. El módulo y la prueba nuevos son
`renderer/modules/live-activities.js` y `test/live-activities.test.js`.

## Referencias y decisiones

- [Apple: Design dynamic Live Activities](https://developer.apple.com/videos/play/wwdc2023/10194/)
  plantea información reconocible de un vistazo y controles centrados en la
  actividad. Aplicación aquí: tres accesos breves en la segunda línea de la
  cabecera, sin aumentar el alto ni el ancho del panel.
- [Boring Notch](https://boringnotch.com/) reúne música, batería, archivos y
  controles del sistema en la muesca. Aplicación aquí: distinguir la página
  seleccionada de las actividades que siguen funcionando en otras páginas.
- [NotchNook](https://lo.cafe/notchnook/) organiza música, notas, archivos y
  actividades en el mismo espacio. Se mantiene la navegación y los widgets
  existentes, con accesos directos al contexto activo.

Son referencias de organización e interacción. No se incorporan código,
recursos ni dependencias de esos productos.

## Resultado

- Cabecera con canción, tiempo de Focus o descanso y sesiones de IA. Las
  actividades pausadas se identifican y siguen accesibles. Al terminar todas,
  vuelve la fecha. Los títulos largos se recortan con puntos suspensivos y
  conservan el texto completo en su descripción accesible.
- Marcadores estáticos en Música, Focus e IA. Las decisiones pendientes
  conservan su contador y un acceso «Revisar»; este acceso no autoriza acciones.
- Botón visible para contraer. Mantiene Escape y el cierre al hacer clic fuera.
- Las páginas salientes se vuelven inertes al comenzar la transición. El foco
  sale del editor oculto y sigue a la pestaña de destino. Las combinaciones de
  flechas con modificadores conservan su comportamiento.
- Los colores del tema claro también se aplican al panel, que antes heredaba
  variables antiguas. El indicador a. m./p. m. cabe en el reloj pequeño.
- Las actividades reutilizan los eventos de música, Pomodoro e IA y el reloj
  existente. No añaden temporizadores ni animaciones continuas. Las escrituras
  de esta interfaz se suspenden al cerrar, ocultar, pausar o pasar a pantalla
  completa; al volver, se muestra el estado más reciente.

## Verificación

Resultados, registros y capturas: `out/live-activities-review/`.
La revisión usa Electron oculto y eventos simulados con los controladores
reales del renderer. No es una prueba de dispositivos o servicios externos.

`suite-interface.log` recoge 404 pruebas aprobadas. La ejecución general
(`suite.log`) también ejecutó dos suites que fallan: expectativas antiguas
del fondo de IA (`adversarial_milestone2.test.js`, sobre `styles.css`) y
el protocolo nativo del micrófono (`adversarial_winhelper_voice.test.js`).
Ninguna de esas implementaciones se modifica en esta iteración.

`results.json` recoge 78 comprobaciones aprobadas, sin errores de JavaScript:
la revisión de las seis páginas en ambos temas,
navegación por ratón y teclado, actividades simultáneas, pausa, descanso,
permisos, títulos largos, suspensión y geometría compacta. Las capturas se
obtienen únicamente de la ventana de prueba, que se cierra al terminar.

Para abrir la prueba aislada: `npm.cmd run preview:studio`.
No se ha iniciado una vista previa visible ni creado un commit.
