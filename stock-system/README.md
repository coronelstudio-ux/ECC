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
| Datos | Exportar/importar CSV, respaldo en Drive (manual y diario automático) |

## Instalación (una sola vez, unos 5 minutos)

1. Abrí la hoja **Control de Stock** → menú **Extensiones → Apps Script**.
2. Creá estos archivos con **exactamente** estos nombres y pegá el contenido de cada uno:
   - Script: `Code.gs`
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

Pegá los archivos nuevos y ejecutá `setup` otra vez: agrega las columnas nuevas (Operador, Recibido, PrecioLista) y la pestaña `CambiosPrecio` sin borrar datos.
Volvé a implementar con una nueva versión.

## Pruebas

```bash
node stock-system/tests/server.test.js   # lógica del servidor con una hoja simulada
node stock-system/tests/ui.test.js       # interfaz completa en Chromium (requiere Playwright)
```
