<?php
declare(strict_types=1);

namespace Alci\Rutas;

use Alci\Core\{Auth, Db, Fmt, HttpError, RateLimit, Request, Respuesta, Router, Sesion, V};
use Alci\Servicios\{Bitacora, Config, Horario, Puntos, Rango, Suscripcion};
use Alci\Servicios\Pedidos as P;

/** Igual que routes/pedidos.js. */
final class Pedidos
{
    private const ESTADOS = ['nuevo', 'preparando', 'listo', 'entregado', 'cancelado'];
    private const DESCUENTAN = ['preparando', 'listo', 'entregado'];

    private static function existente(int $id): array
    {
        $p = Db::uno('SELECT * FROM pedidos WHERE id = ?', [$id]);
        if (!$p) throw new HttpError(404, 'Pedido no encontrado');
        return $p;
    }

    private static function mesas(array $cfg): int
    {
        $m = P::aNumero($cfg['mesas'] ?? null);
        return $m === null ? 0 : (int) $m;
    }

    private static function limiteCliente(Request $req): void
    {
        RateLimit::exigir('tirilla-mod', max(1, (int) env('TIRILLA_MOD_MAX', '30')), 600, $req->ip, 'Demasiados intentos. Espera unos minutos.');
    }

    /** Pedido del cliente por token; 404 si el token no es válido o el pedido es del personal (sin token). */
    private static function delCliente(int $id, mixed $token): array
    {
        $fila = Db::uno('SELECT * FROM pedidos WHERE id = ?', [$id]);
        if (!$fila || !$fila['token_hash'] || !is_string($token) || $token === '' || !hash_equals((string) $fila['token_hash'], hash('sha256', $token))) {
            throw new HttpError(404, 'Pedido no encontrado');
        }
        return $fila;
    }

    /** El cliente web no canjea puntos: eso se hace en caja, al cobrar. */
    private static function soloCaja(array $b): void
    {
        if (($b['canjearPuntos'] ?? 0) > 0) throw new HttpError(403, 'Los puntos se canjean en caja, al pagar', 'PUNTOS_SOLO_CAJA');
    }

    /** Domicilio mínimo (solo pedidos web): el subtotal de los platos, antes de descuentos, debe alcanzarlo. 0 = sin mínimo. */
    private static function exigirMinimoDomicilio(array $cfg, array $destino, int|float $subtotal): void
    {
        $min = (int) ($cfg['domicilioMinimo'] ?? 0);
        if ($min > 0 && ($destino['destino'] ?? '') === 'Domicilio' && $subtotal < $min) {
            throw new HttpError(409, 'Los domicilios son a partir de ' . P::pesos($min) . '. Agrega más platos o recoge en el local.', 'DOMICILIO_MINIMO');
        }
    }

    /** Reemplaza los datos de un pedido "nuevo" (cliente o personal): reliquida, repone inventario y ajusta puntos. */
    private static function reeditar(Request $req, int $id, array $b, array $destino, bool $cliente, ?array $user): void
    {
        // lo que el pedido ya tenía de un plato agotado se puede mantener; agregar o aumentar no
        ['items' => $items, 'total' => $subtotal] = P::cotizar($b['items'], P::unidadesPorPlato($id));
        $cfg = Config::leer();
        if ($cliente) self::exigirMinimoDomicilio($cfg, $destino, $subtotal);
        // al editar se vuelve a decidir el costo con los ajustes de hoy (igual que los precios); cambiar a mesa/llevar lo quita
        $domicilio = P::costoDomicilio($cfg, $destino['destino'] ?? null);
        Db::tx(function () use ($req, $id, $b, $destino, $cliente, $user, $items, $subtotal, $domicilio) {
            $a = Db::uno('SELECT * FROM pedidos WHERE id = ? FOR UPDATE', [$id]);
            if (!$a || $a['estado'] !== 'nuevo') throw new HttpError(409, 'El pedido ya está en preparación y no se puede editar', 'NO_EDITABLE');
            if ($a['pago_estado'] === 'pagado') {
                if ($cliente) throw new HttpError(409, 'El pedido ya está pagado y no se puede editar', 'NO_EDITABLE');
                throw new HttpError(409, 'El pedido ya está pagado y no se puede editar', 'PEDIDO_PAGADO');
            }
            P::devolverInventario($id);
            Puntos::devolverCanje($a);
            // el canje se hace en caja: el cliente no lo cambia ni cambia el celular al que pertenece
            $congelado = $cliente && (int) $a['puntos_canjeados'] > 0;
            $celular = $congelado ? $a['celular'] : ($b['celular'] ?? $a['celular']);
            $canje = $cliente ? (int) $a['puntos_canjeados'] : ($b['canjearPuntos'] ?? (int) $a['puntos_canjeados']);
            $l = P::liquidar($items, $subtotal, $canje, $celular, false, $domicilio);
            Db::actualizar('pedidos', [...$destino, 'celular' => $celular, ...P::columnasLiquidacion($l)], 'id = ?', [$id]);
            Db::ejecutar('UPDATE pedidos SET editado_en = NOW() WHERE id = ?', [$id]);
            if ($l['puntosCanjeados'] > 0) Puntos::debitar($celular, $l['puntosCanjeados'], $id);
            P::guardarItems($id, $items);
            Bitacora::registrar($req, ($cliente ? 'El cliente editó' : 'Editó') . " el pedido #$id · " . P::pesos($l['total']), $cliente ? null : $user);
        });
    }

    /** Máximo de métodos distintos en un cobro. */
    private const PAGOS_MAX = 8;

    /**
     * Lista de pagos del cobro: `pagos: [{metodo, monto}]` o el formato de un solo método (`metodoPago`).
     * @return list<array{metodo: string, monto: int|float|null}> monto null = el total completo (formato anterior).
     */
    private static function validarPagos(array $d): array
    {
        if (!array_key_exists('pagos', $d)) {
            $metodo = $d['metodoPago'] ?? null;
            if (!is_string($metodo) || mb_strlen($metodo) < 1 || mb_strlen($metodo) > 10) V::fallo('Elige el método de pago', 'metodoPago');
            return [['metodo' => $metodo, 'monto' => null]];
        }
        $l = $d['pagos'];
        if (!is_array($l) || !array_is_list($l) || !$l) V::fallo('Elige al menos un método de pago', 'pagos');
        if (count($l) > self::PAGOS_MAX) V::fallo('Máximo ' . self::PAGOS_MAX . ' métodos de pago por cobro', 'pagos');
        $out = [];
        $vistos = [];
        foreach ($l as $i => $p) {
            $metodo = is_array($p) ? ($p['metodo'] ?? null) : null;
            if (!is_string($metodo) || mb_strlen($metodo) < 1 || mb_strlen($metodo) > 10) V::fallo('Elige el método de pago', ['pagos', $i, 'metodo']);
            $monto = $p['monto'] ?? null;
            if (!(is_int($monto) || is_float($monto)) || !is_finite((float) $monto) || $monto < 0 || $monto > 1000000000) {
                V::fallo('El monto de cada pago debe ser un número mayor que 0', ['pagos', $i, 'monto']);
            }
            if (isset($vistos[$metodo])) V::fallo('Cada método de pago solo se puede usar una vez', ['pagos', $i, 'metodo']);
            $vistos[$metodo] = true;
            $out[] = ['metodo' => $metodo, 'monto' => Fmt::num(round((float) $monto, 2))];
        }
        return $out;
    }

    public static function registrar(Router $r): void
    {
        // Crear: cliente web (sin sesión) o personal (mesera / cocina).
        $r->post('/api/pedidos', function (Request $req) {
            if (!Sesion::get('userId')) {
                $max = max(1, (int) env('PEDIDOS_WEB_MAX', '10'));
                RateLimit::exigir('pedidos-web', $max, 600, $req->ip, 'Demasiados pedidos seguidos. Espera unos minutos.');
            }
            $u = Auth::cargar($req);
            if ($u) {
                Auth::revisar($req);
                if (!Auth::tieneRol($u, 'mesera', 'cocina')) {
                    throw new HttpError(403, 'Este usuario no puede crear pedidos', 'PROHIBIDO');
                }
            }
            $staff = (bool) $u;
            $b = P::validar($req->body);
            if (!$staff) self::soloCaja($b);
            $cfg = Config::leer();
            $metodos = Config::metodosPago();
            if (!$staff) {
                if (!Suscripcion::activa()) throw new HttpError(403, 'El servicio está en pausa. Intenta más tarde.', 'SUSPENDIDO');
                if (!Horario::estaAbierto($cfg['h'] ?? null)) {
                    throw new HttpError(403, 'Estamos cerrados en este momento. Revisa nuestros horarios.', 'CERRADO');
                }
            }
            if (!$staff && $b['destino'] === 'Domicilio' && ($cfg['domiciliosActivos'] ?? true) === false) {
                throw new HttpError(409, 'Por ahora no tenemos servicio a domicilio. Puedes recoger en el local o pedir en una mesa.', 'DOMICILIOS_APAGADOS');
            }
            if (!$staff && ($cfg['pedidosWebActivos'] ?? true) === false) {
                throw new HttpError(409, 'Por ahora no recibimos pedidos por la web. Puedes pedir en el local o llamarnos.', 'PEDIDOS_WEB_APAGADOS');
            }
            $destino = P::datosDestino($b, $staff, self::mesas($cfg), $metodos);
            ['items' => $items, 'total' => $subtotal] = P::cotizar($b['items']);
            if (!$staff) self::exigirMinimoDomicilio($cfg, $destino, $subtotal);
            $celular = $b['celular'] ?? null;
            $l = P::liquidar($items, $subtotal, $b['canjearPuntos'] ?? 0, $celular, false, P::costoDomicilio($cfg, $destino['destino'] ?? null));
            $total = $l['total'];
            $token = $staff ? null : rtrim(strtr(base64_encode(random_bytes(24)), '+/', '-_'), '=');

            $id = Db::tx(function () use ($req, $u, $staff, $destino, $items, $total, $token, $l, $celular) {
                $nuevo = Db::insertar('pedidos', [
                    'origen' => $staff ? 'mesera' : 'web', 'mesera_id' => $staff ? (int) $u['id'] : null, ...$destino,
                    'celular' => $celular, ...P::columnasLiquidacion($l), 'token_hash' => $token ? hash('sha256', $token) : null,
                ]);
                if ($l['puntosCanjeados'] > 0) Puntos::debitar($celular, $l['puntosCanjeados'], $nuevo);
                P::guardarItems($nuevo, $items);
                $txt = ($staff ? 'Creó el pedido' : 'Envió pedido') . " #$nuevo · {$destino['destino']} · " . P::pesos($total);
                Bitacora::registrar($req, $txt, $u);
                return $nuevo;
            });
            $pedido = P::cargarPedido($id);
            return Respuesta::con(201, $token ? ['pedido' => $pedido, 'token' => $token] : ['pedido' => $pedido]);
        });

        $r->get('/api/pedidos', function (Request $req) {
            $user = Auth::rol($req, 'cocina', 'mesera', 'ayudante');
            $ayudante = $user['rol'] === 'ayudante';
            $f = Rango::validar($req->query);
            if (array_key_exists('estado', $req->query)) {
                $f['estado'] = V::enumeracion($req->query, 'estado', self::ESTADOS,
                    'Invalid option: expected one of ' . implode('|', array_map(fn($e) => "\"$e\"", self::ESTADOS)));
            }
            ['desde' => $desde, 'hasta' => $hasta] = Rango::rango($f, true);
            $where = 'p.creado_en >= ? AND p.creado_en < ?';
            $p = [Fmt::sql($desde), Fmt::sql($hasta)];
            if (isset($f['estado'])) { $where .= ' AND p.estado = ?'; $p[] = $f['estado']; }
            // El ayudante de cocina solo ve lo que está por preparar o listo para entregar, y sin dinero.
            if ($ayudante) $where .= " AND p.estado IN ('nuevo', 'preparando', 'listo')";
            $lista = P::cargarPedidos($where, $p);
            return $ayudante ? array_map([P::class, 'paraAyudante'], $lista) : $lista;
        });

        // Tirilla del cliente (con token) o consulta del personal.
        $r->get('/api/pedidos/:id', function (Request $req, array $params) {
            RateLimit::exigir('tirilla', 240, 60, $req->ip, 'Demasiadas consultas. Espera un momento.');
            $id = P::id($params);
            $token = $req->query['token'] ?? '';
            $fila = Db::uno('SELECT id, token_hash FROM pedidos WHERE id = ?', [$id]);
            $permitido = false;
            if ($fila && $token !== '' && $fila['token_hash']) {
                $permitido = hash_equals((string) $fila['token_hash'], hash('sha256', $token));
            } elseif ($fila && $token === '') {
                $u = Auth::cargar($req);
                if ($u && Auth::tieneRol($u, 'cocina', 'mesera')) { Auth::revisar($req); $permitido = true; }
            }
            if (!$permitido) throw new HttpError(404, 'Pedido no encontrado');
            return P::cargarPedido($id);
        });

        $r->put('/api/pedidos/:id', function (Request $req, array $params) {
            $user = Auth::rol($req, 'cocina', 'mesera');
            $id = P::id($params);
            $actual = self::existente($id);
            if ($user['rol'] === 'mesera' && (int) $actual['mesera_id'] !== (int) $user['id']) {
                throw new HttpError(403, 'Solo puedes editar tus propios pedidos', 'PROHIBIDO');
            }
            $b = P::validar($req->body);
            $destino = P::datosDestino($b, true, self::mesas(Config::leer()));
            self::reeditar($req, $id, $b, $destino, false, $user);
            return P::cargarPedido($id);
        });

        // Cotización sin guardar: mismo cálculo que el pedido (promoción y puntos).
        $r->post('/api/pedidos/cotizar', function (Request $req) {
            if (!Sesion::get('userId')) RateLimit::exigir('cotizar', 120, 60, $req->ip, 'Demasiadas consultas. Espera un momento.');
            // Cotizar solo necesita los items: el destino se elige al enviar el pedido.
            $cuerpo = is_array($req->body) ? $req->body + ['destino' => 'cotizacion'] : $req->body;
            $b = P::validar($cuerpo);
            if (!Sesion::get('userId')) self::soloCaja($b);
            ['items' => $items, 'total' => $subtotal] = P::cotizar($b['items']);
            // con destino "Domicilio" la cotización incluye el costo si el modo es "sumar"
            $l = P::liquidar($items, $subtotal, $b['canjearPuntos'] ?? 0, $b['celular'] ?? null, false, P::costoDomicilio(Config::leer(), $b['destino']));
            return [
                'subtotal' => $l['subtotal'], 'descuentoPromo' => $l['descuentoPromo'],
                'promocion' => $l['promo'] ? ['id' => $l['promo']['id'], 'nombre' => $l['promo']['nombre']] : null,
                'puntosCanjeados' => $l['puntosCanjeados'], 'descuentoPuntos' => $l['descuentoPuntos'], 'costoDomicilio' => $l['costoDomicilio'], 'total' => $l['total'],
            ];
        });

        // El cliente cancela su pedido con el token de la tirilla (solo mientras está "nuevo").
        $r->post('/api/pedidos/:id/cancelar', function (Request $req, array $params) {
            self::limiteCliente($req);
            $id = P::id($params);
            self::delCliente($id, $req->datos()['token'] ?? null);
            Db::tx(function () use ($req, $id) {
                $a = Db::uno('SELECT * FROM pedidos WHERE id = ? FOR UPDATE', [$id]);
                if (!$a || $a['estado'] !== 'nuevo') throw new HttpError(409, 'El pedido ya está en preparación y no se puede cancelar', 'NO_EDITABLE');
                if ($a['pago_estado'] === 'pagado') throw new HttpError(409, 'El pedido ya está pagado y no se puede cancelar', 'NO_EDITABLE');
                Db::ejecutar("UPDATE pedidos SET estado = 'cancelado', cancelado_por_cliente = 1 WHERE id = ?", [$id]);
                P::devolverInventario($id);
                Puntos::alCancelar($a);
                Bitacora::registrar($req, "El cliente canceló el pedido #$id", null);
            });
            return P::cargarPedido($id);
        });

        // El cliente edita su pedido con el token de la tirilla (solo "nuevo" y sin pagar).
        $r->put('/api/pedidos/:id/cliente', function (Request $req, array $params) {
            self::limiteCliente($req);
            $id = P::id($params);
            $body = is_array($req->body) ? $req->body : [];
            self::delCliente($id, $body['token'] ?? null);
            unset($body['token']);
            $cfg = Config::leer();
            $b = P::validar($body);
            self::soloCaja($b);
            if ($b['destino'] === 'Domicilio' && ($cfg['domiciliosActivos'] ?? true) === false) {
                throw new HttpError(409, 'Por ahora no tenemos servicio a domicilio. Puedes recoger en el local o pedir en una mesa.', 'DOMICILIOS_APAGADOS');
            }
            $destino = P::datosDestino($b, false, self::mesas($cfg), Config::metodosPago());
            self::reeditar($req, $id, $b, $destino, true, null);
            return P::cargarPedido($id);
        });

        $r->patch('/api/pedidos/:id/estado', function (Request $req, array $params) {
            $user = Auth::rol($req, 'cocina', 'mesera', 'ayudante');
            $id = P::id($params);
            $estado = V::enumeracion($req->datos(), 'estado', self::ESTADOS, 'Estado no válido');
            $actual = self::existente($id);
            if ($user['rol'] === 'mesera') {
                $entrega = $actual['estado'] === 'listo' && $estado === 'entregado';
                $cancela = $actual['estado'] === 'nuevo' && $estado === 'cancelado' && (int) $actual['mesera_id'] === (int) $user['id'];
                if (!$entrega && !$cancela) {
                    throw new HttpError(403, 'Solo puedes entregar pedidos listos o cancelar tus pedidos nuevos', 'PROHIBIDO');
                }
            }
            if ($user['rol'] === 'ayudante' && (!in_array($estado, ['preparando', 'listo'], true) || in_array($actual['estado'], ['entregado', 'cancelado'], true))) {
                throw new HttpError(403, 'Solo puedes marcar los pedidos en preparación o listos', 'PROHIBIDO');
            }
            Db::tx(function () use ($req, $id, $estado, $actual) {
                // se relee con bloqueo: dos cambios simultáneos no ven la misma fila ni reembolsan dos veces
                $a = Db::uno('SELECT * FROM pedidos WHERE id = ? FOR UPDATE', [$id]);
                if (!$a) throw new HttpError(404, 'Pedido no encontrado');
                if ($a['estado'] !== $actual['estado'] && $a['estado'] !== $estado) {
                    throw new HttpError(409, 'El pedido cambió de estado; recarga e intenta de nuevo');
                }
                $n = Db::actualizar('pedidos', ['estado' => $estado], 'id = ? AND estado = ?', [$id, $a['estado']]);
                if ($n && $estado === 'cancelado' && $a['estado'] !== 'cancelado') Puntos::alCancelar($a);
                if (in_array($estado, self::DESCUENTAN, true)) P::descontarInventario($id);
                Bitacora::registrar($req, "Pedido #$id: {$a['estado']} → $estado");
            });
            $pedido = P::cargarPedido($id);
            return $user['rol'] === 'ayudante' ? P::paraAyudante($pedido) : $pedido;
        });

        $r->post('/api/pedidos/:id/pago', function (Request $req, array $params) {
            $user = Auth::rol($req, 'cocina', 'mesera');
            $id = P::id($params);
            $d = $req->datos();
            $pagos = self::validarPagos($d);
            $celular = null;
            if (($d['celular'] ?? null) !== null && $d['celular'] !== '') $celular = Puntos::normalizar($d['celular']);
            $canje = $d['canjearPuntos'] ?? 0;
            if (!is_int($canje) || $canje < 0 || $canje > 1000000) V::fallo('Puntos a canjear no válidos', 'canjearPuntos');
            $actual = self::existente($id);
            // métodos de pago activos, con su nombre para la bitácora
            $metodos = [];
            foreach ($pagos as $p) {
                $m = Db::uno('SELECT * FROM metodos_pago WHERE codigo = ? AND activo = 1', [$p['metodo']]);
                if (!$m) throw new HttpError(400, 'Método de pago no válido');
                $metodos[$p['metodo']] = $m;
            }
            if ($actual['pago_estado'] === 'pagado') throw new HttpError(409, 'El pedido ya está pagado');
            Db::tx(function () use ($req, $id, $pagos, $metodos, $user, $celular, $canje) {
                $a = Db::uno('SELECT * FROM pedidos WHERE id = ? FOR UPDATE', [$id]);
                if (!$a || $a['pago_estado'] === 'pagado') throw new HttpError(409, 'El pedido ya está pagado');
                $original = $a;
                if ($celular !== null) $a['celular'] = $celular;
                $cols = ['celular' => $a['celular']];
                $total = Fmt::num($a['total']);
                if ($canje > 0) {
                    if ($a['estado'] === 'cancelado') throw new HttpError(409, 'El pedido está cancelado: no se pueden canjear puntos');
                    // el canje del cobro reemplaza al que traía el pedido (si lo traía)
                    Puntos::devolverCanje($original);
                    $base = (float) $a['subtotal'] - (float) $a['descuento_promo'];
                    [$puntos, $desc] = Puntos::canje($canje, $a['celular'], $base);
                    Puntos::debitar($a['celular'], $puntos, $id);
                    // el domicilio ya guardado en el pedido se mantiene: el canje solo descuenta de los platos
                    $total = max(0, Fmt::num($base - $desc)) + Fmt::num($a['costo_domicilio'] ?? 0);
                    $cols += ['puntos_canjeados' => $puntos, 'descuento_puntos' => $desc, 'total' => $total];
                }
                // un solo método sin monto = el formato anterior: paga el total completo
                if ($pagos[0]['monto'] === null) $pagos[0]['monto'] = $total;
                $suma = Fmt::num(array_sum(array_column($pagos, 'monto')));
                if (abs($suma - $total) > 0.005) {
                    throw new HttpError(400, 'La suma de los pagos (' . P::pesos($suma) . ') debe ser igual al total (' . P::pesos($total) . ')', 'PAGOS_NO_CUADRAN');
                }
                if ($total > 0) {
                    foreach ($pagos as $p) if ($p['monto'] <= 0) throw new HttpError(400, 'El monto de cada pago debe ser mayor que 0');
                }
                $primero = $pagos[0]['metodo'];
                $n = Db::actualizar('pedidos', [...$cols, 'pago_estado' => 'pagado', 'metodo_pago' => $primero, 'cobrado_por' => (int) $user['id']],
                    "id = ? AND pago_estado <> 'pagado'", [$id]);
                if (!$n) throw new HttpError(409, 'El pedido ya está pagado');
                Db::ejecutar('DELETE FROM pedido_pagos WHERE pedido_id = ?', [$id]);
                foreach ($pagos as $p) Db::insertar('pedido_pagos', ['pedido_id' => $id, 'metodo_pago' => $p['metodo'], 'monto' => $p['monto']]);
                Db::ejecutar('UPDATE pedidos SET pagado_en = NOW() WHERE id = ?', [$id]);
                $final = Db::uno('SELECT * FROM pedidos WHERE id = ?', [$id]);
                if ($final['estado'] !== 'cancelado') Puntos::ganar($final);
                $detalle = count($pagos) > 1
                    ? implode(' + ', array_map(fn($p) => $metodos[$p['metodo']]['nombre'] . ' ' . P::pesos($p['monto']), $pagos))
                    : $metodos[$primero]['nombre'];
                Bitacora::registrar($req, "Confirmó pago #$id ($detalle) " . P::pesos($final['total']));
            });
            return P::cargarPedido($id);
        });
    }
}
