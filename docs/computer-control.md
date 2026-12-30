# Control del computador, Clawd y dictado

## Uso

1. Reinicia Notch después de actualizar el código y WinHelper.
2. Abre IA → Chat o la caja de IA rápida. Selecciona Agy o Claude y deja marcada
   **Usar mi PC**. Agy usa el modelo elegido en Ajustes › Chat e IA o,
   en automático, el que tengas puesto en Antigravity.
3. Pide una tarea concreta, por ejemplo abrir una aplicación. El panel se contrae
   cuando comienza la primera acción para dejar el escritorio a la vista.
4. La banda de estado identifica al proveedor y la acción. **Detener** y
   **Ctrl+Alt+Esc** cancelan la tarea. Si retomas el mouse durante un movimiento
   de la IA, también se interrumpe.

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
