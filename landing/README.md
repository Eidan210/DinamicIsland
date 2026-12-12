# Tienda de Michi

Ejecuta desde la raíz del proyecto con Node.js 24 o superior.

```powershell
npm run landing
```

Abre [la vista local](http://127.0.0.1:4177/#pago-beta). La configuración inicial muestra la beta gratuita y el estado de preparación de Michi Premium. La referencia de unos 10 € es orientativa. El checkout muestra y cobra el total configurado en COP cuando la oferta está disponible.

## Configuración del comercio

1. [Crea y activa tu comercio con Wompi Colombia](https://wompi.com/es/co/ayuda/como-crear-cuenta). Configura el destino de los abonos en su portal y consulta las condiciones de tu cuenta.
2. Copia `landing/commerce.env.example` a `.env.landing` en la raíz. Usa las [llaves del ambiente correspondiente](https://docs.wompi.co/docs/colombia/ambientes-y-llaves/) y mantenlas en el entorno del servidor. Genera el secreto de acceso con `node -p "require('node:crypto').randomBytes(32).toString('hex')"` y consérvalo junto con tus credenciales. Cambiarlo invalida los enlaces de pedidos emitidos anteriormente.
3. Copia `landing/commerce.example.json` a `.michi-commerce/commerce.json` o a la ruta privada indicada en `MICHI_COMMERCE_FILE`. Completa el nombre, identificación fiscal, domicilio, teléfono, correos, vigencia de la política de privacidad (`AAAA-MM-DD`) y los plazos de conservación que aplicarás. Publica esos datos únicamente cuando correspondan al comercio que efectivamente atenderá las compras.
4. Completa las funciones de Premium, versión, requisitos, licencia, fecha de fin de la oferta en ISO 8601 con zona horaria y total final en COP, incluidos los impuestos aplicables. `amountInCents` y `vatInCents` se expresan en centavos. Por ejemplo, $45.000 COP se configura como `4500000` centavos. El ejemplo de conversión es independiente del precio que fijes.
5. Coloca el instalador Premium en `MICHI_PREMIUM_DIR`. Usa un nombre distinto y versionado para cada lanzamiento y conserva las versiones vendidas para pedidos existentes. El instalador de la beta pública se sirve desde `landing/assets/`. El backend sirve el instalador Premium desde almacenamiento privado tras verificar el pedido.
6. Configura un remitente verificado en [Resend](https://resend.com/docs/api-reference/emails/send-email) y sus variables de entorno. Mantén desactivado el seguimiento de clics en estos correos para que los enlaces de compra se abran directamente en la tienda. Verifica el buzón del comercio que recibirá las notificaciones de atención.

## Publicación y cobro

El sitio con tienda se ejecuta como proceso Node en un servidor con almacenamiento persistente. Configura HTTPS y apunta el proxy al proceso HTTP. Usa el origen público exacto en `MICHI_SITE_URL`, con una URL HTTPS estable. Configura el proxy para enviar en la cabecera `Host` el dominio público de la tienda. El proceso de Node acepta solicitudes dirigidas a ese dominio. Indica con `MICHI_DATA_DIR` la ruta de un volumen privado y persistente. La cuenta que ejecuta el proceso necesita acceso a ese volumen y a los instaladores Premium. Conserva copias del volumen y del secreto de acceso.

Empieza con `MICHI_CHECKOUT_MODE=sandbox` y llaves de prueba. En Wompi configura la URL de eventos del ambiente como `https://TU-DOMINIO/api/wompi/events`. Completa un pedido con los [datos de prueba de Wompi](https://docs.wompi.co/docs/colombia/datos-de-prueba-en-sandbox/), incluida la recepción del correo y la descarga. Para abrir el cobro real, configura llaves de producción y cambia a `MICHI_CHECKOUT_MODE=production`. El servidor exige HTTPS público, almacenamiento persistente, remitente, datos del comercio, una oferta vigente y un instalador privado disponible antes de mostrar la opción de compra. Cada modo usa su propia base SQLite.

Para pausar compras nuevas, cierra la oferta con su fecha de fin y conserva el modo, el volumen y los instaladores correspondientes a los pedidos existentes.

La confirmación se compara con la transacción consultada desde el servidor. Wompi recibe el instrumento de pago en su checkout. La base local conserva los pedidos, las aceptaciones, los estados del cobro, los envíos de instalador y los radicados de atención.

## Licencias y actualizaciones

1. Corre `npm run license:keys` una sola vez. Crea la clave privada Ed25519 en `.michi-commerce/license-private.pem` (o en `MICHI_LICENSE_KEY_FILE`) y escribe la pública en `package.json › michiLicenseKey`. Sube ese cambio de `package.json`; la clave privada nunca va a git. Copia la privada al volumen del servidor y guarda una copia segura: sin ella no se pueden renovar las licencias vendidas.
2. Escribe el origen público de la tienda en `package.json › michiServer` (por ejemplo `https://tu-dominio`). La app activa licencias en `/api/licenses/activate` y busca versiones nuevas en `/updates/latest.yml`.
3. Cuando un pedido queda aprobado, el correo y el comprobante muestran la clave de licencia. La persona la pega en Casa › Licencia y actualizaciones. Cada licencia sirve en 3 equipos; cada equipo recibe un permiso de 30 días que la app renueva cada 7.
4. Para publicar una versión: sube la versión en `package.json`, corre `npm run dist:update` en Windows y copia `out/updates/latest.yml` y el instalador a `MICHI_UPDATES_DIR` (o define esa variable antes del comando para que se copien). El manifiesto va firmado con la misma clave; la app rechaza instaladores sin esa firma o con otro sha512.
5. Mientras el instalador no tenga firma de código de Windows, SmartScreen puede avisar en la primera instalación. Las actualizaciones automáticas no pasan por SmartScreen porque la app las descarga y verifica sola.

## Gratis y Premium con código único

Michi se distribuye en dos instaladores:

- **Michi gratis**: `npm run build:installer`. Es el que se descarga desde la landing, sin cuenta ni código.
- **Michi Premium**: `npm run build:installer:premium`. No es público: se copia a `MICHI_PREMIUM_DIR` (con su nombre en `commerce.json › premium.file`) y solo se descarga desde el enlace privado de un pedido.

Para dar Premium sin pasar por Wompi y sin ningún servicio de pago, crea un código desde el panel local:

1. `npm run landing`. Al arrancar imprime una línea **Panel de códigos Premium (solo en este equipo)** con un enlace `…/codigos#llave=…`.
2. Abre ese enlace en el mismo computador. La llave cambia cada vez que arrancas el servidor y el panel solo responde a peticiones de este equipo (127.0.0.1); desde otra dirección no existe.
3. Escribe el correo de quien lo usará y pulsa **Crear código**. El código aparece una sola vez, con **Copiar** y **Verificar este código**.
4. En **Verificar un código** puedes comprobar cualquier código sin gastarlo: dice si es válido, si ya se canjeó (y cuándo), si está revocado o si no existe.
5. La lista de abajo muestra cada código creado (sin el código), su estado y un botón **Revocar**.

También desde la consola:

```powershell
npm run landing:admin -- codigo ana@ejemplo.com "nota opcional"
npm run landing:admin -- codigos
npm run landing:admin -- revocar MICHI-REFERENCIA
```

El código tiene la forma `MICHI-XXXX-XXXX-XXXX` (sin I, L, O ni U para no confundir letras). La base guarda solo su huella, así que se muestra una vez: cópialo en ese momento. **Sin proveedor de correo no se envía nada**: el código lo entregas tú. Si más adelante configuras `RESEND_API_KEY` y `MICHI_RECEIPT_FROM`, el panel y el comando además dejan en cola un correo con el código, el enlace a `/canjear`, el enlace privado de descarga y la clave; el texto se borra de la cola cuando el correo sale.

Con el código, la persona puede:

1. Abrir `https://tu-dominio/canjear`, escribirlo y llegar a su página privada con el botón **Descargar instalador Premium** y su clave.
2. O, si ya tiene Michi gratis, pegarlo en Casa › Premium: la app lo cambia por su licencia en `/api/codes/license` y activa Premium en ese equipo.

Cada código sirve en 3 equipos, como una licencia comprada. `revocar` lo apaga: deja de abrir la descarga y de activar equipos, y los equipos ya activados pierden Premium cuando vence su permiso (máximo 30 días). El canje admite 10 intentos por minuto por dirección.

Lo que necesita para funcionar de verdad:

- La clave de licencias: `npm run license:keys` una vez. La clave privada queda fuera de git.
- El instalador Premium en `MICHI_PREMIUM_DIR`.
- Nada más en local: si falta `MICHI_ACCESS_SECRET`, el servidor crea uno al azar en la carpeta de datos (`access-secret`, fuera de git) y lo reutiliza. En producción sí hay que darlo (32 caracteres o más).
- Para canjear desde otros computadores, el servidor tiene que estar publicado y `package.json › michiServer` debe apuntar a su dominio.
- Opcional: `RESEND_API_KEY` y `MICHI_RECEIPT_FROM` con un remitente verificado, si quieres que el correo salga solo.

## Operación

```powershell
npm run landing:admin -- pedidos
npm run landing:admin -- solicitudes
npm run landing:admin -- correos
npm run landing:admin -- estado PQR-REFERENCIA in_review "Estamos revisando tu solicitud."
npm run landing:admin -- estado PQR-REFERENCIA resolved "Te compartimos el resultado."
```

Los comandos leen la configuración del servidor. El cambio de estado guarda el radicado y deja la respuesta en la cola de correo. Para cancelaciones, devoluciones o reversión, atiende la solicitud con el comprador y tramita el movimiento en el canal que corresponda según Wompi y las condiciones vigentes.

Completa y revisa los avisos con la operación real del comercio, incluidos el tratamiento de datos, la garantía, el retracto y la facturación aplicable. El correo de pedido sirve como comprobante de la compra. Las condiciones se identifican por versión en el pedido. Conserva una copia de lo publicado cuando actualices la oferta o los avisos. [Estatuto del Consumidor](https://normograma.icfes.gov.co/compilacion/docs/ley_1480_2011.htm) · [Ley 2439 de 2024](https://normograma.superservicios.gov.co/NORMOGRAMA/compilacion/docs/ley_2439_2024.htm) · [Ley 1581 de 2012](https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=49981).

La [especificación local de la API](commerce/openapi.yaml) y `node --test test/landing-commerce.test.js` documentan el flujo verificable sin cobros reales.
