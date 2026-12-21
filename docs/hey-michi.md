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
   [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0). Antes de
   escuchar iguala el volumen (`AutoGain`), así que oye igual con el micrófono
   bajito o a un metro. Todo pasa en el equipo: el audio no se guarda ni sale
   del PC; en memoria queda solo el último segundo (1,3 s).
2. **La orden.** Al oír la frase, el micrófono no se cierra: el dictado sigue
   con él y con ese último segundo, para que «Hey Michi, pon música» dicho de
   corrido llegue entero. Lo transcribe el modelo del dictado (también local),
   se quita el «Hey Michi» del principio (`trimWake`) y para cuando callas un
   poco más de un segundo, o a los 10 segundos. Lo que cuenta como «hablar» se
   compara con el ruido de fondo, no con un nivel fijo.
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
modelo `sherpa-onnx-kws-zipformer-zh-en-3M-2025-12-20` (33 MB) desde las
versiones públicas de sherpa-onnx en GitHub, comprueba su huella SHA-256 y lo
descomprime con el `tar.exe` de Windows en `%APPDATA%\Notch\models\kws`. Quien
tenía el modelo anterior (`gigaspeech`, solo inglés) recibe este solo.
También puedes ponerlo a mano y escribir la carpeta en «Carpeta del modelo de
activación».

La carpeta tiene que traer `encoder*.onnx`, `decoder*.onnx`, `joiner*.onnx` y
`tokens.txt`. El modelo escribe con fonemas, y «Hey Michi» en español no tiene
una sola forma de escribirse con los del inglés: la «ch» suena entre T, CH y
JH. Por eso `phoneticLines` (en `hey-michi-core.js`) escribe unas quince
formas, cada una con su umbral. Si quieres otras, guárdalas como
`hey-michi-keywords.txt` en la misma carpeta y Michi usará ese archivo.

Medido con cinco voces en español (sintéticas), 144 frases con «Hey Michi» y
288 frases trampa («admití que…», «a mi tía», «qué michi tan bonito»):

| | Oye «Hey Michi» | Con ruido fuerte | Salta con frases trampa |
|---|---|---|---|
| Modelo anterior | 2–6 % | – | – |
| Sensibilidad baja | 76 % | 42 % | 6 % |
| Sensibilidad normal | 83 % | 52 % | 9 % |
| Sensibilidad alta | 83 % | 57 % | 13 % |

En 7 minutos de dictado corriente no saltó ninguna vez con ninguna de las tres.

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

El código del ayudante se compiló y se probó en Linux con los modelos reales y
un micrófono simulado. Falta comprobar en un PC con Windows y voces de verdad:

- Qué tan bien detecta «Hey Michi» con tu voz y tu micrófono, y cuántos falsos
  avisos da en un día normal.
- Que `tar.exe` descomprime los dos modelos.
- Que «abre …» encuentra las apps del menú Inicio y la voz de Windows lee en
  español.
