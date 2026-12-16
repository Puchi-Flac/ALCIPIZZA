# Contrato de la API · Alcipizza v3

Fuente única de verdad entre `php-api/` (PHP + MySQL/MariaDB) y `client/` (React).
Este archivo es el contrato entre la API y el frontend: toda ruta nueva o cambiada se documenta aquí antes de usarla.

## Convenciones

- JSON en **camelCase**. Dinero en pesos colombianos como **número entero** (`28000`). Fechas en ISO 8601.
- Errores: `{ "error": "mensaje para mostrar", "code"?: "CODIGO", "detalles"?: [...] }`.
  - `400` validación (`code: "VALIDACION"`, `detalles` = issues de zod; otros 400 de reglas de negocio no traen `code`) · `401` sin sesión o sesión vencida · `403` sin permiso (`code: "PROHIBIDO"`), CSRF inválido (`code: "CSRF"`), servicio suspendido (`code: "SUSPENDIDO"`), cambio de clave pendiente (`code: "CAMBIAR_CLAVE"`) o local cerrado (`code: "CERRADO"`) · `404` · `409` conflicto · `413` cuerpo > 5 MB · `423` usuario bloqueado (`code: "BLOQUEADO"`) · `429` demasiados intentos (`code: "LIMITE"`) · `500` `"Error interno"`.
  - Mostrar siempre `error` al usuario; decidir el flujo con `status` + `code`.
- **Sesión**: cookie `alcipizza.sid` (httpOnly, SameSite=Strict, Secure en producción), guardada en la tabla `sessions`. Dura 12 h; se cierra tras 30 min sin uso.
- **CSRF**: todo `POST/PUT/PATCH/DELETE` lleva la cabecera `X-CSRF-Token` obtenida de `GET /api/auth/csrf`. Incluye `POST /api/auth/login` y `POST /api/pedidos` públicos. El token vive en la sesión: **cambia al iniciar sesión** (pedir de nuevo `GET /csrf` tras login y tras logout) y se pierde si la sesión anónima vence (30 min). Si una petición responde `403 CSRF`, pedir un token nuevo y reintentar **una** vez.
- Roles: `cocina` (administración), `mesera`, `ayudante` (ayudante de cocina: solo ve los pedidos en curso y los pasa a `preparando` y `listo`), `dev` (desarrollador). El cliente web no inicia sesión.
- Actualización: por ahora las pantallas consultan cada 5 s (la fase 6 añade tiempo real).
- **Rangos de fechas** (`?desde&hasta` en `/api/pedidos`, `/api/compras`, `/api/reportes/ventas`): formato `AAAA-MM-DD`, interpretado como día de Bogotá; `hasta` es **inclusivo** (todo ese día). `?desde=2026-11-01&hasta=2026-11-30` = noviembre completo. También se acepta un instante ISO 8601 completo (`2026-11-23T05:00:00Z`); en ese caso `hasta` es exclusivo. Fecha inválida → `400 VALIDACION`.
- **Borrado real**: `DELETE` borra la fila de la base y no se puede deshacer. No existen `?eliminados=` ni `POST /:id/restaurar`, ni `eliminadoEn`/`archivadoEn` en los DTO. Lo que ya está escrito en un pedido (nombre de plato, método de pago, mesera, etc.) se conserva como texto; el enlace con el registro borrado queda en `null`. Los reportes, facturas, pedidos, compras y bitácora ya no filtran por archivo (la columna `facturas_archivado_en` se conserva sin uso: ya no filtra nada).

## Tipos

```ts
Usuario   = { id, usuario, nombre, rol: 'dev'|'cocina'|'mesera'|'ayudante', activo, debeCambiarClave }
Variante  = { id, nombre, precio, precioPromo: number|null /* solo en /api/menu: precio con la mejor promocion de plato o categoria */ } // admin además trae multiplicador y no trae precioPromo
Extra     = { id, nombre, precio, grupo: string|null }            // mismo grupo = excluyentes
Promocion = { id, nombre, tipo: 'porcentaje'|'monto', alcance: 'plato'|'categoria'|'total', platoId: number|null,
              categoria: string|null /* nombre */, valor, montoMinimo: number|null /* solo alcance total */,
              inicio, fin /* 'AAAA-MM-DD' */, dias: number[]|null /* 0 lunes..6 domingo; null = todos */,
              horaDesde, horaHasta /* 'HH:MM' o null; si horaDesde > horaHasta cruza la medianoche */,
              activa, vigente /* calculado ahora, hora de Bogota */, etiqueta /* '10% de descuento', '$2.000 de descuento', '5% de descuento desde $50.000' */ }
Plato     = { id, nombre, emoji, imagenUrl, imagenTipo, categoria, promocion: {id, nombre, etiqueta}|null, variantes: Variante[],
              ingredientes: string[], salsas: string[], extras: Extra[],
              tipoBebida: { id, nombre, mediaUrl: string|null, mediaTipo: 'imagen'|'gif'|'video'|null }|null /* solo bebidas a la venta; media = la del TIPO */ }
              // /api/menu ordena por categoría y `orden`, pero la categoría "Bebidas" va SIEMPRE de última.
              // Una bebida a la venta es un Plato de la categoría Bebidas con `tipoBebida`; cada Variante es un tamaño ("237 ml") con su precio.
              // Para agrupar la portada: platos con `tipoBebida` se agrupan por `tipoBebida.id` (una ficha por tipo).
ItemPedido= { id, platoId, varianteId: number|null, nombre, emoji, variante, precioUnitario, cantidad /* entero 1..50 */, nota,
              extras: {id, nombre, precio}[], salsas: string[], sin: string[],
              // solo en pizzas (platos de la categoría Pizzas):
              preparacion?: string|null /* nombre de la preparación; null = completa por defecto */,
              sabores?: {platoId: number|null, nombre, fraccion: number /* 1, 0.5, 0.25 */}[],
              // solo en combos:
              comboId?: number, componentes?: ComponenteCombo[] }
ComponenteCombo = { platoId, varianteId, nombre, variante, cantidad, sin: string[], salsas: string[], nota: string }
              // precioUnitario = precio de UNA unidad: variante + suma de sus extras (en un combo, el precio del combo).
              // El importe de la línea es precioUnitario * cantidad; el total del pedido suma esos importes.
              // Todo (promociones, puntos, inventario, reportes) usa la cantidad.
              // varianteId es null solo si esa variante se borró después
              // para editar: items.map(i => ({ platoId, varianteId, extras: i.extras.map(e => e.id), salsas, sin, nota }))
Pedido    = { id, creadoEn, origen: 'web'|'mesera', mesera: {id, nombre}|null, destino, cliente,
              direccion, telefono, celular: string|null /* 10 digitos */,
              subtotal /* suma de items antes de descuentos */, descuentoPromo, promocion: {id, nombre}|null,
              costoDomicilio /* pesos sumados al total por el domicilio; 0 si el modo era informativo, el destino no era Domicilio o es un pedido anterior */,
              puntosCanjeados, descuentoPuntos, puntosGanados, editadoEn: string|null, canceladoPorCliente: boolean,
              total /* = subtotal - descuentoPromo - descuentoPuntos + costoDomicilio */, estado: 'nuevo'|'preparando'|'listo'|'entregado'|'cancelado',
              pagoEstado: 'pendiente'|'pagado', metodoPago: {codigo, nombre}|null /* el primero de `pagos` */,
              pagos: { metodoPago: {codigo, nombre}, monto }[] /* pago mixto; vacío si aún no se cobra; suma = total */, pagadoEn,
              cobradoPor: {id, nombre}|null, items: ItemPedido[] }
Insumo    = { id, nombre, tipo: 'insumo'|'salsa'|'bebida', unidad, stock, stockReferencia, costo, surtidorId: number|null,
              tipoBebidaId: number|null, tipoBebida: string|null /* nombre */, tamano: string|null /* solo bebidas: "237 ml", "1.5 L" */,
              invertido: number /* costo invertido: suma de sus compras, sin anuladas ni archivadas */,
              ultimaCompra: { fecha, cantidad, unidad, usuario /* nombre de quien la registró */ } | null }
TipoBebida= { id, nombre, mediaUrl: string|null /* /api/public/medios/tipo-bebida/{id}?v=N */, mediaTipo: 'imagen'|'gif'|'video'|null,
              orden, activo, productos /* insumos-bebida de este tipo */, platos /* fichas de venta de este tipo */ }
Surtidor  = { id, nombre, empresa, correo, telefono }
Compra    = { id, fecha, insumo: {id, nombre}, cantidad, unidad, costo, surtidor: {id, nombre}|null, registradoPor: {id, nombre}|null }
Config    = { n, w1, w2, w3, w4, tel, mesas, h: ([abre, cierra]|null)[7] /* lunes..domingo */, logo, bg,
              sonido?: 'campana'|'timbre'|'pulso'|'arpegio'|'alarma'|'u<id>' /* cocina; sin valor = 'campana'; u<id> = sonido propio */,
              sonidoPersonal?: /* igual que sonido, para ayudantes y meseras; sin valor = 'campana'. Se guarda con PUT /api/config (cocina) y lo leen por GET /api/public/config */,
              domiciliosActivos?: boolean /* sin valor = true */,
              domicilioCosto?: number /* pesos enteros >= 0; sin valor = 3000; 0 = el domicilio no tiene costo (no se muestra ni se cobra) */,
              domicilioCostoModo?: 'informativo'|'sumar' /* sin valor = 'informativo' (solo aviso en los tiques, el total no cambia); 'sumar' = el servidor suma el costo al total de los pedidos con destino Domicilio */,
              domicilioCostoTickets?: { preticket?: boolean, mesera?: boolean, tirilla?: boolean } /* en qué tiques se avisa el costo (modo informativo); sin valor = todos true; PUT combina con lo guardado */,
              ...ajustes de puntos (ver Puntos) }
MetodoPago= { codigo, nombre, numero, activo, qrUrl: string|null /* URL https o data URL png/jpeg/webp/gif, máx. 700.000 caracteres */ }
```

Los DTO ya no traen `eliminadoEn` ni `archivadoEn`: el borrado es real.

## Autenticación — `/api/auth`

| Método y ruta | Quién | Cuerpo | Respuesta |
|---|---|---|---|
| `GET /csrf` | todos | — | `{ csrfToken }` |
| `POST /login` | todos | `{ usuario, clave }` | `200 { user: Usuario }` · `401 "Usuario o contraseña incorrectos"` (mismo mensaje si el usuario no existe) · `423 BLOQUEADO` tras 5 fallos (bloqueo 15 min) · `429 LIMITE` límite por IP (20 intentos fallidos / 15 min) · `403 SUSPENDIDO` si la suscripción está inactiva y el rol no es `dev` |
| `POST /logout` | con sesión | — | `{ ok: true }` |
| `GET /me` | con sesión | — | `{ user: Usuario }` · `401` |
| `PUT /perfil` | con sesión (cualquier rol) | `{ usuario?, nombre?, actual }` | `{ user: Usuario }`. Cambia el propio usuario (se guarda en minúsculas) o nombre; la sesión sigue. `401` si `actual` no es correcta · `409` usuario repetido · `400 VALIDACION` |
| `POST /cambiar-clave` | con sesión | `{ actual, nueva }` (nueva ≥ 8, distinta de la actual) | `{ ok: true }` y `debeCambiarClave=false`; cierra las demás sesiones de ese usuario (la actual sigue). Errores: `400 VALIDACION` si `nueva` < 8 o igual a la actual · `401 { error: "La contraseña actual no es correcta" }` si `actual` no coincide (la sesión **no** se cierra; no tratar este 401 como sesión vencida) |

Mientras `debeCambiarClave` sea `true`, el resto de la API para ese usuario responde `403 { code: "CAMBIAR_CLAVE" }` (salvo `/me`, `/logout`, `/cambiar-clave`, `/csrf`).

## Público (sin sesión)

| Método y ruta | Respuesta |
|---|---|
| `GET /api/public/config` | `{ config: Config, pagos: MetodoPago[] /* solo activos */, abierto: boolean, suscripcionActiva: boolean, promociones: {id, nombre, etiqueta, montoMinimo}[] /* vigentes de alcance total, para mostrar el banner */, puntos: { activo, porMil, puntosCanje, descuentoCanje } }` |
| `GET /api/menu` | `Plato[]` (solo activos, ordenados por categoría y orden). `ingredientes` y `salsas` son nombres (los mismos que van en `sin`/`salsas` del pedido). `disponible: false` = agotado hoy: sigue en el menú, pero crear, cotizar o editar un pedido que lo agregue (suelto, como sabor de pizza o dentro de un combo) responde `409 { error: "<Nombre> está agotado" }`; al editar se pueden mantener las unidades que el pedido ya tenía. `PlatoAdmin`, los tipos de `/api/public/pizzas` y los `componentes` de los combos también traen `disponible` |
| `POST /api/pedidos` | ver **Pedidos** |
| `POST /api/pedidos/cotizar` | mismo cuerpo que `POST /api/pedidos` (basta `items`; `canjearPuntos > 0` → `403 PUNTOS_SOLO_CAJA`) → `{ subtotal, descuentoPromo, promocion: {id, nombre}|null, puntosCanjeados, descuentoPuntos, costoDomicilio, total }`. Si el cuerpo trae `destino: "Domicilio"` y el modo es `sumar`, `costoDomicilio` y `total` incluyen el costo (si no, `costoDomicilio` = 0). No guarda nada; calcula igual que el pedido. Sin sesión: 120 por minuto por IP (`429`). |
| `POST /api/pedidos/:id/cancelar` | cuerpo `{ token }` (el de la tirilla). El cliente cancela su pedido: solo web, solo si `estado='nuevo'`. Devuelve el `Pedido` con `estado='cancelado'` y `canceladoPorCliente=true`. Token malo, ausente, de otro pedido o pedido del personal: `404`. Ya no está en `nuevo`: `409 NO_EDITABLE`. Repone inventario si estaba descontado y ajusta puntos. |
| `PUT /api/pedidos/:id/cliente` | cuerpo = el de `POST /api/pedidos` (web, se reenvían todos los campos) + `token`. El cliente edita su pedido: solo si `estado='nuevo'` y `pagoEstado='pendiente'` (`409 NO_EDITABLE` si no). Reemplaza los ítems, recalcula promoción y puntos, conserva el mismo token y marca `editadoEn`. `canjearPuntos > 0` → `403 PUNTOS_SOLO_CAJA`; si no viene o es 0, conserva los puntos que ya había canjeado. Mismas reglas de validación, domicilios apagados (`409 DOMICILIOS_APAGADOS`) y token (`404`). |
| `GET /api/public/puntos/:celular` | `{ celular, activo, saldo, puntosCanje, descuentoCanje }`. Solo devuelve el saldo del celular consultado (nunca nombre ni movimientos); celular no válido `400`; sin puntos `saldo: 0`. Límite de consultas por IP (`429`). |
| `GET /api/pedidos/:id?token=...` | `Pedido` si el token es el del pedido; si no, `404`. Sin `token`, funciona para una sesión de cocina o mesera. |

## Pedidos

`POST /api/pedidos` — cliente web (sin sesión) o mesera:
```json
{ "destino": "En el local" | "Domicilio" | "Recoger en local" | "Mesa 3",
  "mesa": 3, "cliente": "Juan", "direccion": "Cra 1 #2-3", "telefono": "3001234567",
  "metodoPago": "nq",
  "items": [ { "platoId": 1, "varianteId": 2, "cantidad": 2, "extras": [4], "salsas": ["Ketchup"], "sin": ["Tomate"], "nota": "bien asada" },
             { "comboId": 5, "cantidad": 3 } ] }
```
- **`cantidad`** (opcional, entero **1 a 50**, por defecto 1) en cada ítem: platos, bebidas y combos, en `POST /api/pedidos`, `PUT /api/pedidos/:id`, `PUT /api/pedidos/:id/cliente` y `POST /api/pedidos/cotizar`. Otro valor (0, 51, decimal, texto) → `400 VALIDACION "La cantidad debe ser un número entero entre 1 y 50"`. El servidor multiplica por la cantidad: importe de la línea, `subtotal`/`total`, promociones (el monto en pesos rebaja por unidad; el porcentaje va sobre el importe), puntos ganados, descuento de inventario (ingredientes, salsas, extras, combos y bebidas) y todos los reportes (`cantidad` en `porPlato`/`porTamano` y `unidades` de combos cuentan unidades, no líneas).
- El servidor **recalcula** precios (variante + extras) e ignora cualquier precio del cliente. Valida que variante, extras, salsas e ingredientes pertenezcan al plato.
- `precioUnitario` de cada ítem = precio de **una unidad** (variante + extras elegidos); `subtotal` = suma de `precioUnitario * cantidad`.
- Web: `cliente` es **obligatorio**; `metodoPago` debe ser un método **activo**. `destino` en `En el local` (exige `mesa` entre 1 y `config.mesas`), `Domicilio` (exige `direccion` y `telefono`) o `Recoger en local` (exige `telefono`). Se guarda como `"En el local · Mesa 3"` cuando aplica.
- Mesera (y cocina): `destino` libre (`"Mesa 3"`, `"Domicilio"`, `"Barra"`…), `origen='mesera'`, se ignora `metodoPago` (se fija al cobrar). `cliente`, `direccion` y `telefono` son opcionales. `mesa` es opcional; si llega, o si `destino` es `"Mesa N"`, se valida que esté entre 1 y `config.mesas` (`400` si no) y que ambos coincidan; con `destino: "Mesa"` + `mesa: 2` se guarda `"Mesa 2"`. `dev` no crea pedidos (`403`).
- `celular` (opcional, web y mesera): se normaliza (acepta `+57`, espacios y guiones) a 10 digitos que empiezan por 3; si no es valido `400`. Identifica al cliente en los puntos. `canjearPuntos` (opcional, entero >= 0, multiplo de `config.puntosCanje`): **solo el personal** (mesera o cocina) puede enviarlo > 0 al crear o editar un pedido; en un pedido web, en `PUT /api/pedidos/:id/cliente` y en `POST /api/pedidos/cotizar` responde `403 PUNTOS_SOLO_CAJA` (el cliente canjea en caja, vía `POST /api/pedidos/:id/pago`). Exige `celular`, programa activo y saldo suficiente. Errores de canje con `code`: `PUNTOS_INACTIVOS` 400, `PUNTOS_INVALIDOS` 400 (no es multiplo), `PUNTOS_INSUFICIENTES` 409, `PUNTOS_EXCEDEN` 400 (el descuento supera el total).
- Descuentos (todo lo calcula el servidor, el cliente no envia montos): `subtotal` = suma de `precioUnitario * cantidad`; se aplica **una sola promocion** vigente (la que mas rebaja, no se acumulan; por plato/categoria el porcentaje va sobre los ítems que coinciden y el monto en pesos es **por unidad**; al total solo si `subtotal >= montoMinimo`); luego el canje de puntos (`puntosCanjeados / puntosCanje * descuentoCanje`) sobre el total ya rebajado. Ningun descuento deja el total en negativo. Valen para web y mesera.
- Respuesta `201 { pedido: Pedido, token?: string }`. `token` (solo web) es el código privado para ver la tirilla: `/tirilla/:id?token=...`. En la base se guarda su SHA-256.
- Web con suscripción inactiva: `403 SUSPENDIDO`; local cerrado según `config.h` (hora de Bogotá): `403 CERRADO`. Límite: 10 pedidos web por IP cada 10 min (`429 LIMITE`; no aplica con sesión).

| Método y ruta | Quién | Cuerpo / query | Respuesta |
|---|---|---|---|
| `GET /api/pedidos` | cocina, mesera, ayudante | `?desde=ISO&hasta=ISO&estado=` (por defecto: hoy) | `Pedido[]` (más recientes primero). La mesera ve todos los del día. El **ayudante** solo recibe los pedidos en `nuevo`, `preparando` o `listo` y cada uno viene reducido: `{ id, creadoEn, origen, mesera, destino, cliente, editadoEn, canceladoPorCliente, estado, items }` con los ítems sin precios (`id, platoId, nombre, emoji, variante, cantidad, nota, salsas, salsasQuitadas, sin, comboId, componentes, preparacion, sabores` y `extras: [{ nombre }]`); sin totales, teléfono, dirección, método de pago ni puntos. |
| `PUT /api/pedidos/:id` | mesera (solo los suyos, si no `403`), cocina (cualquiera, también web) | igual que el POST con las reglas de mesera | `Pedido` · solo si `estado='nuevo'`; si no, `409`. Conserva `origen` y el token de la tirilla. |
| `PATCH /api/pedidos/:id/estado` | cocina: cualquier transición; ayudante: solo a `preparando` o `listo`, y nunca sobre un pedido `entregado` o `cancelado` (otra → `403 PROHIBIDO`); mesera: `nuevo→cancelado` (solo los suyos) y `listo→entregado` (cualquiera); otra → `403 PROHIBIDO` | `{ estado }` | `Pedido`. Al pasar a `preparando`, `listo` o `entregado` **descuenta el inventario** una sola vez por pedido. Cancelar o volver a `nuevo` **no** devuelve inventario. `409` si el estado cambió mientras tanto. Al pasar a `cancelado` se devuelven los puntos canjeados y se quitan los ganados (una vez por cancelacion). |
| `POST /api/pedidos/:id/pago` | mesera, cocina | **Un método:** `{ metodoPago, celular?, canjearPuntos? }`. **Pago mixto:** `{ pagos: [{ metodo, monto }], celular?, canjearPuntos? }` (1 a 8 pagos; `metodo` = código de un método **activo**, sin repetir; `monto` > 0, hasta 2 decimales). Si viene `pagos`, se ignora `metodoPago`. | `Pedido` con `pagoEstado='pagado'`, `pagos` (una fila por método), `metodoPago` (= el primero de `pagos`, por compatibilidad), `pagadoEn`, `cobradoPor`, `celular`, `puntosCanjeados`, `descuentoPuntos` y el `total` final. «Un método» equivale a `pagos: [{ metodo: metodoPago, monto: total }]`. **La suma de los montos debe ser exactamente igual al `total` final** (ya con promoción y canje de puntos): si no, `400 { code: "PAGOS_NO_CUADRAN", error: "La suma de los pagos ($X) debe ser igual al total ($Y)" }` y no se mueve nada. Otros errores: `400` método no válido/inactivo, repetido, monto 0 o negativo, `pagos` vacío o `celular` inválido · `409` si ya estaba pagado. Es el único lugar donde el cliente canjea puntos (en caja). Todo ocurre en una sola transacción: guarda el `celular`, valida y descuenta los puntos (`canjearPuntos` múltiplo de `puntosCanje`; reemplaza cualquier canje previo del pedido), recalcula `descuentoPuntos` y `total` (nunca menor que 0, después de la promoción), valida la suma de pagos, marca el pago, guarda `pedido_pagos` y suma `floor(total final / 1000) * puntosPorMil` puntos (`puntosGanados`) si hay `celular`, el programa está activo y el pedido no está cancelado. Si algo falla no se mueve ningún punto. Errores de canje: `PUNTOS_INACTIVOS` 400, `PUNTOS_INVALIDOS` 400, `PUNTOS_INSUFICIENTES` 409, `PUNTOS_EXCEDEN` 400. |

Descuento de inventario (igual que `descontar()` en la app original): por cada ítem, los ingredientes del plato que no están en `sin` × `multiplicador` de la variante, convertidos a la unidad del insumo (g↔kg↔lb, ml↔L, und); 15 g por cada salsa; y la cantidad de cada extra. El stock nunca queda negativo.

## Administración (rol `cocina`)

| Recurso | Rutas |
|---|---|
| Platos | `GET /api/admin/platos` → `PlatoAdmin[]` (incluye inactivos) · `POST` (`201`) · `PUT /:id` (conserva `disponible`) · `PUT /:id/disponible { disponible: boolean }` → `PlatoAdmin` (Disponible / Agotado del día, platos y bebidas; cocina; `400 VALIDACION` si no es booleano, `404`) · `DELETE /:id` → `{ ok: true }` (**borrado real**: se llevan sus variantes, ingredientes, salsas y extras; los pedidos ya hechos conservan el nombre y `platoId` queda en `null`) |
| Extras | `GET /api/admin/extras` · `POST` (`201`; `409` si el nombre ya existe) · `PUT /:id` (parcial) · `DELETE /:id` → `{ ok: true }` (borrado real; los pedidos ya hechos conservan el nombre) — cuerpo y respuesta `{ id, nombre, insumoId, cantidad, unidad, precio, grupo }` |
| Insumos | `GET /api/insumos` · `POST` (`201`; `409` si el nombre ya existe) · `PUT /:id` (parcial) · `DELETE /:id?forzar=1` → `{ ok: true }` (**borrado real**, junto con sus compras). Si lo usan platos y no viene `?forzar=1` → `409 { error: "No se puede borrar: lo usan los platos A, B", code: "EN_USO", detalles: [{ platoId, plato }] }`; con `forzar=1` se quitan esos ingredientes de las recetas y se deja bitácora · unidades básicas `und`, `g`, `kg`, `lb`, `L` (Litros), `ml` más las medidas propias de `/api/unidades` (ver abajo) · cada insumo trae `ultimaCompra` (columnas "Ingresó / Registró") e `invertido` (costo invertido del producto, suma de sus compras) · **Bebidas:** `tipo: 'bebida'` exige `tipoBebidaId` (un tipo existente) y `tamano` (texto, máx. 40) → si faltan `400 VALIDACION`; la `unidad` de una bebida es **siempre `und`** (el servidor la fuerza); en `insumo`/`salsa` `tipoBebidaId` y `tamano` se guardan vacíos. Si el insumo-bebida lo usa una variante de plato, `DELETE` responde `409 EN_USO` (también con `?forzar=1`) hasta quitar ese tamaño |
| Surtidores | `GET /api/surtidores` · `POST` (`201`; `409` si el nombre ya existe) · `PUT /:id` · `DELETE /:id` → `{ ok: true }` (borrado real; los insumos que lo tenían quedan sin surtidor) |
| Compras | `GET /api/compras?desde&hasta` → `Compra[]` (más recientes primero, máx. 1000) · `POST /api/compras { insumoId? , nuevoInsumo?: {nombre, tipo: 'insumo'|'salsa'|'bebida', unidad?, tipoBebidaId?, tamano?}, cantidad > 0, unidad, costo, surtidorId? }` (exactamente uno de `insumoId`/`nuevoInsumo`) → `201 Compra`. Suma la cantidad al stock y al stock de referencia (con conversión g↔kg↔lb), y actualiza `costo` y `surtidorId` del insumo. `400` si la unidad no es compatible (p. ej. `und` con `kg`, o `L` con `g`). Unidades: masa `g`/`kg`/`lb` y volumen `ml`/`L` se convierten dentro de su grupo (1 kg = 1000 g, 1 lb = 453,592 g, 1 L = 1000 ml); `und` solo con `und`. Si `nuevoInsumo.nombre` ya existe lo usa. · `DELETE /api/compras/:id` (cocina) → `{ ok: true }`: **borra la compra** y resta del stock y del stock de referencia lo que sumó (sin bajar de 0); deja bitácora; `404` si no existe. |
| Ajustes | `GET /api/config` · `PUT /api/config` (Config parcial; responde la Config completa). Reglas: `mesas` entero 0..200, `h` exactamente 7 entradas (lunes..domingo) de `[abre, cierra]` con horas 0..24 o `null`, `logo`/`bg` texto ≤ 3 MB (URL o data URL); claves desconocidas → `400` · `sonido` y `sonidoPersonal` (aviso de ayudantes y meseras; cada uno es uno de los 5 ids o un sonido propio `u<id>` existente, si no `400`; `DELETE /api/sonidos/:id` los devuelve a `campana` si lo usaban; `GET /api/sonidos/:id/audio` lo pueden pedir también `mesera` y `ayudante`, el resto de `/api/sonidos` es solo cocina) y `domiciliosActivos` (boolean) se guardan aquí y también salen en `GET /api/public/config` · con `domiciliosActivos=false`, `POST /api/pedidos` **web** con `destino: "Domicilio"` responde `409 { code: "DOMICILIOS_APAGADOS" }` (mesera y cocina no se ven afectadas; el cliente debe ocultar la opción) · `GET /api/metodos-pago` (todos, también inactivos) · `POST /api/metodos-pago { nombre, numero?, activo? = true, qrUrl? }` → `201 MetodoPago` (el `codigo` lo genera el servidor a partir del nombre; `409` si ya existe) · `PUT /api/metodos-pago/:codigo { nombre?, numero?, activo?, qrUrl? }` (`qrUrl: null` quita la imagen; tipo o tamaño no válido → `400 VALIDACION`; el cliente ve el QR en `GET /api/public/config` → `pagos[].qrUrl`) → `MetodoPago` (`404` si no existe) · `DELETE /api/metodos-pago/:codigo` → `{ ok: true }` (borrado real; los pedidos ya cobrados conservan el nombre del método y su enlace queda en `null`) |
| Reportes | `GET /api/reportes/ventas?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (por defecto: hoy; `hasta` inclusivo) → `{ total, pedidos, cobrado, porCobrar, comprasWeb, porPlato: [{nombre, cantidad, total}], porTamano: [{nombre, variante, cantidad, total}] /* por plato y tamaño, sin combos */, porMetodo: [{metodo, total}], porDia: [{fecha: 'AAAA-MM-DD', total}], compras }`. Solo pedidos no cancelados. `cobrado` = total de los pagados; `porCobrar` = `total - cobrado`; `comprasWeb` = número de pedidos web; `porMetodo` lee de los pagos (`pedido_pagos`): un pedido cobrado con varios métodos suma cada monto a su método; un pedido sin cobrar cuenta por su total con el método que eligió el cliente (web) o como `'Sin método'`; `compras` = suma de costos de compras del rango. Ticket promedio = `total / pedidos` (lo calcula el cliente). |
| Facturas | `GET /api/facturas?desde&hasta&q&pagina=1&porPagina=20` (cocina) → `{ total, pagina, porPagina, paginas, facturas: Pedido[] }`. Una factura (tirilla) por pedido, **incluidos cancelados**, más recientes primero; cada una trae todo el detalle para pintar el recibo. No salen las que se ocultaron con "Archivar facturas". `desde`/`hasta` como en el resto de rangos (sin fechas: todo el historial). `q` busca por número de pedido (`12` o `#12`), cliente, teléfono, celular o destino. `pagina` ≥ 1, `porPagina` 1..100; valores fuera de rango → `400 VALIDACION`. |
| Reiniciar reportes | `POST /api/admin/reiniciar-reportes { confirmar: "BORRAR" }` (solo cocina) → `{ ok: true, pedidos, compras }` (cantidades **borradas**). **Borrado real**: elimina los pedidos cerrados (`cancelado`, o `entregado` y `pagado`) junto con sus ítems, y todas las compras. No toca menú, insumos, stock, usuarios, ajustes, promociones, combos ni puntos. Los pedidos en curso y los entregados sin pagar quedan intactos. Deja una fila en bitácora: "Reinició los reportes". Sin `confirmar` exacto → `400 VALIDACION`. Cocina cobra desde Facturas/Pedidos con `POST /api/pedidos/:id/pago`, igual que la mesera. |
| Promociones | `GET /api/promociones` → `Promocion[]` · `POST` (`201`) · `PUT /:id` (parcial, `404` si no existe) · `DELETE /:id` → `{ ok: true }` (borrado real; deja de aplicar y sale de `/api/public/config`; los pedidos que la usaron conservan el nombre y el descuento) · `POST /api/admin/promociones/reiniciar { confirmar: "BORRAR" }` → `{ ok: true, pedidos, combos }` (solo cocina): **borrado real, sin fecha de corte**, de lo que alimenta `GET /api/promociones/estadisticas`, **solo en pedidos cerrados** (cancelados, o entregados y pagados): los pedidos en curso o por cobrar no se tocan (así, si se cancelan después, el inventario se repone con su combo y su personalización intactos). En los pedidos cerrados deja `promocion_id`/`promocion_nombre` en `NULL` y `descuento_promo` en 0 (`pedidos` = afectados); en los combos vendidos borra el registro de venta (`combo_id` en `NULL` y la copia de componentes con su personalización; `combos` = ítems afectados). La línea del combo sigue en la factura con su nombre y precio, y `subtotal`/`total` de cada pedido no cambian. No toca las promociones ni los combos configurados. Después, `promociones` (pedidos, descuento, ingresos, `porPromocion`) y `combos` (unidades, ingresos, estrella, `porCombo`) quedan en cero; `pedidos` y `ventas` del panel siguen siendo las ventas totales (no se borran pedidos). Se elimina la clave `promos_reinicio` de config. Sin `confirmar` exacto → `400 VALIDACION`. Cuerpo: `{ nombre (1..80), tipo, alcance, platoId (alcance plato), categoria (nombre, alcance categoria), valor (> 0; porcentaje <= 100), montoMinimo? (solo alcance total), inicio, fin (inicio <= fin), dias?: number[]|null, horaDesde?, horaHasta? (van juntas), activa? = true }`. `400 VALIDACION` si algo no cumple; `404` si no existe. Una promocion solo aplica si `vigente` (activa, dentro de fechas, dia y franja horaria en hora de Bogota). |
| Puntos | `GET /api/puntos/clientes?q=` → `[{ celular, nombre, saldo, actualizadoEn }]` (mayor saldo primero, max. 200) · `GET /api/puntos/clientes/:celular/movimientos` → `{ celular, nombre, saldo, movimientos: [{ id, pedidoId, tipo: 'ganado'|'canjeado'|'devuelto'|'revertido', puntos /* con signo */, creadoEn }] }` (`404` si no hay cliente). Solo cocina. |
| Clientes (puntos) | `PUT /api/admin/clientes/:celular { nombre?, celular? }` (solo cocina; el `:celular` identifica al cliente; acepta `+57`, espacios y guiones) → `{ celular, nombre, saldo, actualizadoEn }`. Al menos uno de los dos campos; `nombre` vacío o `null` lo borra; si cambia el `celular` sus movimientos y pedidos pasan al número nuevo. `400 VALIDACION` (celular inválido, sin campos), `404` cliente inexistente, `409 CELULAR_REPETIDO` si el número nuevo ya es de otro cliente. · `DELETE /api/admin/clientes/:celular` → `{ ok: true }` (**borrado real**: el cliente, su saldo y todos sus movimientos; los pedidos ya cobrados conservan el celular escrito en la factura y a los pendientes se les quita para que el cobro no lo cree de nuevo); `404` si no existe. · `POST /api/admin/puntos/reiniciar { confirmar: "BORRAR" }` → `{ ok: true, movimientos, clientes }` (solo cocina): borra todos los movimientos y deja todos los saldos en 0 conservando los clientes; sin `confirmar` exacto → `400 VALIDACION`. |
| Combos | `GET /api/combos` → `Combo[]` · `POST` (`201`) · `PUT /:id` · `DELETE /:id` → `{ ok: true }` (borrado real; los pedidos que lo incluyeron conservan su nombre y componentes). Cuerpo: `{ nombre (1..80), descripcion?, precio (> 0), platos: [{ platoId, varianteId, cantidad (1..20) }] (>= 1, sin repetir plato+variante, platos y variantes existentes), fechaLimite?: "YYYY-MM-DD"|null, activo? = true, media?: data URL|null }`. `Combo` = `{ id, nombre, descripcion, precio, activo, vigente, fechaLimite, ahorro, precioNormal, mediaUrl, mediaTipo: "imagen"|"gif"|"video"|null, componentes: [{ platoId, varianteId, nombre, variante, cantidad }] }`. `media` (imagen, GIF o video MP4/WEBM) se guarda **en la base** como data URL; máximo 8 MB (`400` con el mensaje) y el cuerpo de `/api/combos` y `/api/promociones` admite hasta 12 MB (`413` si se pasa). Solo cocina. |
| Estadísticas de promociones | `GET /api/promociones/estadisticas?desde=&hasta=` → `{ promociones: { pedidos, descuentoTotal, porcentajePedidos, ticketPromedioConPromo, ticketPromedioSinPromo, porPromocion: [{ promocionId, nombre, pedidos, descuento, ingresos }] }, combos: { unidades, ingresos, porcentajeVentas, estrella: { comboId, nombre, unidades, ingresos, mediaUrl, mediaTipo }|null, porCombo: [{ comboId /* null si el combo se borró */, nombre, unidades, pedidos, ingresos, eliminado }] } }`. Solo cocina. |
| Estadísticas de puntos | `GET /api/puntos/estadisticas` → `{ activo, emitidos, canjeados, saldoTotal, clientes, clientesActivos, diasActivos, top: [{ celular, nombre, ganados, canjeados, saldo }], recientes: [{ id, celular, nombre, tipo, puntos, pedidoId, creadoEn }] }`. Solo cocina. |
| Bitácora | `GET /api/bitacora?limit=200` (1..1000) → `[{ id, fecha, usuario, nombre, accion, ip }]` más recientes primero (cocina y dev). El cliente web aparece como `usuario: 'cliente'`. |

```ts
PlatoAdmin = { id, nombre, emoji, imagenUrl, imagenTipo, categoria, activo, orden, tipoBebidaId: number|null,
               variantes: {id, nombre, precio, multiplicador, insumoId: number|null /* solo bebidas */}[],
               ingredientes: {insumoId, nombre, cantidad, unidad|null, unidadInsumo}[],
               salsas: {insumoId, nombre}[], extras: {id, nombre, precio, grupo}[] }
// `unidad` NULL = misma unidad del insumo (`unidadInsumo`); `imagenUrl` admite una dirección http(s) o una data URL de foto (PNG, JPG, WEBP), GIF o video corto (MP4, WebM) de hasta 8 MB (≈ 11,2 millones de caracteres); al leer, una data URL se devuelve como ruta corta `/api/public/medios/plato/{id}?v=N` (con `imagenTipo`: `imagen`, `gif` o `video`), y si se guarda esa misma ruta del plato la imagen no cambia; si pasa de 8 MB → `400 "El archivo es demasiado grande (máximo 8 MB)"`, y si la solicitud completa pasa de 12 MB → `413`; un formato distinto → `400 "Formato no válido"`.
// Pizzas: categoría "Pizzas" → un plato por tipo ("Pizza Hawaiana") → tamaños = variantes ligadas a un tamaño de pizza (`pizzaTamanoId`; ver "Pizzas"). Los 7 tipos se siembran inactivos, con sus ingredientes y con el precio del tamaño.
// En un tipo de pizza el cuerpo de POST/PUT ignora `variantes` (precio, consumo y nombre salen de los tamaños activos; se conservan solo las variantes antiguas sin tamaño que el cuerpo mande con su `id`) e ignora `salsas` (las pizzas no llevan salsas).
// Un plato activo no puede tener un tamaño con precio 0 → `400 "Pon el precio del tamaño X antes de activar el plato"`.
// Variante (admin) además trae `pizzaTamanoId: number|null`.
// Cuerpo de POST/PUT (PUT reemplaza todo el plato):
PlatoBody  = { nombre, emoji?, imagenUrl?, categoria /* se crea si no existe */, activo? = true, orden?,
               tipoBebidaId? /* bebida a la venta, ver Bebidas */,
               variantes: {id? /* para conservarla */, nombre, precio, multiplicador? = 1, insumoId? /* solo bebidas */}[] /* ≥ 1 */,
               ingredientes?: {insumoId, cantidad, unidad?}[],
               salsas?: number[] /* ids de insumos tipo 'salsa' */, extras?: number[] /* ids de extras */ }
```

### Bebidas, tipos de bebida y totales de inventario

Flujo: **inventario** (insumos `tipo: 'bebida'` con tipo y tamaño, ingresados por compra) → **Comidas → Bebidas** (una ficha por tipo, cada tamaño ligado a un producto de inventario con su precio de venta) → **venta** (descuenta 1 und × cantidad del producto ligado).

| Ruta | Quién | Cuerpo / respuesta |
|---|---|---|
| `GET /api/tipos-bebida` | cocina | `TipoBebida[]` por `orden`. Siembra: Quatro, Coca-Cola, Sprite, Pepsi, Jugos, Postobon, Aguas/Soda (la migración las crea una sola vez, sin duplicar). |
| `POST /api/tipos-bebida` | cocina | `{ nombre (1..60, único), activo? = true, media? }` → `201 TipoBebida`. `media` = data URL de imagen, GIF o video (PNG, JPG, WEBP, GIF, MP4, WEBM; máx. 8 MB, misma validación que combos). `409` nombre repetido · `400 VALIDACION`. |
| `PUT /api/tipos-bebida/:id` | cocina | Parcial: `{ nombre?, activo?, media? }` (`media: null` la quita; si no se envía, se conserva) → `TipoBebida`. `404` · `409` nombre repetido. |
| `PUT /api/tipos-bebida/orden` | cocina | `{ ids: number[] }` con **todos** los tipos, una vez cada uno, en el orden nuevo → `TipoBebida[]` ya ordenados. `400` si falta o sobra alguno. |
| `DELETE /api/tipos-bebida/:id` | cocina | Borrado real → `{ ok: true }`. Si lo usa algún insumo-bebida o alguna ficha de venta: `409 { code: "EN_USO", error: "No se puede borrar el tipo \"Pepsi\": lo usan 2 productos de inventario y 1 bebida a la venta. Quítalo de ahí primero.", detalles: { productos, platos } }`. `404`. |
| `GET /api/tipos-bebida/:id/productos` | cocina | Productos de inventario (insumos `bebida`) de ese tipo, para **proponer las variantes** de la ficha: `[{ insumoId, nombre, tamano, unidad: 'und', stock, costo, enVenta: { platoId, varianteId, precio }|null }]`. `enVenta` indica si ya está ligado a un tamaño de una ficha. `404` si el tipo no existe. |
| `GET /api/public/tipos-bebida` | público | Tipos activos que tienen al menos una bebida activa a la venta, por `orden`: `[{ id, nombre, mediaUrl, mediaTipo, orden }]`. La portada también puede agrupar con `Plato.tipoBebida` de `/api/menu`. |
| `GET /api/public/medios/tipo-bebida/{id}?v=N` | público | Media del tipo (ETag, `Range`, caché), igual que combos/promociones/platos. |
| `GET /api/inventario/totales` | cocina | Costo invertido (suma de compras): `{ insumos, salsas, bebidas, total }` (pesos). El invertido **por producto** viene en `Insumo.invertido` de `GET /api/insumos`. |

**Ingreso de bebidas por compra:** `POST /api/compras { nuevoInsumo: { nombre, tipo: 'bebida', tipoBebidaId, tamano }, cantidad /* und */, unidad: 'und', costo /* total */, surtidorId? }` (o `insumoId` de una bebida existente). El producto se crea al guardar con `unidad='und'`; `tipoBebidaId` y `tamano` son obligatorios para una bebida nueva (`400`).

**Bebida a la venta:** `POST/PUT /api/admin/platos` con `categoria: "Bebidas"`, `tipoBebidaId` y cada variante con `insumoId`:
```json
{ "nombre": "Pepsi", "categoria": "Bebidas", "activo": true, "tipoBebidaId": 4,
  "variantes": [ { "nombre": "237 ml", "precio": 3000, "insumoId": 31 }, { "nombre": "1.5 L", "precio": 7000, "insumoId": 32 } ],
  "ingredientes": [], "salsas": [], "extras": [] }
```
Reglas (`400` salvo indicación): `tipoBebidaId` debe existir y la categoría ser `Bebidas`; **cada** variante debe traer `insumoId` de un insumo `bebida` no eliminado **del mismo tipo**, sin repetir; `insumoId` en variantes de un plato sin `tipoBebidaId` se rechaza; **una sola ficha por tipo** (`409` si ya hay otra). El nombre del tamaño y el precio los define la cocina (se sugiere el `tamano` del producto). `PlatoAdmin` devuelve `tipoBebidaId` y cada variante `insumoId`. Al vender (pasar a `preparando`/`listo`/`entregado`) se descuenta **1 und × cantidad** del insumo ligado a la variante elegida (y se repone en los mismos casos que ya reponían: edición del pedido y cancelación por el cliente), por el mismo mecanismo de inventario de los platos.

### Puntos de fidelidad (ajustes en `PUT /api/config`)

`puntosActivos` (boolean, por defecto `false`), `puntosPorMil` (entero 0..1000, puntos por cada $1.000 cobrados, por defecto 1), `puntosCanje` (entero >= 1, puntos que vale un canje, por defecto 100) y `descuentoCanje` (entero >= 0, pesos que descuenta cada canje, por defecto 1.000). Los puntos se suman al **confirmar el pago**, se descuentan del saldo al **crear** el pedido con `canjearPuntos` y se reversan al cancelar. El saldo es por `celular`, sin cuenta ni clave: quien conoce el celular puede consultarlo y canjearlo.

## Unidades de medida — `/api/unidades` (cocina y dev)

Las unidades básicas son fijas: `und` (conteo), `g`, `kg`, `lb` (masa), `L` (Litros) y `ml` (volumen). La conversión solo se hace **dentro de la misma familia** (1 kg = 1000 g, 1 lb = 453,592 g, 1 L = 1000 ml). Además cada negocio puede crear **medidas propias**; se guardan en la tabla `unidades_medida` y valen en insumos, compras, recetas y extras.

| Método y ruta | Notas |
|---|---|
| `GET /api/unidades` | `[{ id: number\|null, codigo, nombre, familia, factor, base: boolean }]`. Trae las 6 básicas (`base: true`, `id: null`) y las propias. |
| `POST /api/unidades` | cocina → `201`. `{ codigo, nombre, familia, factor? = 1 }`: `codigo` (abreviatura) de 1 a 10 caracteres sin espacios; `familia` es `und`, `masa`, `volumen` u otro nombre propio (en minúsculas); `factor` > 0 es cuántas unidades base de la familia equivale una (base: `und`, `g`, `ml`). `400` si falta algo o el formato no es válido; `409` si el código ya existe (incluso si es una básica, sin distinguir mayúsculas). |
| `DELETE /api/unidades/:id` | cocina → `{ ok: true }`. Borrado real. `409 EN_USO` si algún insumo, plato o compra la usa; `404` si no existe. |

### Combos, carrusel y multimedia

- Interruptores globales (`PUT /api/config`, booleanos opcionales, por defecto `true`): `promocionesActivas` apaga las promociones, los combos y el carrusel; `combosActivos` apaga solo los combos. Se leen en `GET /api/public/config`.
- `GET /api/public/combos` → `Combo[]` activos y vigentes (vacío si promociones o combos están apagados). `GET /api/public/carrusel` → `{ activo, items: [{ tipo: "combo"|"promocion", id, nombre, descripcion, mediaUrl, mediaTipo, precio, etiqueta, platoId, fechaLimite }] }` (`activo: false` e `items: []` con promociones apagadas); el cliente lo rota cada 30 s.
- `GET /api/public/medios/{combo|promocion|plato|tipo-bebida}/{id}?v=N` sirve la multimedia binaria (ETag/`304`, `Range`/`206`, caché pública); `v` cambia cuando se reemplaza o quita.
- Las promociones aceptan `media` (data URL, `null` para quitarla) y exponen `mediaUrl`/`mediaTipo`. La `fecha límite` de promociones es su `fin`; la de combos es `fechaLimite`: pasada (fecha de Bogotá) dejan de vigentes solas, sin tareas programadas.
- Un combo se pide con `items: [{ comboId, cantidad?, nota?, componentes?: [{ platoId, varianteId, sin?, salsas?, nota? }] }]` en `POST /api/pedidos`, `PUT /api/pedidos/:id`, `PUT /api/pedidos/:id/cliente` y `/api/pedidos/cotizar`. El servidor toma precio y componentes del combo vigente (no confía en montos del cliente) y guarda una copia en el pedido: el `ItemPedido` trae `comboId` y `componentes: ComponenteCombo[]` (`{ platoId, varianteId, nombre, variante, cantidad, sin, salsas, salsasQuitadas, nota }`; `sin`/`salsas`/`salsasQuitadas` siempre listas, `nota` texto vacío si no hay; `salsasQuitadas` = salsas que ofrece hoy el plato menos las elegidas, igual que en los ítems de plato, para mostrar "Sin Salsa BBQ." bajo cada plato del combo).
- **Combos personalizables**: cada plato del combo se personaliza como un ítem normal con la lista opcional `componentes` del ítem combo. Cada entrada se liga a su plato del combo por `platoId` + `varianteId` (los de `Combo.componentes`) y trae `sin` (nombres de ingredientes del plato, tomados de `Combo.componentes[].ingredientes`), `salsas` (nombres de `Combo.componentes[].salsas`; las pizzas no llevan) y `nota` (≤ 300). Los componentes sin entrada quedan sin personalizar. `400` si el plato/tamaño no es del combo, está repetido, o el ingrediente/salsa no pertenece al plato. `Combo.componentes[]` (público y admin) ahora trae también `ingredientes: string[]` y `salsas: string[]` del plato. El inventario no descuenta lo quitado y descuenta 15 g por salsa × cantidad del componente × unidades del combo. La personalización se guarda por componente (`pedido_item_combo.nota`, `pedido_item_combo_sin`, `pedido_item_combo_salsas`) y viaja en el pedido, las facturas y la vista del ayudante. El inventario descuenta los componentes y los reportes cuentan el combo por su nombre. Combo apagado, vencido o eliminado → `400`.

### Pizzas: tamaños, preparaciones y pizzas combinadas

Todos los tipos de pizza (platos de la categoría **Pizzas**) cuestan lo mismo: **el precio lo define el tamaño**. Una pizza combinada es de un solo tamaño.

```ts
TamanoPizza      = { id, nombre, precio, multiplicador /* consumo vs. la receta (definida para la Mediana) */, porciones, orden, activo, platos /* variantes ligadas */ }
PreparacionPizza = { id, nombre, sabores: 1..4, orden, activo }
```

- Siembra (migraciones `20261204040000` y `20261204040100`, idempotentes): Personal $22.000 · 4 porciones · 0.5; Mediana $37.000 · 8 · 1; Familiar $47.000 · 8 · 1.5. Preparaciones: `1 Completa` (1), `Mitad y mitad` (2) ("4 sabores" ya no se siembra; se crea desde + Combinaciones). Ingredientes de los 7 tipos solo si el tipo no tiene ninguno, en gramos para la Mediana; el insumo se busca por nombre sin mayúsculas ni tildes (de cualquier tipo, p. ej. «Piña» ya existe como salsa) y si no existe se crea en `g` con stock 0. Un insumo existente que no sea de masa (p. ej. `und`) recibe 1 de su propia unidad. Los tipos nacen **inactivos**: la cocina los activa.
- **Tamaños** (cocina): `GET /api/pizza-tamanos` → `TamanoPizza[]` · `POST` `{ nombre (1..60, único), precio (entero >= 0), multiplicador (> 0), porciones (1..100), orden?, activo? = true }` (`201`) · `PUT /:id` (parcial) · `DELETE /:id` → `{ ok: true }`. `409` si el nombre se repite. Todo se sincroniza en una transacción con las variantes de **todos** los tipos de pizza: crear (o activar) un tamaño crea su variante en cada tipo; editar actualiza nombre, precio y consumo; borrar o desactivar borra las variantes ligadas. **`409 TAMANO_EN_USO`** si alguna pizza activa quedaría sin ningún tamaño (el mensaje lista cuáles); si no, se borra y los pedidos ya hechos conservan la copia de nombre y precio. Un tipo de pizza nuevo nace con las variantes de los tamaños activos (`400` si no hay ninguno).
- **Preparaciones** (cocina): `GET /api/pizza-preparaciones` · `POST` `{ nombre (1..60, único), sabores (entero 1..4), orden?, activo? = true }` (`201`) · `PUT /:id` (parcial) · `DELETE /:id`. Los pedidos guardan copia del nombre, así que borrar una nunca deja datos huérfanos.
- **Público** `GET /api/public/pizzas` → `{ tamanos: TamanoPizza[] /* activos, sin platos */, preparaciones: PreparacionPizza[] /* activas */, tipos: [{ platoId, nombre, ingredientes: string[] }] /* tipos de pizza activos: "¿Qué lleva?" = unión sin repetir de los ingredientes de los sabores elegidos */ }`. En `GET /api/menu`, cada plato trae `esPizza: boolean`, sus variantes `pizzaTamanoId` y las pizzas `salsas: []`.
- **Pedir una pizza** (`POST /api/pedidos`, `PUT /api/pedidos/:id`, `PUT /api/pedidos/:id/cliente`, `/api/pedidos/cotizar`): ítem normal más `preparacionId?` y `sabores?: platoId[]`.
  - Sin `preparacionId` = pizza completa (sabor = el propio plato; `sabores`, si viene, debe ser `[platoId]`). Con una preparación de 1 sabor ocurre lo mismo.
  - Con una preparación de N > 1 sabores: `sabores` debe traer exactamente N tipos de pizza **activos y distintos**, `platoId` debe ser uno de ellos y `varianteId` debe ser un tamaño de pizza (con `pizzaTamanoId`). Todos los sabores se cobran y se descuentan con ese mismo tamaño. `400` con mensaje si algo no cumple, si la preparación no existe/está inactiva, o si un plato que no es pizza trae `preparacionId`/`sabores`.
  - **Precio unitario** = precio del tamaño (+ extras); extras válidos = los de cualquiera de los sabores. `sin` válido = unión de los ingredientes de los sabores. `salsas` en una pizza → `400 "Las pizzas no llevan salsas"`.
  - **Inventario**: por cada sabor, receta del tipo × multiplicador del tamaño × 1/N × cantidad del ítem; lo de `sin` se quita en todos los sabores.
  - **Respuesta**: el `ItemPedido` de una pizza trae `preparacion` (nombre copiado, `null` si no se eligió) y `sabores: [{ platoId, nombre, fraccion }]` (también en facturas, recibos y en la vista del ayudante). Con más de un sabor `nombre` = nombres unidos con ` / ` (así lo cuentan los reportes) y `platoId` = el tipo principal.

## Usuarios y suscripción

| Método y ruta | Quién | Notas |
|---|---|---|
| `GET /api/usuarios` | cocina (meseras y ayudantes), dev (todos) | `Usuario[]` |
| `POST /api/usuarios` | cocina (crea meseras y ayudantes), dev (crea cocina, mesera y ayudante) | `{ usuario, nombre, clave, rol }` · `rol`: `dev`, `cocina`, `mesera`, `ayudante` o `superadmin` según quién crea · clave ≥ 8 · el usuario se guarda en minúsculas · `409` si ya existe · queda con `debeCambiarClave=true` |
| `PUT /api/usuarios/:id` | igual que arriba (dev también se edita a sí mismo) | `{ nombre?, usuario?, clave?, activo? }` → `Usuario`. Cambiar la clave de otro deja `debeCambiarClave=true`; cambiar la clave o desactivar cierra las sesiones de ese usuario. `403 PROHIBIDO` sobre un rol que no gestiona · `404` · `409` usuario repetido |
| `DELETE /api/usuarios/:id` | igual que arriba | `{ ok: true }` (**borrado real**: borra el usuario y sus sesiones; los pedidos y la bitácora conservan el nombre escrito; no se puede borrar a sí mismo → `400`) |
| `GET /api/suscripcion` | dev | `{ activa, hasta: 'AAAA-MM-DD' }` |
| `PUT /api/suscripcion` | dev | `{ activa?, hasta?: 'AAAA-MM-DD' }` → `{ activa, hasta }` (`400` si la fecha no es válida o no existe en el calendario, p. ej. `2031-02-30`; también se acepta un ISO completo y se guarda su fecha). Se considera inactiva si `activa=false` o `hasta` ya pasó (hora de Bogotá). |

Todas las acciones que cambian datos dejan registro en `bitacora` (usuario real de la sesión + IP).


## Costo de domicilio

- Ajustes (`PUT /api/config`, cocina): `domicilioCosto` (entero 0 a 100.000.000, por defecto 3000), `domicilioCostoModo` (`informativo` por defecto | `sumar`) y `domicilioCostoTickets` (`preticket`, `mesera`, `tirilla`; booleanos, por defecto true). Valores inválidos → `400`. No necesitan migración: viven en el JSON de `config` y el servidor aplica los valores por defecto. Se exponen en `GET /api/public/config` como el resto de la config.
- Migración `20261214010000_costo_domicilio.js`: `pedidos.costo_domicilio INT UNSIGNED NOT NULL DEFAULT 0` (el costo aplicado a ese pedido; los anteriores quedan en 0, así que cambiar los ajustes no los altera).
- **Informativo:** no cambia ningún total y `costoDomicilio` queda en 0; los tiques (pre-ticket del cliente, tique de la mesera y tirilla/PDF/WhatsApp) solo muestran «El domicilio tiene un costo de $X» en los que estén activados.
- **Sumar:** al crear o editar un pedido cuyo destino es `Domicilio` (sin importar mayúsculas), el **servidor** suma `domicilioCosto` y lo guarda en `costoDomicilio`; el cliente no puede enviarlo. Mesa, «En el local» y «Recoger en local» nunca llevan costo. Todos los tiques muestran la línea «Domicilio $X» (el total la incluye).
- Orden del cálculo: `subtotal` (platos) - promoción - canje de puntos + `costoDomicilio`. La promoción y el canje solo descuentan de los platos; el canje no puede superar `subtotal - descuentoPromo`.
- El mínimo de domicilio (`domicilioMinimo`) se sigue comparando con el `subtotal` de los platos, sin el costo.
- Al **editar** un pedido «nuevo» se vuelve a decidir el costo con los ajustes vigentes (igual que los precios): pasar a mesa lo quita, pasar a Domicilio lo pone.
- Cobro (`POST /api/pedidos/:id/pago`): el `total` que deben sumar los pagos ya incluye el domicilio; un canje en caja conserva el `costoDomicilio` guardado.
- Puntos de fidelidad: se ganan solo por los platos (`total - costoDomicilio`), el domicilio no suma puntos.
- Reportes y facturas usan `total`, por lo que cuentan el domicilio cobrado.
