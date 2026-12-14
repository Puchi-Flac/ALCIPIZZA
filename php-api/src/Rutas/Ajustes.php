<?php
declare(strict_types=1);

namespace Alci\Rutas;

use Alci\Core\{Auth, Db, Fmt, HttpError, Request, Respuesta, Router};
use Alci\Servicios\{Bitacora, Config, Esquema as Z, Rango};

/** Configuración general, métodos de pago y reportes (rol cocina). Igual que routes/ajustes.js (montado en /api). */
final class Ajustes
{
    private static function configSchema(): \Closure
    {
        $hora = Z::numero(min: [0, 'Hora entre 0 y 24'], max: [24, 'Hora entre 0 y 24']);
        $w = Z::opcional(Z::texto(max: [200, null]));
        return Z::objeto([
            'n' => Z::opcional(Z::texto(trim: true, min: [1, 'Escribe el nombre del negocio'], max: [80, null])),
            'w1' => $w, 'w2' => $w, 'w3' => $w, 'w4' => $w,
            'tel' => Z::opcional(Z::texto(trim: true, max: [30, null])),
            'mesas' => Z::opcional(Z::numero(entero: true, min: [0, 'Número de mesas no válido'], max: [200, null])),
            'h' => Z::opcional(Z::arreglo(Z::nulable(Z::tupla([$hora, $hora])),
                largo: [7, 'Debe haber horario para los 7 días (lunes a domingo)'])),
            'logo' => Z::opcional(Z::texto(max: [3_000_000, null])), // URL, ruta propia o imagen en data URL
            'bg' => Z::opcional(Z::texto(max: [3_000_000, null])),
            'sonido' => Z::opcional(Z::texto('Sonido no válido', max: [20, 'Sonido no válido'])), // integrado o u<id> (propio); se revisa al guardar
            'sonidoPersonal' => Z::opcional(Z::texto('Sonido no válido', max: [20, 'Sonido no válido'])), // aviso de ayudantes y meseras; mismas reglas que "sonido"
            'domiciliosActivos' => Z::opcional(Z::booleano()),
            'pedidosWebActivos' => Z::opcional(Z::booleano()),
            'domicilioMinimo' => Z::opcional(Z::numero(entero: true, min: [0, 'El domicilio mínimo no es válido'], max: [100_000_000, 'El domicilio mínimo no es válido'])),
            'domicilioCosto' => Z::opcional(Z::numero(entero: true, min: [0, 'El costo del domicilio no es válido'], max: [100_000_000, 'El costo del domicilio no es válido'])),
            'domicilioCostoModo' => Z::opcional(Z::enumeracion(['informativo', 'sumar'], 'El modo del costo del domicilio no es válido')),
            'domicilioCostoTickets' => Z::opcional(Z::objeto([
                'preticket' => Z::opcional(Z::booleano()), 'mesera' => Z::opcional(Z::booleano()), 'tirilla' => Z::opcional(Z::booleano()),
            ], estricto: true)),
            'mesaColores' => self::coloresSchema(),
            'redes' => Z::opcional(Z::objeto([
                'facebook' => Z::opcional(Z::texto(trim: true, max: [300, null])),
                'instagram' => Z::opcional(Z::texto(trim: true, max: [300, null])),
                'ubicacionTexto' => Z::opcional(Z::texto(trim: true, max: [120, null])),
                'ubicacionUrl' => Z::opcional(Z::texto(trim: true, max: [300, null])),
                'resenaUrl' => Z::opcional(Z::texto(trim: true, max: [300, null])),
            ], estricto: true)),
            'puntosActivos' => Z::opcional(Z::booleano()),
            'promocionesActivas' => Z::opcional(Z::booleano()),
            'combosActivos' => Z::opcional(Z::booleano()),
            'puntosPorMil' => Z::opcional(Z::numero(entero: true, min: [0, 'Puntos por cada $1.000 no válidos'], max: [1000, null])),
            'puntosCanje' => Z::opcional(Z::numero(entero: true, min: [1, 'Puntos por canje no válidos'], max: [100000, null])),
            'descuentoCanje' => Z::opcional(Z::numero(entero: true, min: [0, 'Descuento por canje no válido'], max: [10000000, null])),
        ], estricto: true);
    }

    /** Colores por mesa: { "1": "#rrggbb", ... } (mesa de 1 a 999). */
    private static function coloresSchema(): \Closure
    {
        return Z::opcional(function (mixed $v, array $path, array &$is) {
            if (!is_array($v) || ($v !== [] && array_is_list($v))) { Z::issue($is, 'Los colores de las mesas no son válidos', $path); return $v; }
            $out = [];
            foreach ($v as $k => $c) {
                if (!preg_match('/^[1-9]\d{0,2}$/', (string) $k) || !is_string($c) || !preg_match('/^#[0-9a-fA-F]{6}$/', $c)) {
                    Z::issue($is, 'Color de mesa no válido (usa el formato #rrggbb)', [...$path, (string) $k]);
                    continue;
                }
                $out[(string) $k] = strtolower($c);
            }
            return $out;
        });
    }

    /** Enlaces de redes: vacío o https (nunca javascript: ni otros esquemas). */
    private static function revisarRedes(array $redes): void
    {
        foreach (['facebook', 'instagram', 'ubicacionUrl', 'resenaUrl'] as $k) {
            $u = $redes[$k] ?? '';
            if ($u !== '' && !preg_match('#^https://[^\s<>"\']+$#i', $u)) {
                throw new HttpError(400, 'El enlace debe empezar por https://', 'VALIDACION', [['path' => ['redes', $k], 'message' => 'El enlace debe empezar por https://']]);
            }
        }
    }

    /** El sonido debe ser uno integrado o uno propio existente (u<id>). */
    private static function revisarSonido(string $id, string $campo = 'sonido'): void
    {
        $ok = in_array($id, Config::SONIDOS, true)
            || (preg_match('/^u(\d+)$/', $id, $m) && Db::valor('SELECT id FROM sonidos WHERE id = ?', [(int) $m[1]]) !== null);
        if (!$ok) throw new HttpError(400, 'Sonido no válido (' . implode(', ', Config::SONIDOS) . ' o uno propio)', 'VALIDACION', [['path' => [$campo], 'message' => 'Sonido no válido']]);
    }

    private const MAX_AUDIO = 8 * 1024 * 1024;

    /** Audio en data URL (mp3, wav u ogg, máx. 8 MB ya decodificado). Devuelve [mime, data URL normalizada]. */
    private static function revisarAudio(string $url): array
    {
        $mal = fn(string $m) => new HttpError(400, $m, 'VALIDACION', [['path' => ['audioUrl'], 'message' => $m]]);
        if (!preg_match('#^data:audio/[a-z0-9.+-]+;base64,#i', $url, $m)) throw $mal('El archivo no es un audio válido (usa MP3, WAV u OGG)');
        $bin = base64_decode(substr($url, strlen($m[0])), true);
        if ($bin === false || $bin === '') throw $mal('El archivo de audio está dañado');
        if (strlen($bin) > self::MAX_AUDIO) throw $mal('El audio pesa más de 8 MB. Elige uno más corto');
        $cab = substr($bin, 0, 12);
        $mime = match (true) {
            str_starts_with($cab, 'OggS') => 'audio/ogg',
            str_starts_with($cab, 'RIFF') && substr($cab, 8, 4) === 'WAVE' => 'audio/wav',
            str_starts_with($cab, 'ID3'), strlen($cab) > 1 && ord($cab[0]) === 0xFF && (ord($cab[1]) & 0xE0) === 0xE0 => 'audio/mpeg',
            default => null,
        };
        if (!$mime) throw $mal('Formato no admitido. Usa MP3, WAV u OGG');
        return [$mime, "data:$mime;base64," . base64_encode($bin)];
    }

    private static function sonido(int $id): ?array
    {
        return Db::uno('SELECT * FROM sonidos WHERE id = ?', [$id]);
    }

    private static function aSonido(array $s): array
    {
        return ['id' => (int) $s['id'], 'codigo' => 'u' . $s['id'], 'nombre' => $s['nombre'], 'mime' => $s['mime'],
            'creadoEn' => Fmt::iso($s['creado_en'])];
    }

    /** Imagen del QR: URL https o data URL png/jpeg/webp/gif (máximo 700.000 caracteres, lo valida el esquema). */
    private static function revisarQr(?string $qr): ?string
    {
        if ($qr === null || $qr === '') return null;
        if (!preg_match('#^(https://\S+|data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*)$#', $qr)) {
            throw new HttpError(400, 'La imagen del QR no es válida (usa PNG, JPG, WEBP o GIF)', 'VALIDACION',
                [['path' => ['qrUrl'], 'message' => 'La imagen del QR no es válida']]);
        }
        return $qr;
    }

    /** Logo y fondo: vacío, ruta propia (/...), https o data URL de imagen que no sea SVG. Solo se valida al guardar. */
    private static function revisarImagen(?string $v, string $campo): void
    {
        if ($v === null || $v === '') return;
        $ok = preg_match('#^(https://\S+|/(?!/)\S*|data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*)$#', $v);
        if (!$ok) {
            throw new HttpError(400, 'La imagen no es válida (usa PNG, JPG, WEBP o GIF, una dirección https o una ruta propia)', 'VALIDACION',
                [['path' => [$campo], 'message' => 'La imagen no es válida']]);
        }
    }

    private static function qrSchema(): \Closure { return Z::opcional(Z::nulable(Z::texto(trim: true, max: [700_000, null]))); }

    private static function metodoSchema(): \Closure
    {
        return Z::objeto([
            'qrUrl' => self::qrSchema(),
            'nombre' => Z::opcional(Z::texto(trim: true, min: [1, 'Escribe el nombre'], max: [60, null])),
            'numero' => Z::opcional(Z::nulable(Z::texto(trim: true, max: [60, null]))),
            'activo' => Z::opcional(Z::booleano()),
        ]);
    }

    private static function metodoNuevoSchema(): \Closure
    {
        return Z::objeto([
            'qrUrl' => self::qrSchema(),
            'nombre' => Z::texto('Escribe el nombre', trim: true, min: [1, 'Escribe el nombre'], max: [60, null]),
            'numero' => Z::opcional(Z::nulable(Z::texto(trim: true, max: [60, null]))),
            'activo' => Z::porDefecto(Z::booleano(), true),
        ]);
    }

    private static function metodo(string $codigo): ?array
    {
        return Db::uno('SELECT * FROM metodos_pago WHERE codigo = ?', [$codigo]);
    }

    /** b.nombre.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 8) || 'mp' */
    private static function codigoBase(string $nombre): string
    {
        if (class_exists(\Normalizer::class)) {
            $s = \Normalizer::normalize($nombre, \Normalizer::FORM_D) ?: $nombre;
        } else {
            $s = strtr($nombre, [
                'á' => 'a', 'é' => 'e', 'í' => 'i', 'ó' => 'o', 'ú' => 'u', 'ü' => 'u', 'ñ' => 'n', 'à' => 'a', 'è' => 'e',
                'ì' => 'i', 'ò' => 'o', 'ù' => 'u', 'Á' => 'A', 'É' => 'E', 'Í' => 'I', 'Ó' => 'O', 'Ú' => 'U', 'Ü' => 'U',
                'Ñ' => 'N', 'ç' => 'c', 'Ç' => 'C',
            ]);
        }
        return substr(strtolower(preg_replace('/[^a-zA-Z0-9]/', '', $s)), 0, 8) ?: 'mp';
    }

    private static function n(mixed $x): int|float { return Fmt::num($x ?: 0) ?? 0; }

    public static function registrar(Router $r): void
    {
        $r->get('/api/config', function (Request $req) {
            Auth::rol($req, 'cocina');
            return Config::leer() ?: new \stdClass();
        });

        $r->put('/api/config', function (Request $req) {
            Auth::rol($req, 'cocina');
            $cambios = Z::validar(self::configSchema(), $req->body);
            foreach (['logo', 'bg'] as $k) if (array_key_exists($k, $cambios)) self::revisarImagen($cambios[$k], $k);
            if (isset($cambios['sonido'])) self::revisarSonido($cambios['sonido']);
            if (isset($cambios['sonidoPersonal'])) self::revisarSonido($cambios['sonidoPersonal'], 'sonidoPersonal');
            $actual = Config::leer();
            if (isset($cambios['redes'])) {
                $cambios['redes'] = array_replace(is_array($actual['redes'] ?? null) ? $actual['redes'] : [], $cambios['redes']);
                self::revisarRedes($cambios['redes']);
            }
            if (isset($cambios['domicilioCostoTickets'])) {
                $cambios['domicilioCostoTickets'] = array_replace(is_array($actual['domicilioCostoTickets'] ?? null) ? $actual['domicilioCostoTickets'] : [], $cambios['domicilioCostoTickets']);
            }
            if (array_key_exists('mesaColores', $cambios) && !$cambios['mesaColores']) $cambios['mesaColores'] = new \stdClass();
            $cfg = array_replace($actual, $cambios);
            Config::guardar($cfg);
            Bitacora::registrar($req, 'Cambió los ajustes (' . (implode(', ', array_keys($cambios)) ?: 'sin cambios') . ')');
            return $cfg ?: new \stdClass();
        });

        // Sonidos de aviso propios: el audio vive en la base (data URL), nunca en archivos. Se borran de verdad al eliminarlos.
        $r->get('/api/sonidos', function (Request $req) {
            Auth::rol($req, 'cocina');
            $filas = Db::todos('SELECT id, nombre, mime, creado_en FROM sonidos ORDER BY id');
            return array_map([self::class, 'aSonido'], $filas);
        });

        // El audio también lo piden ayudantes y meseras (su sonido personal puede ser uno propio); la lista y el resto siguen solo para cocina.
        $r->get('/api/sonidos/:id/audio', function (Request $req, array $p) {
            Auth::rol($req, 'cocina', 'mesera', 'ayudante');
            $s = self::sonido((int) $p['id']);
            if (!$s) throw new HttpError(404, 'Sonido no encontrado');
            return ['id' => (int) $s['id'], 'mime' => $s['mime'], 'audioUrl' => $s['audio']];
        });

        $r->post('/api/sonidos', function (Request $req) {
            Auth::rol($req, 'cocina');
            $b = Z::validar(Z::objeto([
                'nombre' => Z::texto('Escribe el nombre del sonido', trim: true, min: [1, 'Escribe el nombre del sonido'], max: [60, null]),
                'audioUrl' => Z::texto('Elige un archivo de audio', max: [12_000_000, 'El audio pesa más de 8 MB. Elige uno más corto']),
            ], estricto: true), $req->body);
            [$mime, $url] = self::revisarAudio($b['audioUrl']);
            $id = Db::insertar('sonidos', ['nombre' => $b['nombre'], 'mime' => $mime, 'audio' => $url]);
            Bitacora::registrar($req, "Agregó el sonido {$b['nombre']}");
            return Respuesta::con(201, self::aSonido(self::sonido($id)));
        });

        $r->put('/api/sonidos/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $s = self::sonido((int) $p['id']);
            if (!$s) throw new HttpError(404, 'Sonido no encontrado');
            $b = Z::validar(Z::objeto(['nombre' => Z::texto('Escribe el nombre del sonido', trim: true, min: [1, 'Escribe el nombre del sonido'], max: [60, null])], estricto: true), $req->body);
            Db::actualizar('sonidos', ['nombre' => $b['nombre']], 'id = ?', [$s['id']]);
            Bitacora::registrar($req, "Renombró el sonido {$s['nombre']} a {$b['nombre']}");
            return self::aSonido(self::sonido((int) $s['id']));
        });

        $r->delete('/api/sonidos/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $s = self::sonido((int) $p['id']);
            if (!$s) throw new HttpError(404, 'Sonido no encontrado');
            Db::ejecutar('DELETE FROM sonidos WHERE id = ?', [$s['id']]);
            $cfg = Config::leer();
            $cambio = false;
            foreach (['sonido', 'sonidoPersonal'] as $k) {
                if (($cfg[$k] ?? null) === 'u' . $s['id']) { $cfg[$k] = 'campana'; $cambio = true; }
            }
            if ($cambio) Config::guardar($cfg);
            Bitacora::registrar($req, "Eliminó el sonido {$s['nombre']}");
            return ['ok' => true];
        });

        $r->get('/api/metodos-pago', function (Request $req) {
            Auth::rol($req, 'cocina');
            return Config::metodosPago();
        });

        $r->post('/api/metodos-pago', function (Request $req) {
            Auth::rol($req, 'cocina');
            $b = Z::validar(self::metodoNuevoSchema(), $req->body);
            if (Db::valor('SELECT codigo FROM metodos_pago WHERE LOWER(nombre) = ? LIMIT 1', [mb_strtolower($b['nombre'])]) !== null) {
                throw new HttpError(409, 'Ya existe un método de pago con ese nombre');
            }
            $fila = [
                'nombre' => $b['nombre'], 'numero' => ($b['numero'] ?? '') === '' ? null : $b['numero'],
                'qr_url' => self::revisarQr($b['qrUrl'] ?? null), 'activo' => (int) $b['activo'],
            ];
            $base = self::codigoBase($b['nombre']);
            $codigo = $base;
            for ($i = 2; Db::valor('SELECT codigo FROM metodos_pago WHERE codigo = ?', [$codigo]) !== null; $i++) $codigo = substr($base, 0, 8) . $i;
            $orden = Db::valor('SELECT MAX(orden) FROM metodos_pago');
            Db::insertar('metodos_pago', [...$fila, 'codigo' => $codigo, 'orden' => ($orden === null ? -1 : (int) $orden) + 1]);
            Bitacora::registrar($req, "Creó el método de pago {$b['nombre']}");
            return Respuesta::con(201, Config::aMetodo(self::metodo($codigo)));
        });

        $r->delete('/api/metodos-pago/:codigo', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $codigo = mb_substr((string) $p['codigo'], 0, 10);
            $m = self::metodo($codigo);
            if (!$m) throw new HttpError(404, 'Método de pago no encontrado');
            // Borrado real: los pedidos que lo usaron quedan "Sin método" (SET NULL); el monto cobrado no cambia.
            Db::ejecutar('DELETE FROM metodos_pago WHERE codigo = ?', [$codigo]);
            Bitacora::registrar($req, "Eliminó el método de pago {$m['nombre']}");
            return ['ok' => true];
        });

        $r->put('/api/metodos-pago/:codigo', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $codigo = mb_substr((string) $p['codigo'], 0, 10);
            if (!self::metodo($codigo)) throw new HttpError(404, 'Método de pago no encontrado');
            $b = Z::validar(self::metodoSchema(), $req->body);
            $fila = [];
            if (array_key_exists('nombre', $b)) $fila['nombre'] = $b['nombre'];
            if (array_key_exists('numero', $b)) $fila['numero'] = ($b['numero'] ?? '') === '' ? null : $b['numero'];
            if (array_key_exists('qrUrl', $b)) $fila['qr_url'] = self::revisarQr($b['qrUrl']);
            if (array_key_exists('activo', $b)) $fila['activo'] = (int) $b['activo'];
            if ($fila) Db::actualizar('metodos_pago', $fila, 'codigo = ?', [$codigo]);
            $m = Config::aMetodo(self::metodo($codigo));
            Bitacora::registrar($req, "Cambió el método de pago {$m['nombre']} (" . ($m['activo'] ? 'activo' : 'inactivo') . ')');
            return $m;
        });

        $r->get('/api/reportes/ventas', function (Request $req) {
            Auth::rol($req, 'cocina');
            $f = Rango::rango(Rango::validar($req->query), true);
            $d = Fmt::sql($f['desde']);
            $h = Fmt::sql($f['hasta']);
            $ventas = "FROM pedidos p %s WHERE p.creado_en >= ? AND p.creado_en < ? AND p.estado <> 'cancelado'";
            $tot = Db::uno('SELECT COALESCE(SUM(p.total),0) AS total, COUNT(*) AS pedidos,
                COALESCE(SUM(CASE WHEN p.pago_estado = \'pagado\' THEN p.total ELSE 0 END),0) AS cobrado,
                COALESCE(SUM(CASE WHEN p.origen = \'web\' THEN 1 ELSE 0 END),0) AS web ' . sprintf($ventas, ''), [$d, $h]);
            $porPlato = Db::todos('SELECT i.nombre, SUM(i.cantidad) AS cantidad, SUM(i.precio_unitario * i.cantidad) AS total '
                . sprintf($ventas, 'INNER JOIN pedido_items i ON i.pedido_id = p.id')
                . ' GROUP BY i.nombre ORDER BY `total` DESC, i.nombre ASC', [$d, $h]);
            // Por tipo y tamaño ("Pizza Hawaiana" · "Mediana"); los combos no tienen tamaño y ya salen en porPlato.
            $porTamano = Db::todos('SELECT i.nombre, i.variante, SUM(i.cantidad) AS cantidad, SUM(i.precio_unitario * i.cantidad) AS total '
                . sprintf($ventas, 'INNER JOIN pedido_items i ON i.pedido_id = p.id')
                . ' AND i.combo_id IS NULL AND i.variante IS NOT NULL GROUP BY i.nombre, i.variante ORDER BY i.nombre ASC, `total` DESC', [$d, $h]);
            // Los pagos salen de pedido_pagos (un pedido puede cobrarse con varios métodos). Un pedido sin pagos
            // (web sin cobrar, con el método que eligió el cliente) cuenta por su total con ese método.
            $porMetodo = Db::todos("SELECT COALESCE(m.nombre, 'Sin método') AS metodo, SUM(x.monto) AS total "
                . sprintf($ventas, 'INNER JOIN (SELECT pp.pedido_id, pp.metodo_pago, pp.monto FROM pedido_pagos pp
                    UNION ALL SELECT q.id, q.metodo_pago, q.total FROM pedidos q WHERE NOT EXISTS (SELECT 1 FROM pedido_pagos z WHERE z.pedido_id = q.id)) x ON x.pedido_id = p.id
                    LEFT JOIN metodos_pago m ON m.codigo = x.metodo_pago')
                . ' GROUP BY m.nombre ORDER BY `total` DESC', [$d, $h]);
            $porDia = Db::todos("SELECT DATE_FORMAT(DATE(p.creado_en), '%Y-%m-%d') AS fecha, SUM(p.total) AS total "
                . sprintf($ventas, '') . " GROUP BY DATE_FORMAT(DATE(p.creado_en), '%Y-%m-%d') ORDER BY `fecha` ASC", [$d, $h]);
            $compras = Db::valor('SELECT COALESCE(SUM(costo),0) AS total FROM compras c WHERE c.fecha >= ? AND c.fecha < ?', [$d, $h]);
            return [
                'total' => self::n($tot['total']), 'pedidos' => self::n($tot['pedidos']),
                'cobrado' => self::n($tot['cobrado']), 'porCobrar' => Fmt::num(self::n($tot['total']) - self::n($tot['cobrado'])),
                'comprasWeb' => self::n($tot['web']),
                'porPlato' => array_map(fn($x) => ['nombre' => $x['nombre'], 'cantidad' => self::n($x['cantidad']), 'total' => self::n($x['total'])], $porPlato),
                'porTamano' => array_map(fn($x) => ['nombre' => $x['nombre'], 'variante' => $x['variante'], 'cantidad' => self::n($x['cantidad']), 'total' => self::n($x['total'])], $porTamano),
                'porMetodo' => array_map(fn($x) => ['metodo' => $x['metodo'], 'total' => self::n($x['total'])], $porMetodo),
                'porDia' => array_map(fn($x) => ['fecha' => $x['fecha'], 'total' => self::n($x['total'])], $porDia),
                'compras' => self::n($compras),
            ];
        });

        // r.use(['/config', '/metodos-pago', '/reportes'], requireRole('cocina')): el resto pide rol antes del 404.
        foreach (['get', 'post', 'put', 'patch', 'delete'] as $m) {
            $r->$m('/api/(config|metodos-pago|reportes|sonidos)(/.*)?', function (Request $req) {
                Auth::rol($req, 'cocina');
                throw new HttpError(404, 'Ruta no encontrada');
            });
        }
    }
}
