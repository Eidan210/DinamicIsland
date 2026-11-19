# Llamadas en la isla

WinHelper observa los controles accesibles de llamada de WhatsApp y Discord en Windows. Un aviso de llamada entrante muestra el nombre que exponga la aplicación, su origen y a Clawd sosteniendo un celular, con el disfraz seleccionado. Si no se expone el nombre, aparece la aplicación. Los textos de un chat o del historial, por sí solos, no generan llamadas.

La tarjeta permanece mientras Windows exponga los controles de llamada. Al pasar de responder/rechazar a colgar o desconectar, muestra «En llamada» y el tiempo desde que Notch detectó la conexión. Cuando los controles desaparecen en dos consultas consecutivas (aproximadamente 2,5 segundos), se retira y se recupera la actividad anterior.

«Ver llamada» abre la ventana detectada para contestar o colgar desde WhatsApp o Discord. La × solo oculta el aviso: no rechaza ni termina la llamada. Una actualización de esa misma llamada respeta la ocultación; una llamada nueva vuelve a mostrar la tarjeta. Con el panel abierto se presenta como una tarjeta dentro de la isla.

La detección usa UI Automation desde un hilo MTA separado, consulta como máximo una vez cada 1,25 segundos y no graba el micrófono ni instala complementos. Solo lee etiquetas de texto dentro de contenedores identificados como llamada o de un aviso emergente de llamada. Los avisos también se guardan en el centro de Notch, en memoria.

Discord puede presentar la llamada dentro de su interfaz o en una ventana compacta nativa. Se consultan todos sus botones accesibles, se revisan los contenedores de los distintos controles de llamada y, en el aviso compacto, también sus etiquetas para recuperar el nombre. Si el árbol de Chromium aún está vacío, se consulta su documento antes de repetir la búsqueda. Las acciones para responder mensajes o aceptar invitaciones no se interpretan como contestar una llamada.

Las aplicaciones deben exponer los controles accesibles. Versiones que los oculten, avisos de Windows suprimidos o ventanas ejecutadas con permisos superiores pueden impedir la detección; no es una API oficial de WhatsApp o Discord. El helper requiere .NET Desktop Runtime 8, además de los requisitos anteriores de Notch. Las llamadas que solo llegan al celular, sin aplicación del PC, no se reciben por esta vía.
