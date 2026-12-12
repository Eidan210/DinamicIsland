# Tienda de temas y accesorios (Michi Premium)

La tienda vende tres tipos de artículos para quien ya tiene Michi Premium:

- **Temas**: cambian el color de acento de la isla y de la Casa, el brillo de los ojos de la isla y los ojos del gatito.
- **Accesorios**: una figura pequeña que el gatito lleva en la cabeza, en todas sus poses.
- **Packs de temporada**: un tema, un accesorio y un estilo para el borde de la isla, juntos. Si traen fechas, en esa época salen primero en la tienda con la etiqueta «De temporada».

Se ven en **Casa › Tienda**. Cualquiera puede probar un artículo en la vista previa; para comprarlo hace falta Premium activo en ese equipo y el mismo correo con el que se compró Premium. El pago se hace en Wompi, igual que Premium, y lo comprado queda ligado a la licencia: sirve en los equipos donde esa licencia esté activa.

## Qué puede llevar un artículo

Un artículo nunca trae código, HTML, CSS ni archivos. Solo datos que Michi revisa dos veces (en el servidor al publicar y en la app al dibujar):

- Un **tema** solo lleva colores `#rrggbb` en cuatro claves: `accent` (obligatorio), `accentLight` (el acento en tema claro), `eye` (ojos de la isla) y `kittenEye` (ojos del gatito).
- Un **accesorio** solo lleva hasta 48 figuras `path`, `rect`, `circle`, `ellipse` o `polygon`, con números entre -20 y 20, colores `#rrggbb` o `none`, `stroke-width` de 0 a 2 y `opacity` de 0 a 1. El origen (0, 0) es el asiento de la cabeza del gatito; el dibujo cabe más o menos entre x -6…8 e y -6…1.

- Un **pack** lleva `colors` como un tema, un `accessory` opcional como un accesorio, `island.style` (`clasico`, `contorno` o `brillo`) y una `season` opcional con `from` y `to` en formato `MM-DD`. La temporada puede cruzar el año (`12-01` a `01-06`). Puesto, el pack manda sobre el tema y, si trae accesorio, sobre el accesorio suelto.

Todo lo demás se rechaza: scripts, enlaces, imágenes, estilos, `url(...)`, grupos, texto y comentarios.

### Packs de ejemplo

Tres packs de temporada listos para pegar en `items` (los precios en cero son a propósito; los decides tú):

```json
[
  {
    "id": "navidad-nieve",
    "kind": "pack",
    "name": "Navidad",
    "description": "Rojo de Navidad, gorrito para el gatito y un borde suave en la isla.",
    "amountInCents": 0,
    "vatInCents": 0,
    "colors": { "accent": "#ff453a", "accentLight": "#c4241b", "eye": "#ff6b61", "kittenEye": "#30d158" },
    "island": { "style": "brillo" },
    "season": { "from": "12-01", "to": "01-06" },
    "accessory": {
      "slot": "head",
      "shapes": [
        { "tag": "polygon", "points": "-1,-0.4 6.6,-0.4 4.6,-5.4", "fill": "#ff453a" },
        { "tag": "rect", "x": -1.4, "y": -0.9, "width": 8.4, "height": 1.3, "rx": 0.6, "fill": "#f5f5f7" },
        { "tag": "circle", "cx": 4.8, "cy": -5.6, "r": 0.9, "fill": "#f5f5f7" }
      ]
    }
  },
  {
    "id": "halloween-calabaza",
    "kind": "pack",
    "name": "Halloween",
    "description": "Naranja calabaza, sombrero de bruja y contorno en la isla.",
    "amountInCents": 0,
    "vatInCents": 0,
    "colors": { "accent": "#ff9f0a", "accentLight": "#b86e00", "eye": "#ffb340", "kittenEye": "#ff9f0a" },
    "island": { "style": "contorno" },
    "season": { "from": "10-15", "to": "10-31" },
    "accessory": {
      "slot": "head",
      "shapes": [
        { "tag": "ellipse", "cx": 2.8, "cy": -0.6, "rx": 5, "ry": 0.9, "fill": "#1c1c1e" },
        { "tag": "polygon", "points": "0.4,-0.9 5.2,-0.9 3.6,-6.2", "fill": "#1c1c1e" },
        { "tag": "rect", "x": 0.6, "y": -1.9, "width": 4.4, "height": 0.8, "fill": "#ff9f0a" }
      ]
    }
  },
  {
    "id": "amor-y-amistad",
    "kind": "pack",
    "name": "Amor y amistad",
    "description": "Rosa para septiembre y un corazón en la cabeza del gatito.",
    "amountInCents": 0,
    "vatInCents": 0,
    "colors": { "accent": "#ff375f", "accentLight": "#c21f43", "eye": "#ff6482", "kittenEye": "#ff375f" },
    "island": { "style": "clasico" },
    "season": { "from": "09-01", "to": "09-30" },
    "accessory": {
      "slot": "head",
      "shapes": [
        { "tag": "path", "d": "M3.2 -0.6 L0.9 -2.9 A1.3 1.3 0 0 1 3.2 -4.6 A1.3 1.3 0 0 1 5.5 -2.9 Z", "fill": "#ff375f" }
      ]
    }
  }
]
```

## Publicar la tienda

1. En el servidor, crea `store.json` en la carpeta de datos (`MICHI_DATA_DIR`), o apunta `MICHI_STORE_FILE` a otro archivo:

   ```json
   {
     "availableUntil": "2027-12-31T23:59:59-05:00",
     "license": "Uso personal en los equipos donde tengas Michi Premium activo.",
     "items": [
       {
         "id": "atardecer",
         "kind": "theme",
         "name": "Atardecer",
         "description": "Naranja cálido para la isla y el gatito.",
         "amountInCents": 0,
         "vatInCents": 0,
         "colors": { "accent": "#ff9f5a", "accentLight": "#b85a12", "eye": "#ffb86b", "kittenEye": "#ff9f5a" }
       },
       {
         "id": "mono-rosa",
         "kind": "accessory",
         "name": "Moño rosa",
         "description": "Un moño para la cabeza del gatito.",
         "amountInCents": 0,
         "vatInCents": 0,
         "accessory": {
           "slot": "head",
           "shapes": [
             { "tag": "polygon", "points": "0.5,-3 3.2,-1.6 0.5,-0.2", "fill": "#ff6fa5", "stroke": "#b8436f", "stroke-width": 0.3 },
             { "tag": "polygon", "points": "5.9,-3 3.2,-1.6 5.9,-0.2", "fill": "#ff6fa5", "stroke": "#b8436f", "stroke-width": 0.3 },
             { "tag": "circle", "cx": 3.2, "cy": -1.6, "r": 0.85, "fill": "#ffd1e3" }
           ]
         }
       }
     ]
   }
   ```

   Los precios van en centavos de peso colombiano e incluyen el IVA (`vatInCents` es la parte de IVA). Los ceros del ejemplo están ahí a propósito: los precios los decides tú. Un artículo con precio 0 no se publica.

2. Reinicia el servidor. Si un artículo tiene un error, el servidor lo deja fuera y lo escribe en el registro; los demás se publican.
3. El servidor firma el catálogo con la misma clave de las licencias (`license-private.pem`). La app solo acepta un catálogo con esa firma, así que nadie puede cambiar un color o una figura en el camino.

La tienda solo vende cuando Wompi está configurado en modo real, hay datos del vendedor, existe la clave de licencias y `availableUntil` está en el futuro. Si falta algo, la Casa muestra los artículos para probar, pero no deja comprar.

### Dibujar un accesorio

Dibuja el accesorio en cualquier editor de SVG con figuras simples (sin grupos ni estilos) y conviértelo así:

```
npm run store:svg -- mi-accesorio.svg
```

El comando imprime el bloque `accessory` listo para pegar en `store.json`, o dice qué parte no está permitida.

## Cómo funciona la compra

1. En la Casa, la persona elige el artículo, escribe su correo y marca las dos aceptaciones.
2. Michi pide el pedido a `POST /api/store/orders` con su licencia y el id del equipo. El servidor comprueba la licencia, que el equipo esté activo y que el correo sea el de la compra de Premium. El precio sale siempre del `store.json` del servidor.
3. Michi abre el comprobante privado del pedido en el navegador, con el botón **Pagar con Wompi**.
4. Cuando Wompi confirma el pago, Michi recibe de `POST /api/store/entitlements` la lista firmada de lo comprado (vale 30 días y se renueva sola) y el artículo queda disponible para **Usar**.

Un pedido de la tienda no da licencia ni descarga, y no se puede comprar dos veces el mismo artículo.

## Pendiente de tu revisión

- `landing/legal.html` todavía no menciona la tienda. Revisa qué decir sobre los artículos (qué incluyen, que se ligan a la licencia, retracto y devoluciones) antes de abrir la venta. Casa › Tienda enlaza a `legal.html#terminos`.
