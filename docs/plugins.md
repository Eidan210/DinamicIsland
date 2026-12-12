# Plugins, avisos desde scripts y sincronización entre PCs

Funciones de Michi Premium.

## Plugins

Un plugin es una carpeta dentro de `%APPDATA%\notch\plugins` con un archivo
`plugin.json`. Cada orden aparece en Ctrl+K.

```json
{
  "id": "mi-proyecto",
  "name": "Mi proyecto",
  "description": "Atajos del proyecto",
  "version": "1.0.0",
  "commands": [
    { "id": "repo", "title": "Abrir el repositorio", "open": "https://github.com/usuario/proyecto" },
    { "id": "build", "title": "Compilar", "subtitle": "npm run build", "run": ["npm.cmd", "run", "build"], "cwd": "C:\\proyectos\\app" }
  ]
}
```

- `id`: letras minúsculas, números y guiones (hasta 32). Igual para cada orden.
- Cada orden lleva `open` (una dirección `http` o `https`) o `run` (el programa
  y sus argumentos, cada uno por separado), nunca los dos.
- `cwd` es opcional: una carpeta completa del PC (sin rutas de red). Sin él, la
  orden se ejecuta dentro de la carpeta del plugin.
- Límites: 64 KB por archivo, 30 plugins, 12 órdenes por plugin y 20 argumentos.
- En los `.cmd` y `.bat` no se permiten los caracteres `" & | < > ^ % !`.

Los plugins llegan **apagados**. En la Casa, en Funciones Premium, ves qué abre o
ejecuta cada orden antes de activarlo. Si cambias el `plugin.json`, el plugin se
apaga solo hasta que lo vuelvas a activar. Una orden que ejecuta un programa sale
en Actividades en vivo y se corta a los 30 minutos; puede haber 3 a la vez.

## Avisos desde tus scripts

Con el servidor de IA activado, Michi crea `michi-aviso.cmd` en `%APPDATA%\notch`:

```
michi-aviso "Copia lista" "Fotos de diciembre" success
```

El tono puede ser `info`, `success` o `warning`. Por debajo es una petición al
servidor local:

```
POST http://127.0.0.1:47823/notice
Authorization: Bearer <contenido de %APPDATA%\notch\ai-token.txt>
{ "title": "Copia lista", "text": "Fotos de diciembre", "tone": "success", "id": "copia" }
```

Hasta 10 avisos por minuto. Con el mismo `id`, el aviso nuevo reemplaza al anterior.

## Sincronización entre PCs

En la Casa eliges una carpeta que ya se sincroniza sola (OneDrive, Google Drive,
Dropbox…). Michi crea dentro `Michi Sync` con un archivo por cosa: ajustes,
tareas, horario, nota rápida, enlaces y nivel del Michi. Elige la misma carpeta
en cada PC.

- Michi revisa cada 45 segundos y cuando la carpeta cambia.
- Si cambias lo mismo en los dos PCs a la vez, gana el cambio más nuevo.
- Antes de cambiar algo de este PC se guarda una copia en
  `%APPDATA%\notch\sync-copias` (las 10 últimas de cada cosa).
- No viajan: la pantalla y la posición de la isla, las rutas y dispositivos, el
  puerto del servidor local, los plugins, la dirección privada del calendario ni
  la propia sincronización.
- Michi no sube nada a internet: lo mueve tu servicio de nube.
