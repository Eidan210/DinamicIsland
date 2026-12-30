# Control del computador, Clawd y dictado

## Uso

1. Reinicia Notch después de actualizar el código y WinHelper.
2. Abre IA → Chat o la caja de IA rápida. Selecciona Agy o Claude y deja marcada
   **Usar mi PC**. Agy usa el modelo elegido en Ajustes › Chat e IA o,
   en automático, el que tengas puesto en Antigravity.
3. Pide una tarea concreta, por ejemplo abrir una aplicación. El panel se contrae
   cuando comienza la primera acción para dejar el escritorio a la vista.
4. Mientras la usa, una luz recorre el borde del monitor, el cursor se vuelve de
   colores con el nombre de la IA y la isla dice qué hace. **Terminar** y
   **Ctrl+Alt+Esc** cierran la tarea y su programa, y la isla solo dice «ya está
   cerrado» cuando se comprobó.
5. Si coges el mouse, vuelve a ser tuyo y la IA espera. Al soltarlo (1,2 s sin
   moverlo ni pulsar) toma otra captura y sigue.
6. Si pasan 30 s sin una señal del programa, la luz se pone ámbar, el mouse es
   tuyo y la isla pregunta: **Esperar** o **Cerrar**.

Gemini CLI y Ambos siguen disponibles para conversar. Su opción de control está
deshabilitada: solo una IA puede usar el cursor a la vez. Las conversaciones sin
acciones de escritorio no necesitan capturas.

## Comportamiento

- La herramienta admite capturas, movimiento, clic, doble clic, clic derecho,
  arrastre, desplazamiento, texto, atajos y esperas breves. Mueve el cursor real.
- Las coordenadas se calculan desde la captura más reciente y se convierten
  según el monitor y su escala de Windows. Una captura caduca en 60 segundos o
  cuando cambia la geometría del monitor.
- La sesión se reserva antes de abrir la conexión; una cancelación durante el
  arranque también la revoca. Las respuestas tardías no afectan a otra tarea.
- Bloquear o suspender Windows, perder WinHelper, cancelar o superar 10 minutos
  cierra la sesión. Al terminar se elimina la configuración temporal; Windows
  dispone de varios reintentos para liberar los archivos del CLI.
- Cada captura se entrega al CLI elegido. Notch no guarda archivos de capturas
  ni tiene un sondeo del escritorio. El contenido visible se trata como datos,
  y el asistente recibe instrucciones de limitarse a la petición del usuario.
- Ventanas elevadas o protegidas pueden rechazar la entrada. El error se muestra
  en el chat; no se simula que la acción haya ocurrido.

- El cursor de colores es el de Windows, cambiado por WinHelper (`AiCursor.cs`).
  El tuyo vuelve al soltar el mouse, al terminar, al cerrarse WinHelper y, si se
  cayó a medias, al volver a arrancar.
- La luz es una ventana aparte (`main/computer-overlay.js`) que deja pasar los
  clics, no toma el foco y no sale en las capturas que ve la IA.
- El programa de la IA queda apuntado en `chat/pc-abierto.json` mientras corre. Si
  Michi se cierra a medias, al volver a abrir se cierra solo si coinciden su
  nombre y su hora de inicio.

## Dictado y escenas

El dictado muestra duración, cancelación durante la transcripción, texto editable
y botones para copiar, pegar o abrir en IA. Un error permanece hasta 12 segundos
para poder leerlo y reintentar. Al recuperar el estado se conserva su causa para
mostrar **Configurar**, **Permisos** o **Reintentar** correctamente.

Clawd alterna escenas propias de Home, Música, IA, Focus, Portapapeles y Notas.
La reproducción musical y las tareas activas conservan sus escenas de actividad.
El brillo compacto usa un reflejo de color tenue en lugar del núcleo blanco.

## Comprobaciones de esta iteración

- Pruebas de protocolo con captura e input simulados: autorización, coordenadas,
  monitor, exclusión de acciones y sesiones, cancelación durante el arranque y
  descarte de respuestas tardías.
- Conexión real de Agy y Claude con una herramienta limitada a `status`.
  Esa prueba no captura la pantalla ni inyecta entrada.
- WinHelper publicado: consulta de estado, revocación, nueva sesión y cierre del
  proceso; sin grabación de micrófono ni acciones sobre el escritorio.
- Revisión oculta de Electron para las escenas, temas, dictado y controles.

Los resultados están en `out/section-agent-polish/`. La suite automatizada de
esta continuación excluye `adversarial_winhelper_voice.test.js`, que abre el
micrófono real. La transcripción con voz y una tarea completa en una aplicación
real quedan para la prueba interactiva del usuario.

Resultado del 14 de noviembre: **418/418 pruebas automatizadas**, **44/44
comprobaciones de interfaz** y **4/4 comprobaciones del WinHelper publicado**.
Agy y Claude completaron una llamada real a `status` cada uno; se verificó
también que sus carpetas temporales nuevas quedaran eliminadas. Compilación
Release y publicación de WinHelper terminadas sin errores ni advertencias.
