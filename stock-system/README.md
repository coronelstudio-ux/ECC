# Control de Stock — Bazar y Regalos

Sistema de ventas, compras e inventario que usa tu hoja de Google **"Control de Stock"** como base de datos y
Google Apps Script como servidor. Se abre desde el navegador (PC o celular) y se protege con un código de acceso.
Montos en guaraníes con IVA incluido (10 %, 5 % y exento).

## Qué incluye

| Módulo | Detalle |
|---|---|
| Ventas | Pantalla única (Nueva venta + Historial), lector de códigos, ventas en espera, cobro rápido, cliente ocasional por defecto, ticket **sin valor fiscal** con IVA discriminado, cobro múltiple (efectivo, transferencia, tarjeta) con vuelto |
| Compras | Entrada de mercadería, costo promedio ponderado, nuevo precio con margen y aviso si el costo supera el precio, alta rápida de productos |
| Órdenes de compra | Crear, imprimir, recibir (total o parcial) y cancelar. Se generan solas desde las alertas de stock |
| Inventario | Stock, alertas de mínimo con reposición sugerida, entradas y salidas más frecuentes, movimientos, mermas y roturas, conteo físico |
| Transformación | Combinar insumos en otro producto (kits), con recetas guardadas y costo calculado |
| Devoluciones y anulaciones | De ventas (reembolso por método) y de compras (al proveedor), parciales o totales |
| Precios | Descuentos por producto, categoría o toda la tienda, 2x1 / lleva N paga M, listas de precios y precios especiales |
| Códigos de barras | Lectura con lector USB/Bluetooth, etiquetas imprimibles Code 128 (50 × 30 mm) y generador de códigos propios |
| Reportes y panel | Ventas por día, producto, categoría, cliente y método de cobro, ganancia, KPIs y gráficos |
| Auditoría y precios | Auditoría de stock (compara con los movimientos y corrige), ajuste masivo de precios con vista previa y bitácora |
| Fotos de productos | Sacar la foto con el celular o elegirla de la galería; se guarda reducida en una carpeta de tu Drive ("Control de Stock - Fotos") y se ve en el catálogo de ventas y en la lista de productos |
| Mejora de fotos con IA (opcional) | Ventana en *Configuración → Fotos e inteligencia artificial*: versión del sistema, claves de API (Gemini u OpenAI), modelo e instrucción. Deja el fondo blanco; tope de 30 fotos por día |
| Datos | Exportar/importar CSV, respaldo en Drive (manual y diario automático) |

## Instalación (una sola vez, unos 5 minutos)

1. Abrí la hoja **Control de Stock** → menú **Extensiones → Apps Script**.
2. Creá estos archivos con **exactamente** estos nombres y pegá el contenido de cada uno:
   - Script: `Code.gs` y `Manifest.gs` (este último se genera con `node stock-system/tools/gen-manifest.js` y sirve para verificar la instalación)
   - HTML: `Index`, `Styles`, `ClientCore`, `ClientSales`, `ClientStock`, `ClientAdmin`
     (en Apps Script se crean con **+ → HTML** y el nombre se escribe sin `.html`).
3. En **Configuración del proyecto** activá "Mostrar el archivo de manifiesto appsscript.json" y reemplazá su contenido por el de `appsscript.json`.
4. En el editor elegí la función `setup` y presioná **Ejecutar**. Aceptá los permisos. Esto crea todas las pestañas, el cliente
   "Cliente ocasional" y las listas Minorista/Mayorista. **El código de acceso inicial es `1234`.**
5. **Implementar → Nueva implementación → Aplicación web**, ejecutar como **tu usuario**, acceso **cualquier usuario con cuenta de Google**
   (o "Solo yo" si usás una sola cuenta). Copiá la URL y guardala como favorito o "agregar a pantalla de inicio" en el celular.
6. Entrá con `1234`, andá a **Configuración → Código de acceso** y cambialo.
7. Opcional: **Datos y respaldo → Activar respaldo diario**.

Si cambiás el código del script, volvé a implementar con **Gestionar implementaciones → Editar → Nueva versión**.

## Diseño y celular

El sistema usa una barra superior (en el celular, una barra inferior) y colores ciruela y coral. En **Ventas** hay un catálogo con fotos y categorías
(se puede pasar a lista) y el carrito a la derecha; en el celular el carrito se abre desde la barra flotante "Ver y cobrar".
Al crear un producto desde el celular, "Sacar foto" abre la cámara trasera.

## Fotos e inteligencia artificial

- Las fotos funcionan sin IA. Sin una foto, el producto muestra un cuadro de color con la inicial.
- La IA es opcional: en *Configuración → Configurar IA y fotos…* se carga la clave y se elige el servicio. Las claves se guardan en las propiedades
  del script (no en la hoja) y nunca vuelven a mostrarse. Los errores del servicio no incluyen la clave.
- **Gemini** y **OpenAI** pueden editar imágenes. **Claude (Anthropic) no genera imágenes**: su clave puede guardarse y probarse, pero no se ofrece para mejorar fotos.
- Los planes gratuitos de estos servicios suelen no incluir imágenes y los de pago cobran por uso: revisá las condiciones y los modelos vigentes
  de cada proveedor. Los llamados a las APIs están hechos según su documentación pero **no se probaron contra los servicios reales** (solo con simulación): usá "Guardar y probar" y mejorá una foto de prueba antes de depender de esto.
- La foto mejorada siempre se muestra para revisarla antes de guardar; la IA puede alterar detalles del producto.
- Las fotos se comparten por enlace (solo lectura) para poder mostrarse en el sistema. Si tu cuenta de Google bloquea eso, solo se verán desde tu misma cuenta.

## Si algo no funciona después de pegar los archivos

En el editor de Apps Script elegí la función **`verificarInstalacion`** y presioná Ejecutar (o, desde la hoja, menú *Control de Stock → Verificar instalación*).
Compara cada archivo pegado con la versión esperada y dice cuál no coincide y en qué líneas (archivo incompleto, versión anterior, nombre mal escrito).
Dentro del sistema, una franja roja arriba avisa si falta algún archivo o hay versiones mezcladas.
Después de editar cualquier `.html` hay que regenerar `Manifest.gs` (`node stock-system/tools/gen-manifest.js`); una prueba lo controla.

## Primer uso recomendado

1. **Productos**: cargalos uno a uno o importá un CSV (hay plantilla descargable en *Datos y respaldo*). Indicá categoría, costo, precio, IVA y stock mínimo.
2. **Stock inicial**: se carga al crear cada producto, o desde *Inventario → Ajustes* con el tipo "Stock inicial".
3. **Proveedores** y, si querés, **clientes** frecuentes con su lista de precios.
4. **Etiquetas**: *Productos →* tildar productos *→ Etiquetas con código de barras*.

## Cómo funciona

- **Stock**: cada operación (venta, compra, devolución, anulación, ajuste, transformación) deja un renglón en `Movimientos`; el stock actual se guarda en `Productos`.
- **Ganancia**: venta neta − costo, ambos con IVA incluido. Las ventas anuladas no cuentan y las devoluciones se descuentan.
- **Promociones**: si varias aplican a un producto se usa la más conveniente. Un precio editado a mano en el ticket respeta las promociones sobre ese precio.
- **Seguridad**: el código se guarda con hash SHA-256 y sal, la sesión dura 6 horas y se bloquea 5 minutos tras 5 intentos fallidos.
  Nadie debe editar a mano las pestañas `Movimientos`, `Ventas` y `Cobros`: son el historial.
- **Lector de códigos de barras**: se usa un lector USB/Bluetooth, que se comporta como teclado (configurarlo con Enter al final).
  En *Ventas* y *Compras* se puede escanear sin hacer clic en ningún campo; suena un aviso si el código no existe.
  `3*código` agrega 3 unidades. No hay lectura con cámara.
- **Atajos en Ventas**: F2 buscar, F4 poner la venta en espera, F9 cobrar. Las ventas en espera se guardan en el navegador (si el navegador no lo permite, solo duran mientras la pantalla esté abierta).
- **Operador**: al entrar se pregunta quién opera (nombres en *Configuración → Operadores*); queda registrado en ventas, compras, ajustes y movimientos y sale en el ticket (“Atendió”).
- **Ticket**: ancho 80 o 58 mm (*Configuración*); las reimpresiones salen con la leyenda COPIA.
- **Órdenes de compra**: la recepción puede ser parcial (estado Parcial) y la reposición sugerida descuenta lo que ya viene en camino.
- **Hojas grandes**: las pestañas se amplían solas al llegar al límite de filas de Google Sheets.

## Actualizar una versión anterior

Pegá los archivos nuevos (incluido `appsscript.json`, que agrega el permiso para conectarse a servicios externos) y ejecutá `setup` otra vez: agrega las columnas nuevas (Operador, Recibido, PrecioLista, Foto) y la pestaña `CambiosPrecio` sin borrar datos.
Volvé a implementar con una nueva versión; Google te pedirá aceptar los permisos nuevos.

## Pruebas

```bash
node stock-system/tests/server.test.js   # lógica del servidor con una hoja simulada
node stock-system/tests/ui.test.js       # interfaz completa en Chromium (requiere Playwright)
```
