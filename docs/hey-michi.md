# Hey Michi

Hey Michi es el asistente por voz de Michi Premium. Dices «Hey Michi» y luego
tu orden, por ejemplo:

- «Hey Michi, pon la música» · «pausa» · «siguiente canción»
- «Hey Michi, crea una tarea: pagar el arriendo mañana a las 9»
- «Hey Michi, recuérdame llamar a mamá»
- «Hey Michi, empieza Focus» · «para Focus»
- «Hey Michi, abre Spotify»
- «Hey Michi, resume lo que copié»
- «Hey Michi, qué hora es»

Viene apagado. Se enciende en Casa › Voz y acerca de › Hey Michi.

## Cómo funciona

1. **Palabra de activación.** El ayudante de Windows (`WakeModule.cs`) escucha
   el micrófono con el detector de palabras clave de
   [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0). Todo pasa
   en el equipo: antes de oír «Hey Michi» el audio no se guarda ni sale del PC.
2. **La orden.** Al oír la frase, Michi graba la orden con el mismo Whisper
   del dictado (también local) y para cuando callas un poco más de un segundo,
   o a los 10 segundos.
3. **Entender.** `main/hey-michi-core.js` reconoce las órdenes comunes con
   reglas. Si la orden no encaja y está activado «Usar la IA para entender
   órdenes que no reconozca», se manda **solo el texto de la orden** a la IA
   rápida que ya tengas configurada (Claude, Gemini, Codex o la IA local). La
   IA solo puede elegir una acción de una lista cerrada; cualquier otra cosa
   se descarta y Michi dice que no entendió.
4. **Responder.** La respuesta sale en la isla como aviso. Si activas
   «Responder también en voz alta», la lee la voz de Windows.

Acciones permitidas: música (poner, pausar, siguiente, anterior), crear una
tarea en la Agenda, empezar o pausar Focus, abrir una app del menú Inicio,
resumir el texto copiado, decir la hora y contestar en una frase. Hey Michi no
envía mensajes, no borra nada, no compra nada y no ejecuta comandos.

«Resumir lo que copié» sí manda el texto copiado a la IA rápida: solo lo hace
cuando se lo pides.

## Indicador y pausas

- En la muesca y la píldora hay un punto verde tenue mientras Michi espera la
  palabra; late al oírte y se pone azul mientras piensa. Si el punto no está,
  el micrófono no está abierto por Hey Michi.
- Se pausa solo en modo juego, mientras dictas y si la licencia no está
  activa. Esc en la isla descarta una orden a medias.

## Modelo de activación

La primera vez, Casa muestra **Descargar modelo de activación**. Baja el
modelo `sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01` desde las
versiones públicas de sherpa-onnx en GitHub y lo descomprime con el `tar.exe`
de Windows en `%APPDATA%\Notch\models\kws`. También puedes ponerlo a mano y
escribir la carpeta en «Carpeta del modelo de activación».

La carpeta tiene que traer `encoder*.onnx`, `decoder*.onnx`, `joiner*.onnx` y
`tokens.txt`. Michi escribe las palabras clave a partir de `tokens.txt`. Si
quieres la tokenización exacta del modelo, genera un archivo con
`sherpa-onnx-cli text2token` y guárdalo como `hey-michi-keywords.txt` en la
misma carpeta; Michi lo usa en lugar del suyo.

Antes de incluir el modelo dentro del instalador, revisa su licencia en la
página del modelo.

## Sensibilidad

- **Baja:** menos falsos avisos; hay que decirlo más claro.
- **Normal:** el punto de partida.
- **Alta:** te oye desde más lejos, con más falsos avisos.

## Compilar

El ayudante usa el paquete NuGet `org.k2fsa.sherpa.onnx` (versión `1.12.*`).
`dotnet restore` lo baja con el resto al compilar `helpers/WinHelper`.

## Lo que falta probar en Windows

Esto se escribió y se probó con pruebas automáticas en Linux. Falta comprobar
en un PC con Windows:

- Que `WinHelper` compila con la versión de sherpa-onnx que resuelva NuGet.
- Que la dirección de descarga del modelo responde y trae esos archivos.
- Qué tan bien detecta «Hey Michi» con acento en español y cuántos falsos
  avisos da con cada sensibilidad.
- Que «abre …» encuentra las apps del menú Inicio y la voz de Windows lee en
  español.
