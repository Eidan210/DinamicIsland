# AirPods en Notch

El botón de auriculares de la cabecera abre batería y opciones desde cualquier página. Clawd mantiene el disfraz elegido y alterna escenas musicales con cada canción, independientemente de la salida de audio.

La batería cercana se obtiene de anuncios Bluetooth pasivos de AirPods Pro 2 y Pro 2 USB-C. El escaneo dura como máximo 35 segundos y se detiene al cerrar el apartado. Los porcentajes de proximidad tienen pasos de 10 %, caducan tras dos minutos y se identifican como aproximados. El anuncio no demuestra a quién pertenecen los AirPods: si hay varias señales parecidas, Notch pide acercar el estuche y deja los valores sin lectura.

El control de ruido se integra con el servicio local NTPods mediante su [IPC público](https://github.com/arctumn/ntpods/blob/main/windows/ipc/src/lib.rs). Requiere que ese servicio y un controlador AAP compatible ya estén instalados y conectados. Notch no instala controladores ni cambia la configuración de arranque de Windows. Sin esa conexión, explica el requisito y permite abrir Bluetooth de Windows; los modos se pueden alternar manteniendo pulsado el tallo.

Los botones de ambiente, cancelación y adaptativo solo se habilitan con una sesión de control disponible. El modo activo viene del dispositivo; enviar una orden no basta para marcarla como aplicada. Un fallo, desconexión o espera de cuatro segundos devuelve un error recuperable. Apagado respeta la disponibilidad indicada por los AirPods.

La escucha del servicio empieza al abrir Notch y continúa con el panel cerrado. Si el servicio se reinicia, se vuelve a intentar la conexión con una espera gradual de 2,5 a 30 segundos. Los cambios confirmados entre ambiente, cancelación, adaptativo y apagado muestran la imagen de los AirPods y un símbolo del modo. Cambiar desde el tallo también genera el aviso. La primera lectura, las actualizaciones de batería y las reconexiones no se anuncian como cambios de modo.

Sin el servicio NTPods, Windows no entrega esta telemetría y Notch mantiene el modo como no disponible. La [instalación actual de NTPods](https://github.com/arctumn/ntpods#installing-on-windows) requiere controladores de prueba, Modo Prueba y Secure Boot desactivado. Notch no cambia esos ajustes.

La opción **Casa de Clawd → Apariencia y luz → Recoger al borde superior** viene activada. Al desactivarla, la mini isla conserva el margen del estilo elegido.
