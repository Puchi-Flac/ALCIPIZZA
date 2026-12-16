<?php
declare(strict_types=1);

namespace Alci\Rutas;

use Alci\Core\{Auth, Db, HttpError, Request, Respuesta, Router};
use Alci\Servicios\{Bitacora, Esquema as Z, Menu, Pizzas, TiposBebida, Unidades};

/** Administración del catálogo: platos y extras (rol cocina). Igual que routes/catalogo.js (montado en /api/admin). */
final class Catalogo
{
    private static function unidad(): \Closure
    {
        return Z::opcional(Z::nulable(Unidades::esquema()));
    }

    private static function dinero(): \Closure
    {
        return Z::numero('Precio no válido', entero: 'El precio debe ser un número entero', min: [0, 'El precio no puede ser negativo']);
    }

    /** Máximo de caracteres de la data URL: 8 MB en base64 más el encabezado. */
    public const MEDIO_MAX = 11_200_000;

    /** Imagen (PNG, JPG, WEBP, GIF) o video (MP4, WebM) del plato. */
    private static function medio(): \Closure
    {
        $texto = Z::texto(trim: true, max: [self::MEDIO_MAX, 'El archivo es demasiado grande (máximo 8 MB)']);
        return function (mixed $v, array $path, array &$is) use ($texto) {
            $v = $texto($v, $path, $is);
            if (is_string($v) && str_starts_with($v, 'data:') && !preg_match('#^data:(image/(png|jpeg|webp|gif)|video/(mp4|webm));base64,#', $v)) {
                Z::issue($is, 'Formato no válido (usa PNG, JPG, WEBP, GIF, MP4 o WebM)', $path);
            } elseif (is_string($v) && $v !== '' && !str_starts_with($v, 'data:') && preg_match('#^\s*[a-z][a-z0-9+.-]*:#i', $v) && !preg_match('#^https?://#i', $v)) {
                // Nada de javascript: u otros esquemas: solo data URL o dirección http(s).
                Z::issue($is, 'Dirección no válida (usa https o sube un archivo)', $path);
            }
            return $v;
        };
    }

    private static function platoSchema(): \Closure
    {
        $idPos = Z::numero(entero: true, positivo: true);
        return Z::objeto([
            'nombre' => Z::texto(trim: true, min: [1, 'Escribe el nombre del plato'], max: [120, null]),
            'emoji' => Z::opcional(Z::nulable(Z::texto(trim: true, max: [16, null]))),
            // Foto, GIF o video corto del plato: data URL (máximo 8 MB) o una dirección https.
            'imagenUrl' => Z::opcional(Z::nulable(self::medio())),
            'categoria' => Z::texto(trim: true, min: [1, 'Escribe la categoría'], max: [60, null]),
            'activo' => Z::porDefecto(Z::booleano(), true),
            'orden' => Z::opcional(Z::numero(entero: true, min: [0, null])),
            // Bebida a la venta: plato de la categoría Bebidas ligado a un tipo de bebida.
            'tipoBebidaId' => Z::opcional(Z::nulable($idPos)),
            'variantes' => Z::arreglo(Z::objeto([
                'id' => Z::opcional($idPos),
                // Solo bebidas: producto del inventario que gasta este tamaño (1 und por venta).
                'insumoId' => Z::opcional(Z::nulable($idPos)),
                'nombre' => Z::texto(trim: true, min: [1, 'Escribe el nombre del tamaño'], max: [60, null]),
                'precio' => self::dinero(),
                'multiplicador' => Z::porDefecto(Z::numero(positivo: true, max: [100, null]), 1),
            ]), min: [1, 'Agrega al menos un tamaño con precio'], max: [20, null]),
            'ingredientes' => Z::porDefecto(Z::arreglo(Z::objeto([
                'insumoId' => $idPos,
                'cantidad' => Z::numero(positivo: 'La cantidad debe ser mayor que cero'),
                'unidad' => self::unidad(),
            ]), max: [40, null]), []),
            'salsas' => Z::porDefecto(Z::arreglo($idPos, max: [30, null]), []),
            'extras' => Z::porDefecto(Z::arreglo($idPos, max: [30, null]), []),
        ]);
    }

    private static function extraSchema(): \Closure
    {
        return Z::objeto([
            'nombre' => Z::texto(trim: true, min: [1, 'Escribe el nombre del extra'], max: [120, null]),
            'insumoId' => Z::porDefecto(Z::nulable(Z::numero(entero: true, positivo: true)), null),
            'cantidad' => Z::porDefecto(Z::numero(min: [0, null]), 0),
            'unidad' => self::unidad(),
            'precio' => self::dinero(),
            'grupo' => Z::opcional(Z::nulable(Z::texto(trim: true, max: [40, null]))),
        ]);
    }

    /** `x || null` de JS para textos. */
    private static function oNull(?string $x): ?string { return $x === null || $x === '' ? null : $x; }

    private static function categoriaId(string $nombre): int
    {
        $id = Db::valor('SELECT id FROM categorias WHERE nombre = ? LIMIT 1', [$nombre]);
        if ($id !== null) return (int) $id;
        $max = Db::valor('SELECT MAX(orden) FROM categorias');
        return Db::insertar('categorias', ['nombre' => $nombre, 'orden' => ($max === null ? -1 : (int) $max) + 1]);
    }

    /** Reglas de las bebidas a la venta: categoría Bebidas, tipo existente y cada tamaño ligado a un producto de ese tipo. */
    private static function revisarBebida(array $b, ?int $id): void
    {
        $tipo = $b['tipoBebidaId'] ?? null;
        if ($tipo === null) {
            foreach ($b['variantes'] as $v) {
                if (!empty($v['insumoId'])) throw new HttpError(400, 'Solo las bebidas pueden ligar un tamaño a un producto del inventario');
            }
            return;
        }
        if (!TiposBebida::existe($tipo)) throw new HttpError(400, 'El tipo de bebida no existe');
        if (!preg_match('/^bebidas?$/i', $b['categoria'])) throw new HttpError(400, 'Las bebidas a la venta van en la categoría Bebidas');
        $otra = Db::valor('SELECT id FROM platos WHERE tipo_bebida_id = ?' . ($id ? ' AND id <> ?' : '') . ' LIMIT 1', $id ? [$tipo, $id] : [$tipo]);
        if ($otra !== null) throw new HttpError(409, 'Ya hay una bebida a la venta de ese tipo: agrega los tamaños en esa ficha');
        $vistos = [];
        foreach ($b['variantes'] as $v) {
            if (empty($v['insumoId'])) throw new HttpError(400, "Liga el tamaño {$v['nombre']} a un producto del inventario");
            $ins = Db::uno('SELECT tipo, tipo_bebida_id FROM insumos WHERE id = ?', [$v['insumoId']]);
            if (!$ins || $ins['tipo'] !== 'bebida' || (int) $ins['tipo_bebida_id'] !== $tipo) {
                throw new HttpError(400, "El producto del tamaño {$v['nombre']} no es una bebida de ese tipo");
            }
            if (isset($vistos[$v['insumoId']])) throw new HttpError(400, 'Hay un producto del inventario repetido en los tamaños');
            $vistos[$v['insumoId']] = true;
        }
    }

    private static function revisarReferencias(array $b, ?int $id = null): void
    {
        self::revisarBebida($b, $id);
        $ingIds = array_map(fn($i) => $i['insumoId'], $b['ingredientes']);
        $ins = array_values(array_unique([...$ingIds, ...$b['salsas']]));
        if ($ins) {
            $filas = Db::todos('SELECT id, tipo FROM insumos WHERE id IN (' . Db::marcas($ins) . ')', $ins);
            if (count($filas) !== count($ins)) throw new HttpError(400, 'Hay un insumo que no existe');
            $tipos = array_column($filas, 'tipo', 'id');
            foreach ($b['salsas'] as $id) {
                if (($tipos[$id] ?? null) !== 'salsa') throw new HttpError(400, 'Hay una salsa que no es de tipo salsa');
            }
        }
        if (count(array_unique($ingIds)) !== count($ingIds)) throw new HttpError(400, 'Hay un ingrediente repetido');
        $nombres = array_map(fn($v) => mb_strtolower($v['nombre']), $b['variantes']);
        if (count(array_unique($nombres)) !== count($nombres)) throw new HttpError(400, 'Hay un tamaño repetido');
        if ($b['activo']) {
            foreach ($b['variantes'] as $v) {
                if ($v['precio'] <= 0) throw new HttpError(400, "Pon el precio del tamaño {$v['nombre']} antes de activar el plato");
            }
        }
        $ex = array_values(array_unique($b['extras']));
        if ($ex && (int) Db::valor('SELECT COUNT(*) FROM extras WHERE id IN (' . Db::marcas($ex) . ')', $ex) !== count($ex)) {
            throw new HttpError(400, 'Hay un extra que no existe');
        }
    }

    private static function guardarPlato(?int $id, array $b): int
    {
        $fila = [
            'categoria_id' => self::categoriaId($b['categoria']), 'nombre' => $b['nombre'], 'emoji' => self::oNull($b['emoji'] ?? null),
            'activo' => (int) $b['activo'], 'tipo_bebida_id' => $b['tipoBebidaId'] ?? null,
        ];
        $nuevaImg = self::oNull($b['imagenUrl'] ?? null);
        // Si llega la ruta corta del mismo plato (la foto no se tocó), se conserva lo guardado.
        $conserva = $id && $nuevaImg !== null && preg_match('#^/api/public/medios/plato/(\d+)(\?.*)?$#', $nuevaImg, $m) && (int) $m[1] === $id;
        if ($nuevaImg !== null && !$conserva && preg_match('#^/api/public/medios/plato/\d+#', $nuevaImg)) throw new HttpError(400, 'Imagen no válida');
        if (!$conserva) {
            $actual = $id ? Db::valor('SELECT imagen_url FROM platos WHERE id = ?', [$id]) : null;
            $fila['imagen_url'] = $nuevaImg;
            if ($nuevaImg !== $actual) $fila['imagen_version'] = ((int) ($id ? Db::valor('SELECT imagen_version FROM platos WHERE id = ?', [$id]) : 0)) + 1;
        }
        if (array_key_exists('orden', $b)) $fila['orden'] = $b['orden'];
        if ($id) {
            Db::actualizar('platos', $fila, 'id = ?', [$id]);
        } else {
            if (!array_key_exists('orden', $fila)) {
                $m = Db::valor('SELECT MAX(orden) FROM platos');
                $fila['orden'] = ($m === null ? -1 : (int) $m) + 1;
            }
            $id = Db::insertar('platos', $fila);
        }

        // Variantes: conserva el id de las que se mantienen (los carritos abiertos siguen sirviendo).
        $actuales = array_map('intval', array_column(Db::todos('SELECT id FROM plato_variantes WHERE plato_id = ?', [$id]), 'id'));
        $mantener = [];
        foreach ($b['variantes'] as $v) {
            if (!empty($v['id']) && in_array($v['id'], $actuales, true)) $mantener[] = $v['id'];
        }
        $no = $mantener ?: [0];
        Db::ejecutar('DELETE FROM plato_variantes WHERE plato_id = ? AND id NOT IN (' . Db::marcas($no) . ')', [$id, ...$no]);
        // nombres temporales para no chocar con el índice único (plato, nombre) al renombrar
        foreach ($mantener as $vid) Db::actualizar('plato_variantes', ['nombre' => "__tmp_$vid"], 'id = ?', [$vid]);
        foreach ($b['variantes'] as $orden => $v) {
            $datos = ['nombre' => $v['nombre'], 'precio' => $v['precio'], 'multiplicador' => $v['multiplicador'], 'orden' => $orden,
                'insumo_id' => !empty($v['insumoId']) ? $v['insumoId'] : null, 'pizza_tamano_id' => $v['pizzaTamanoId'] ?? null];
            if (!empty($v['id']) && in_array($v['id'], $mantener, true)) Db::actualizar('plato_variantes', $datos, 'id = ?', [$v['id']]);
            else Db::insertar('plato_variantes', ['plato_id' => $id, ...$datos]);
        }

        Db::ejecutar('DELETE FROM plato_ingredientes WHERE plato_id = ?', [$id]);
        foreach ($b['ingredientes'] as $i) {
            Db::insertar('plato_ingredientes', [
                'plato_id' => $id, 'insumo_id' => $i['insumoId'], 'cantidad' => $i['cantidad'], 'unidad' => self::oNull($i['unidad'] ?? null),
            ]);
        }
        Db::ejecutar('DELETE FROM plato_salsas WHERE plato_id = ?', [$id]);
        foreach (array_unique($b['salsas']) as $s) Db::insertar('plato_salsas', ['plato_id' => $id, 'insumo_id' => $s]);
        Db::ejecutar('DELETE FROM plato_extras WHERE plato_id = ?', [$id]);
        foreach (array_unique($b['extras']) as $e) Db::insertar('plato_extras', ['plato_id' => $id, 'extra_id' => $e]);
        return $id;
    }

    /**
     * Los tipos de pizza (categoría Pizzas) no editan sus tamaños: el precio y el consumo salen del tamaño (Pizzas) y
     * no llevan salsas. Antes de validar solo se asegura que el cuerpo traiga una lista de tamaños para el esquema.
     */
    private static function cuerpoPlato(mixed $body): mixed
    {
        if (is_array($body) && is_string($body['categoria'] ?? null) && Pizzas::esCategoria($body['categoria'])) {
            $body['variantes'] = [['nombre' => 'Tamaño', 'precio' => 0]];
        }
        return $body;
    }

    private static function platoAdmin(int $id): array
    {
        return Menu::admin(Menu::cargarPlatos(false, [$id])[0]);
    }

    private static function filaExtra(array $b): array
    {
        return [
            'nombre' => $b['nombre'], 'insumo_id' => $b['insumoId'] ?? null, 'cantidad' => $b['cantidad'] ?? 0,
            'unidad' => self::oNull($b['unidad'] ?? null), 'precio' => $b['precio'], 'grupo' => self::oNull($b['grupo'] ?? null),
        ];
    }

    private static function revisarInsumo(?int $insumoId): void
    {
        if ($insumoId && Db::valor('SELECT id FROM insumos WHERE id = ?', [$insumoId]) === null) {
            throw new HttpError(400, 'El insumo no existe');
        }
    }

    private static function extra(int $id): ?array
    {
        return Db::uno('SELECT * FROM extras WHERE id = ?', [$id]);
    }

    public static function registrar(Router $r): void
    {
        $r->get('/api/admin/platos', function (Request $req) {
            Auth::rol($req, 'cocina');
            return array_map([Menu::class, 'admin'], Menu::cargarPlatos());
        });

        $r->post('/api/admin/platos', function (Request $req) {
            Auth::rol($req, 'cocina');
            $b = Z::validar(self::platoSchema(), self::cuerpoPlato($req->body));
            $id = Db::tx(function () use ($req, $b) {
                if (Pizzas::esCategoria($b['categoria'])) $b = Pizzas::imponer($b, null);
                self::revisarReferencias($b);
                $nuevo = self::guardarPlato(null, $b);
                Bitacora::registrar($req, "Creó el plato {$b['nombre']}");
                return $nuevo;
            });
            return Respuesta::con(201, self::platoAdmin($id));
        });

        $r->put('/api/admin/platos/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $id = Z::idUrl($p);
            if (Db::valor('SELECT id FROM platos WHERE id = ?', [$id]) === null) throw new HttpError(404, 'Plato no encontrado');
            $b = Z::validar(self::platoSchema(), self::cuerpoPlato($req->body));
            Db::tx(function () use ($req, $b, $id) {
                if (Pizzas::esCategoria($b['categoria'])) $b = Pizzas::imponer($b, $id);
                self::revisarReferencias($b, $id);
                self::guardarPlato($id, $b);
                Bitacora::registrar($req, "Editó el plato {$b['nombre']}");
            });
            return self::platoAdmin($id);
        });

        // Disponible / Agotado del día (platos y bebidas a la venta): no toca `activo` ni el resto del plato.
        $r->put('/api/admin/platos/:id/disponible', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $id = Z::idUrl($p);
            $nombre = Db::valor('SELECT nombre FROM platos WHERE id = ?', [$id]);
            if ($nombre === null) throw new HttpError(404, 'Plato no encontrado');
            ['disponible' => $disp] = Z::validar(Z::objeto(['disponible' => Z::booleano('Indica si está disponible (true o false)')]), $req->body);
            Db::actualizar('platos', ['disponible' => (int) $disp], 'id = ?', [$id]);
            Bitacora::registrar($req, ($disp ? 'Marcó disponible' : 'Marcó agotado') . " el plato $nombre");
            return self::platoAdmin($id);
        });

        $r->delete('/api/admin/platos/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $id = Z::idUrl($p);
            $pl = Db::uno('SELECT * FROM platos WHERE id = ?', [$id]);
            if (!$pl) throw new HttpError(404, 'Plato no encontrado');
            // Borrado real: variantes, ingredientes, salsas, extras y promociones del plato se van con él (CASCADE);
            // los pedidos ya hechos conservan su copia de nombre y precio (plato_id queda en NULL).
            Db::ejecutar('DELETE FROM platos WHERE id = ?', [$id]);
            Bitacora::registrar($req, "Eliminó el plato {$pl['nombre']}");
            return ['ok' => true];
        });

        $r->get('/api/admin/extras', function (Request $req) {
            Auth::rol($req, 'cocina');
            return array_map([Menu::class, 'extraCompleto'], Db::todos('SELECT * FROM extras ORDER BY id'));
        });

        $r->post('/api/admin/extras', function (Request $req) {
            Auth::rol($req, 'cocina');
            $b = Z::validar(self::extraSchema(), $req->body);
            self::revisarInsumo($b['insumoId']);
            if (Db::valor('SELECT id FROM extras WHERE nombre = ? LIMIT 1', [$b['nombre']]) !== null) throw new HttpError(409, 'Ya existe un extra con ese nombre');
            $id = Db::insertar('extras', self::filaExtra($b));
            Bitacora::registrar($req, "Creó el extra {$b['nombre']}");
            return Respuesta::con(201, Menu::extraCompleto(self::extra($id)));
        });

        $r->put('/api/admin/extras/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $id = Z::idUrl($p);
            $actual = self::extra($id);
            if (!$actual) throw new HttpError(404, 'Extra no encontrado');
            $b = Z::validar(self::extraSchema(), array_replace(Menu::extraCompleto($actual), $req->datos()));
            self::revisarInsumo($b['insumoId']);
            Db::actualizar('extras', self::filaExtra($b), 'id = ?', [$id]);
            Bitacora::registrar($req, "Editó el extra {$b['nombre']}");
            return Menu::extraCompleto(self::extra($id));
        });

        $r->delete('/api/admin/extras/:id', function (Request $req, array $p) {
            Auth::rol($req, 'cocina');
            $id = Z::idUrl($p);
            $actual = self::extra($id);
            if (!$actual) throw new HttpError(404, 'Extra no encontrado');
            // Borrado real: sale de los platos (CASCADE); los pedidos ya hechos conservan su copia (extra_id en NULL).
            Db::ejecutar('DELETE FROM extras WHERE id = ?', [$id]);
            Bitacora::registrar($req, "Eliminó el extra {$actual['nombre']}");
            return ['ok' => true];
        });

        // r.use(requireRole('cocina')) en /api/admin: cualquier otra ruta bajo /api/admin pide rol cocina antes del 404.
        // (El Router no escapa el patrón: acepta este regex; sin "?:" porque ":x" lo toma como parámetro.)
        foreach (['get', 'post', 'put', 'patch', 'delete'] as $m) {
            $r->$m('/api/admin(/.*)?', function (Request $req) {
                Auth::rol($req, 'cocina');
                throw new HttpError(404, 'Ruta no encontrada');
            });
        }
    }
}
