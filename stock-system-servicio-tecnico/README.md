# Control de Stock — Servicio técnico (reparación y venta de electrónicos)

Variante del sistema de stock para un **taller de reparación y mantenimiento de celulares con venta de productos electrónicos**.
Usa una hoja de Google como base de datos y Google Apps Script como servidor; se abre desde el navegador (PC o celular) con un código de acceso.
Es una copia independiente de `stock-system/`: el **stock, compras, paquetes, órdenes de compra, reportes y respaldo funcionan igual**; lo nuevo es el **servicio técnico** y el aspecto (azul marino y dorado).
Montos en guaraníes con IVA incluido.

## Servicio técnico (lo nuevo)

En **Ventas y servicios → Nuevo servicio**:

1. **Título del trabajo**, por ejemplo *Cambio de pantalla iPhone 15*, más equipo, IMEI/serie y falla o detalle (opcionales).
2. **Repuestos**: se buscan o escanean como cualquier producto. **Salen del stock** al cobrar y llevan su precio (editable en la línea). Si el trabajo fue solo mano de obra, no se agrega ninguno.
3. **Mano de obra**: un monto **siempre editable**. Se puede partir de un *trabajo frecuente* (Más → Trabajos frecuentes: nombre y mano de obra sugerida, ya vienen algunos de ejemplo) que propone título y monto.
4. **Cobro** con los mismos métodos (efectivo con vuelto, transferencia, tarjeta, mixto).
5. **Ticket**: arriba el título y los datos del equipo, debajo los **repuestos usados con su precio** y luego la **mano de obra**, el total, el IVA discriminado y el texto de **garantía** (editable en Configuración).

Reglas: la mano de obra no mueve stock, no recibe el descuento general (solo los repuestos) y tributa con el IVA configurado (10 % por defecto, en *Configuración → IVA de la mano de obra*). En los **reportes** la mano de obra aparece como categoría "Mano de obra" (ganancia del 100 %) y suma al total y al margen; si la venta se **anula**, vuelven los repuestos al stock y el servicio sale de los reportes. El **historial** se busca por título, equipo, IMEI, repuesto o cliente. Un servicio se puede poner **en espera** como cualquier venta.

No hay (todavía) órdenes de trabajo con estados (recibido / en reparación / listo): el servicio se registra y cobra al terminar el trabajo.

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

## Instalación en una cuenta nueva (una sola vez, unos 10 minutos)

El código no trae ninguna hoja ni dato de nadie: al instalarlo crea (o usa) **la hoja del Drive de quien lo instala**. Sirve igual para entregarlo a un comprador.

**1. Crear la hoja y el script** (elegí una de las dos formas):
- *Recomendada*: en Google Drive creá una hoja de cálculo nueva (por ejemplo "Control de Stock") → **Extensiones → Apps Script**. El script queda atado a esa hoja y no hay que configurar nada más.
- *Alternativa*: entrá a script.google.com → **Nuevo proyecto**. En ese caso `setup()` crea la hoja "Control de Stock" en tu Drive y la recuerda sola.

**2. Pegar los archivos** con **exactamente** estos nombres (en Apps Script: **+ → HTML**, y el nombre se escribe sin `.html`):
   - Script: `Code.gs` y `Manifest.gs`
   - HTML: `Index`, `Styles`, `ClientCore`, `ClientSales`, `ClientStock`, `ClientAdmin`
   - En **Configuración del proyecto** activá "Mostrar el archivo de manifiesto appsscript.json" y reemplazá su contenido por el de `appsscript.json`.
   - Si el negocio no está en Paraguay, cambiá el huso horario en dos lugares: `const TZ` (arriba de `Code.gs`) y `"timeZone"` en `appsscript.json`.

**3. Preparar la hoja**: elegí la función `setup` y presioná **Ejecutar** (aceptá los permisos de Google: hojas, Drive y servicios externos). Crea todas las pestañas, el "Cliente ocasional" y las listas Minorista/Mayorista. El código inicial es `1234`, pero **la app no deja usar el sistema hasta que se elija uno propio** (mínimo 6 caracteres).

**4. Verificar**: ejecutá `verificarInstalacion`; debe decir "Instalación correcta".

**5. Publicar**: **Implementar → Nueva implementación → Aplicación web**, ejecutar como **tu usuario**, acceso **cualquier usuario** (el acceso real lo protege el código). Copiá la URL; en el celular, "Agregar a pantalla de inicio".

**6. Opcional**: *Datos y respaldo → Activar respaldo diario*; en *Configuración*, cargar el nombre del negocio, RUC, medios de pago y operadores.

Si después editás el código, volvé a implementar con **Gestionar implementaciones → Editar → Nueva versión** (si no, sigue sirviendo la versión anterior).

### Lista de control para entregar a un comprador
- [ ] Los 9 archivos pegados y `verificarInstalacion` en verde.
- [ ] `SPREADSHEET_ID` vacío (`''`) y sin claves de API ni datos propios en las propiedades del script.
- [ ] Hoja nueva y vacía (no una copia de la del vendedor: tendría ventas, clientes y el código de acceso anterior).
- [ ] El comprador eligió su propio código de acceso al primer ingreso.
- [ ] Probó una venta, una compra y un respaldo.
- [ ] Sabe que las claves de IA son suyas y se cargan en *Configuración*.

## Productos que se compran por paquete

- En la ficha del producto, **"Unidades por paquete"** (por ejemplo 12). Vacío = no se compra por paquete. El stock, el costo y los reportes siempre están en **unidades**.
- **Compras (entrada y orden)**: cada línea tiene "Comprar por: Unidad / Paquete". Con *Paquete* se cargan los paquetes, las unidades que trae cada uno y el costo **del paquete**; el sistema calcula las unidades que entran al stock y el costo por unidad (5 paq × 12 u a 36.000 = 60 unidades a 3.000). Al cambiar de modo el costo se convierte solo. En el historial y en la orden impresa queda anotado "5 paq × 12".
- **Pedido de compra desde Productos**: los productos con paquete se piden por paquete (se puede pasar a unidades).
- **Ventas**: el producto se sigue vendiendo por unidad. Junto al stock aparece la etiqueta **P/12**; tocarla agrega al carrito un paquete (12 unidades) y tocar el producto agrega una unidad. No hay un precio de paquete aparte: vale unidades × precio unitario.
- **Inventario y Productos**: muestran la etiqueta P/12 y, en Inventario, cuántos paquetes completos hay ("= 5 paq y 3 u").
- Si el paquete se abre y se vende suelto no hay que hacer nada, porque el stock ya está en unidades. Para productos cuyo paquete cerrado se vende como otro artículo usá *Transformación* (receta: 1 paquete rinde 12 unidades).

## Seguridad

- El acceso es por un código que se guarda con sal y hash SHA-256 (nunca en texto). Tras 5 intentos fallidos seguidos hay bloqueo, que crece con cada tanda (5, 10, 15… hasta 60 minutos). La sesión dura 6 horas y "Salir" la invalida en el servidor.
- El código inicial `1234` no se puede conservar: la app obliga a cambiarlo. Los nuevos deben tener 6 o más caracteres y no ser triviales.
- Todo texto que se muestra se escapa (nombres, observaciones, etc.) y hay una prueba automática con textos hostiles en todas las pantallas.
- Las celdas de texto se guardan como texto (no se interpretan como fórmulas) y los CSV exportados neutralizan celdas que empiezan con `=`, `+`, `-` o `@`.
- Las claves de IA viven en las propiedades del script, no en la hoja ni en el navegador, y no se devuelven a la pantalla.
- La foto y el stock de un producto solo cambian por sus operaciones propias, no por edición o importación.
- Límites: el sistema está pensado para 1-2 usuarios con un código compartido; no hay usuarios con permisos distintos. El bloqueo por intentos es global (un atacante podría bloquear temporalmente el ingreso; el dueño siempre puede entrar desde el editor con `cambiarCodigoDesdeEditor('nuevo-codigo')`). Las fotos se comparten por enlace de solo lectura.

## Pedido de compra desde Productos

En **Productos** se marcan los artículos (casillas, "seleccionar todos los visibles" o el enlace "N bajo el mínimo: seleccionarlos"; también hay un filtro **solo bajo el mínimo**) y el botón **Pedido de compra** abre una ventana donde se ajusta proveedor, cantidad y costo de cada línea. Se crea **una orden por proveedor** (quedan en *Compras → Órdenes*, se pueden imprimir o copiar como texto para WhatsApp) y se reciben como cualquier otra orden. Es una alternativa a cargar la orden a mano en *Compras*.

## Diseño y celular

El sistema usa una barra superior (en el celular, una barra inferior) y colores ciruela y coral. En **Ventas** hay un catálogo con fotos y categorías
(se puede pasar a lista) y el carrito a la derecha; en el celular el carrito se abre desde la barra flotante "Ver y cobrar".
Al crear un producto desde el celular, "Sacar foto" abre la cámara trasera.

## Fotos e inteligencia artificial

- Las fotos funcionan sin IA. Sin una foto, el producto muestra un cuadro de color con la inicial.
- Desde la versión 2.1 la IA está apagada (ver *Novedades*). Con `IA_HABILITADA=SI`: es opcional; en *Configuración → Configurar IA y fotos…* se carga la clave y se elige el servicio. Las claves se guardan en las propiedades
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
**Nota para quien modifique el código:** Apps Script borra los comentarios `/* ... */` con un buscador simple que también se activa dentro de textos (por ejemplo `accept="image/*"` hacía desaparecer ~100 líneas). Dentro de textos escribí `\x2A` en lugar de `*` después de una barra; la prueba `apps-script-safe.test.js` lo controla.
Después de editar cualquier `.html` hay que regenerar `Manifest.gs` (`node stock-system-servicio-tecnico/tools/gen-manifest.js`); una prueba lo controla.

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

## Novedades de la versión 2.1 (diciembre de 2026)

**Cargas repetidas y datos que se pedían dos veces**
- Cada venta, compra, devolución y recepción de orden lleva un identificador propio: si se toca dos veces el botón o se corta internet y se reintenta, el servidor la registra **una sola vez**. Los botones quedan desactivados mientras se guarda.
- Compras: si la misma factura del mismo proveedor ya está cargada, avisa y pregunta antes de registrarla de nuevo.
- Compras: al elegir el proveedor avisa si tiene órdenes pendientes, con botón *Recibir* (así no se carga como compra suelta lo que ya estaba pedido).
- Productos: un código que ya existe ya no pisa al producto anterior; avisa. Importar productos sin código los reconoce por código de barras o nombre en vez de duplicarlos.
- Clientes y proveedores se pueden crear sin salir de la venta o de la compra (*+ Cliente*, *+ Proveedor*) y quedan elegidos.
- Al registrar una compra, el producto aprende su proveedor y las unidades por paquete si no las tenía.
- Producto nuevo desde una compra: no pide costo, margen ni stock inicial (los pone la compra).

**Más rápido**
- Después de guardar ya no se recarga todo: el servidor devuelve solo lo que cambió. Cambiar de pantalla muestra los datos al instante y actualiza el stock en segundo plano.
- El panel y los reportes se guardan unos minutos y se recalculan solo cuando cambia algún dato.
- El login trae los datos iniciales en la misma llamada.

**Correcciones**
- Ganancia y margen de reportes y panel ahora se calculan **sin IVA**; el IVA y los descuentos del reporte salen del detalle real de cada venta.
- Una venta con un cliente que fue borrado ya no se carga en silencio a "Consumidor final": avisa.
- Devolución de venta sin reingreso: el stock vuelve y queda anotado como merma (antes no quedaba registro).
- Anular una compra que vino de una orden reabre la orden (Pendiente o Parcial). Devolver una compra marca la compra como *Devuelta* o *Devolución parcial*.
- No se puede borrar una lista de precios que usan clientes o precios especiales.
- Al actualizar precios por porcentaje informa cuántos productos tienen precio fijo de lista y no cambiaron.
- La sesión dura 6 horas **desde el último uso** (antes cortaba a las 6 horas aunque se estuviera usando). El bloqueo por intentos fallidos tiene un tope de 15 minutos.

**Menús más simples**
- Compras: *Nueva compra*, *Órdenes* e *Historial* (el pedido sugerido se arma desde *Inventario → Reposición* o desde *Productos*).
- Inventario: *Reposición*, *Ajustes y mermas*, *Conteo físico*, *Transformar* y *Movimientos*. El stock se ve en *Productos*; la auditoría pasó a *Datos y respaldo*; *% Actualizar precios* está en *Precios y promos*.
- Formulario de producto: arriba solo nombre, código de barras, categoría y precios; el resto en *Más opciones*.
- Menú de la hoja: solo *Preparar hoja* y *Verificar instalación* (los respaldos siguen en *Datos y respaldo*).

**Propio de servicio técnico**
- Cliente que vuelve: al elegirlo en *Nuevo servicio* aparecen sus equipos anteriores (modelo e IMEI) y se completan con un toque.
- La mano de obra entra al reporte con su IVA y su ganancia sin IVA; la tasa se toma del propio ticket, así cambiar *IVA de la mano de obra* después no altera reportes viejos.

**Inteligencia artificial: apagada, no borrada**
- Todo el código de IA sigue en el sistema, pero no se muestra ni responde. Para volver a activarla: en el editor de Apps Script, *Configuración del proyecto → Propiedades del script*, agregar `IA_HABILITADA` con el valor `SI`.

### Cómo pasarlo al script
1. En el editor de Apps Script, reemplazá el contenido **completo** de cada archivo por el de esta carpeta: `Code.gs`, `Manifest.gs`, `Styles.html`, `ClientCore.html`, `ClientSales.html`, `ClientStock.html` y `ClientAdmin.html` (`Index.html` y `appsscript.json` no cambian).
2. No hace falta tocar la hoja ni ejecutar `setup`: no hay columnas nuevas.
3. *Implementar → Administrar implementaciones → Editar → Nueva versión → Implementar*.
4. Abrí la app y usá *Verificar instalación* (menú de la hoja): debe decir que todos los archivos coinciden.

## Actualizar una versión anterior

Si actualizás desde una versión previa a los paquetes, ejecutá `setup` una vez más (no borra datos): agrega los encabezados nuevos `UnidPaq` (Productos) y `Paq`, `PorPaq` (DetalleCompras y DetalleOrdenes).

Pegá los archivos nuevos (incluido `appsscript.json`, que agrega el permiso para conectarse a servicios externos) y ejecutá `setup` otra vez: agrega las columnas nuevas (Operador, Recibido, PrecioLista, Foto) y la pestaña `CambiosPrecio` sin borrar datos.
Volvé a implementar con una nueva versión; Google te pedirá aceptar los permisos nuevos.

## Pruebas

```bash
node stock-system-servicio-tecnico/tests/server.test.js   # lógica del servidor con una hoja simulada
node stock-system-servicio-tecnico/tests/ui-smoke.test.js # recorrido rápido de pantallas sin navegador (requiere: npm i jsdom)
node stock-system-servicio-tecnico/tests/ui.test.js       # interfaz completa en Chromium (requiere Playwright). Pendiente de actualizar a las pantallas de la versión 2.1
node stock-system-servicio-tecnico/tests/apps-script-safe.test.js   # simula el recorte de comentarios de Apps Script sobre los HTML
```
