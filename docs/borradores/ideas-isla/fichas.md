# Michi · 5 ideas nuevas para la isla — fichas para implementar

Rama base: `michi-rediseno-apple` (último commit revisado: 123d136). Las capturas de cada idea están en esta misma carpeta (`1-…png` a `5-…png`). Son borradores: el estilo es el de la isla nueva (dibujada en canvas en `renderer/vendor/michi-isla.js`).

## Reglas que valen para las cinco

- **Dónde se dibuja:** cada estado nuevo es un `proto` en `SHAPES` + una función en `CONTENT` de `renderer/vendor/michi-isla.js`. `renderer/modules/michi-lienzo.js` → `pick()` decide qué proto se muestra y `feed()` le pasa los datos (`d`).
- **Ancho a la medida:** los avisos chicos no tienen ancho fijo. Añadir la medida en `FIT` / `FIT_L` (michi-isla.js, sección «Avisos chicos a la medida»); `fitShape()` en michi-lienzo.js ajusta la isla y el DOM solo. Los números se miden como «8» (`as8`) para que la isla no baile.
- **Medidas comunes:** isla cerrada 36 px de alto (radio 18). Orden: icono con anillo a la izquierda (centro x+19, radio 8, trazo 2,6) · la hora (15 px, 600, x+36) · Michi en el hueco · valor a la derecha (15 px, 600, a 15 px del borde). Separación entre partes: `GAP` = 14. Isla abierta al pasar el puntero: 64 px de alto (radio 32), como Focus abierto (`FOCO`).
- **La hora:** se muestra en la isla cerrada de las actividades largas (igual que Focus). No en avisos de pocos segundos.
- **Botones dibujados:** van en `HITS[proto]` de michi-lienzo.js con las mismas medidas que el dibujo.
- **Colores:** Focus naranja `#FF9A3C`; descargas azul `#5B8CFF`; copias verde `#30D158`; temporizador turquesa `#40C8E0`; Meet `#34A853`; Teams `#7B83EB`; GitHub verdes `#0E4429 #006D32 #26A641 #39D353`.
- **Antes de entregar:** video del borrador + cuadros revisados; no quitar funciones sin preguntar; commits solo como Eidan210 (sin Co-Authored-By).

---

## 1 · Actividades en vivo

**Qué es:** la isla muestra el avance de lo que tarda (descarga, copia de archivos, `npm run build`) y avisa al terminar o si falla.

**Ya existe la lógica:** `main/plus/live-core.js` y `main/plus/live.js` (Premium). Vigilan Descargas con `fs.watch` (archivos a medias `.crdownload`, `.part`, `.partial`, `.download`, `.opdownload`) y reciben lo que mandan los scripts con `michi-actividad "Compilar" npm run build` (ver `renderer/modules/plus-terminal.js`). Ajustes: `liveActivities`, `terminalIsland` en `main/config.js`. **Falta:** dibujarlo en la isla nueva.

**Estados (capturas en 1-actividades-en-vivo.png):**

| Estado | Tamaño | Contenido |
|---|---|---|
| Cerrada, descarga | ~184×36 a la medida | anillo azul con flecha · hora · Michi · «62 %» azul |
| Cerrada, comando sin % | ~200×36 | icono terminal · hora · Michi con laptop · tiempo que lleva en naranja · barrita de luz que recorre el borde de abajo |
| Cerrada, copia | ~184×36 | anillo verde con carpeta · hora · Michi · «35 %» verde |
| Abierta (puntero) | ~340×64 | icono en círculo · nombre del archivo · «42 de 68 MB · queda 1 min» · barra de avance · Michi · botón X (cancelar) |
| Terminó | ~320×64, 4 s | check verde · «Descarga lista» · nombre y tamaño · Michi salta · botón «Abrir» |
| Falló | ~320×64, sin sonido | círculo rojo con ! · «El build falló» · comando y duración · Michi acostado · botón «Ver» |

**Detección en Windows:**
- Descargas: lo actual de `live-core` (tamaño del archivo a medias y su velocidad entre lecturas; el total solo se sabe si el navegador lo dice, si no, se muestra lo bajado sin %).
- Comandos: `michi-actividad` (ya existe). Sin % → modo cronómetro.
- Copias del Explorador: no hay API pública del progreso. Opción: copias lanzadas con `michi-actividad robocopy …` (ya soportado). Leer la ventana de copia con UI Automation sería frágil: dejarlo fuera.

**Prioridad con otras actividades:** si hay Focus, la actividad nueva sale como burbuja a la derecha (ver idea 3).

---

## 2 · Próxima reunión

**Qué es:** desde 10 min antes de una reunión, la isla cerrada muestra cuánto falta; al llegar la hora, botón «Unirse».

**Ya existe la lógica:** `main/plus/meeting-core.js` y `main/plus/meeting.js` (Premium). Elige el próximo evento de la Agenda, aviso configurable 5/10/15/30 min (por defecto 10), sigue 10 min después de empezar (`GRACE_MS`), y encuentra el enlace solo si es https de Meet, Teams, Zoom o Webex. **Falta:** dibujarlo en la isla nueva.

**Estados (2-proxima-reunion.png):**

| Estado | Tamaño | Contenido |
|---|---|---|
| Cerrada, faltan minutos | ~212×36 | cámara del color de la app en círculo · hora · Michi · «en 8 min» del color de la app |
| Cerrada, último minuto | ~190×36 | igual, con «0:48» en naranja que late |
| Cerrada, ya empezó | ~200×36 | cámara · hora · Michi saludando · botón «Unirse» (pastilla del color de la app) |
| Abierta (puntero) | ~352×76 | cuadro con cámara · título · «4:30 – 4:45 p. m. · Google Meet» · «Empieza en 8 min» · botón «Unirse» |
| A la hora | ~352×76, se abre sola 5 s | igual con brillo suave del color de la app y «Empieza ahora» |

**Detección en Windows:** la Agenda ya sincroniza calendarios (`main/calendar*.js`, cuentas en `calendar-accounts.js`). «Unirse» abre el enlace con `shell.openExternal` (solo el enlace validado por `meeting-core`). Sin enlace válido: se muestra la cuenta atrás sin botón.

---

## 3 · Temporizador y alarmas rápidas

**Qué es:** una cuenta aparte del Focus que se pide por voz o escrita: «Hey Michi, 10 minutos», «pon una alarma a las 7», con nombre opcional («10 minutos para la pasta»).

**Lo que hay:** Hey Michi (`main/hey-michi-core.js`) ya entiende Focus; no hay temporizador. La paleta «Pedírselo a Michi» es Ctrl+K (`main/plus/routines-core.js`). **Falta todo:** intención de voz, el temporizador en `main/` y su dibujo.

**Estados (3-temporizador.png):**

| Estado | Tamaño | Contenido |
|---|---|---|
| Cerrada | ~184×36 | anillo turquesa con reloj de arena · hora · Michi · tiempo que falta en turquesa |
| Abierta (puntero) | ~286×64 | anillo grande · «Pasta · 10 min» · tiempo grande (26 px, 300) · «+1» · pausar · detener |
| Llega a cero | ~340×64 | brillo turquesa · «¡Tiempo!» · nombre · «Repetir» · «Listo»; suena y la isla vibra hasta que la tocas |
| Con Focus a la vez | Focus normal + burbuja de 36 px a la derecha | la burbuja lleva el anillo turquesa (la isla ya tiene «bubble» en `Island.draw`, sin usar en la app) |
| Confirmación al pedirlo | ~300×56, 3 s | «Temporizador de 10 min» · «Te aviso a las 4:28» · check |

**Detección / lógica:**
- Voz: añadir intención en `hey-michi-core.js` (`N minutos/segundos/horas`, `alarma a las H(:MM)`, nombre opcional tras «para»). Misma frase en la paleta Ctrl+K.
- Guardar `endsAt` en disco para que sobreviva a reiniciar Michi. Varias cuentas a la vez: la isla enseña la más próxima; el resto en el panel.
- Al terminar: sonido (respetar «No molestar» de Windows si se puede leer) y notificación si la isla está oculta en pantalla completa.

---

## 4 · Racha de GitHub

**Qué es:** un cuadrito junto a la hora en la isla en reposo: verde si ya hiciste commit hoy, gris si no. Por la noche, un aviso suave si aún no.

**Lo que hay:** `main/plus/github-core.js` (Premium) ya lee la API de GitHub para PRs y revisiones. `main/plus/streak-core.js` es otra racha (la de Focus/estudio): no mezclar. **Falta:** contar commits de hoy, el cuadrito y el aviso.

**Estados (4-racha-github.png):**

| Estado | Tamaño | Contenido |
|---|---|---|
| Reposo, con commit | 176×36 (igual que reposo) | hora · cuadrito verde de 9 px (radio 2,4) a 8 px de la hora · Michi durmiendo |
| Reposo, sin commit | 176×36 | igual con el cuadrito gris `rgba(255,255,255,0.18)` |
| Aviso nocturno | ~286×36, 4 s, sin sonido | rejilla 3×3 de cuadritos · «Aún no hay commit hoy» · «12 días» en verde |
| Abierta (puntero sobre el cuadrito) | ~320×76 | «Racha de 12 días» · «Hoy: 3 commits en DinamicIsland» · la semana en 7 cuadritos · Michi saludando |
| Commit que salva el día | ~236×36, 3 s | cuadrito verde · «Racha: 13 días» · Michi celebra con destellos verdes |

**Detección:**
- Mejor sin red: `git log --since=midnight --author=<user.email> --all` en las carpetas de repos que elija en Ajustes (incluye privados y funciona sin internet). Revisar cada 10 min y al volver de reposo.
- Alternativa: API de GitHub (eventos `PushEvent` del usuario) con el token personal que ya guarda `main/plus/github.js` (cifrado con safeStorage en plus-github.json).
- Aviso nocturno: hora configurable (por defecto 9 p. m.), apagable, nunca dos veces el mismo día. No mostrar logo de GitHub: solo los cuadritos.

---

## 5 · Michi según el clima

**Qué es:** en reposo, Michi se viste según el clima de la ciudad: paraguas con lluvia, bufanda con frío, gafas de sol con calor. La temperatura en gris junto a la hora.

**Ya existe la lógica:** `main/weather.js` (Open-Meteo, sin clave, caché 15 min, timeout 10 s). Se activa con `"weather": true`; ciudad y coordenadas en `weatherCity`, `weatherLat`, `weatherLon` (por defecto Bucaramanga). **Falta:** los accesorios de Michi y el dato en la isla.

**Estados (5-clima.png):**

| Estado | Tamaño | Contenido |
|---|---|---|
| Lluvia | ~196×36 | hora · «17°» gris (13 px) · Michi con paraguas azul · gotas solo alrededor de Michi |
| Frío (< 12 °C) | ~196×36 | Michi con bufanda roja; con nieve, copitos alrededor |
| Calor (> 28 °C, despejado) | ~196×36 | Michi con gafas (`H.glasses` ya existe) |
| Noche despejada | ~196×36 | Michi durmiendo como siempre · luna pequeña |
| Abierta (puntero) | ~360×64 | «17°» grande · «Floridablanca · Lluvia» · «Máx 22° · Mín 15° · llueve hasta las 6» · Michi con paraguas |

**Detección:** códigos WMO de Open-Meteo: lluvia 51–67 y 80–82, nieve 71–77 y 85–86, tormenta 95–99. Frío/calor por `temperature_2m`. Ciudad: la de Ajustes (pedirla la primera vez; no usar la ubicación de Windows sin permiso). Refrescar cada 30 min y al volver de reposo; sin datos, Michi normal.

**Cuidado:** en reposo la isla ya tiene la hojita azul del modo eficiencia junto a la hora: la temperatura va después de la hojita si está.
