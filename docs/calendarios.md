# Calendarios de Outlook y Google (Michi Premium)

La Agenda puede leer y escribir en Outlook y en Google Calendar. Para eso Michi
necesita un **id de cliente** de cada proveedor. Las dos cuentas son gratis.
Mientras no estén, los botones «Conectar Outlook» y «Conectar Google» de la Casa
(Horario) salen apagados y el resto de Michi funciona igual.

## Dónde van los ids

En `package.json`, dentro de `michiOAuth`, o como variables de entorno al
compilar o al correr `npm run dev`:

| package.json | Variable de entorno |
| --- | --- |
| `michiOAuth.microsoftClientId` | `MICHI_MS_CLIENT_ID` |
| `michiOAuth.googleClientId` | `MICHI_GOOGLE_CLIENT_ID` |
| `michiOAuth.googleClientSecret` | `MICHI_GOOGLE_CLIENT_SECRET` |

El «secreto» de una app de escritorio de Google no es secreto: va dentro del
instalador y Google lo trata así. Aun así no lo subas a un repositorio público
si prefieres no hacerlo; usa la variable de entorno al compilar.

## Outlook (Microsoft Entra)

1. Entra en el centro de administración de Microsoft Entra con tu cuenta y
   abre **Registros de aplicaciones → Nuevo registro**.
2. Nombre: Michi. Tipos de cuenta: **cuentas de cualquier directorio
   organizativo y cuentas personales de Microsoft** (Michi usa el punto
   `common`, así que necesita las dos).
3. URI de redirección: plataforma **Aplicaciones móviles y de escritorio**,
   valor `http://127.0.0.1`. Microsoft acepta cualquier puerto en esa dirección,
   que es lo que hace Michi.
4. En **Permisos de API** añade de Microsoft Graph, permisos delegados:
   `Calendars.ReadWrite`, `User.Read` y `offline_access`.
5. Copia el **Id. de aplicación (cliente)** a `microsoftClientId`.

No hace falta crear un secreto de cliente: Michi usa PKCE.

## Google Calendar (Google Cloud)

1. Crea un proyecto en Google Cloud Console y activa **Google Calendar API**.
2. Configura la **pantalla de consentimiento de OAuth** como externa, con el
   nombre Michi, tu correo de soporte y los permisos `openid`, `email` y
   `.../auth/calendar.events`.
3. En **Credenciales → Crear credenciales → ID de cliente de OAuth**, elige
   **App de escritorio**. Google acepta la dirección local con cualquier puerto.
4. Copia el id y el secreto a `googleClientId` y `googleClientSecret`.

Mientras la app esté en modo de prueba solo pueden conectar las cuentas que
añadas como usuarios de prueba (hasta 100), y Google pide volver a conectar
cada 7 días. Para abrirla a todos hay que pedir la verificación de Google,
porque `calendar.events` es un permiso sensible; Google revisa la pantalla de
consentimiento, la política de privacidad y el dominio.

## Cómo sincroniza

- **Outlook:** consulta de cambios (delta) de un mes atrás a dos meses
  adelante, cada 15 minutos. Cada semana se vuelve a pedir todo.
- **Google:** relee la misma ventana cada 15 minutos.
- **Desde la Agenda:** «Nuevo evento» (botón del reloj) y tocar un evento de
  Outlook o Google para cambiarlo o borrarlo. Sin hora de inicio se crea de
  todo el día.
- **Choques:** si el evento cambió en el calendario después de la última
  sincronización, gana el cambio más reciente y la isla avisa con «Evento
  cambiado en dos sitios».
- **Focus:** con «Guardar cada bloque de Focus terminado como evento
  Concentración» (Casa › Focus), cada bloque crea un evento en el primer
  calendario conectado.

## Lo que no se pudo probar fuera de Windows

Las llamadas reales a Microsoft Graph y a Google Calendar, el cifrado de los
tokens con `safeStorage` y la apertura del navegador se probaron con
simulaciones. Antes de publicar conviene conectar una cuenta de cada tipo y
crear, mover y borrar un evento, incluido uno de todo el día en Outlook.
