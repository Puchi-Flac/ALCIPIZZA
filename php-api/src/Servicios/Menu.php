<?php
declare(strict_types=1);

namespace Alci\Servicios;

use Alci\Core\Db;
use Alci\Core\Fmt;

/** Igual que services/menu.js. */
final class Menu
{
    /** Platos con todo su detalle (filas internas: incluyen insumoId, multiplicador, unidadInsumo…). */
    public static function cargarPlatos(bool $soloActivos = false, ?array $ids = null): array
    {
        $sql = "SELECT p.id, p.nombre, p.emoji, p.imagen_version, p.activo, p.disponible,
            CASE WHEN LEFT(p.imagen_url, 5) = 'data:' THEN NULL ELSE p.imagen_url END AS imagen_url,
            CASE WHEN LEFT(p.imagen_url, 5) = 'data:' THEN SUBSTRING_INDEX(SUBSTRING(p.imagen_url, 6, 40), ';', 1) END AS imagen_mime, p.orden, c.nombre AS categoria,
            p.tipo_bebida_id, tb.nombre AS tipo_bebida_nombre, tb.media_tipo AS tipo_bebida_media_tipo,
            tb.media_version AS tipo_bebida_media_version, (tb.media_url IS NOT NULL) AS tipo_bebida_tiene_media
            FROM platos p JOIN categorias c ON c.id = p.categoria_id
            LEFT JOIN tipos_bebida tb ON tb.id = p.tipo_bebida_id WHERE 1=1";
        $p = [];
        if ($soloActivos) $sql .= ' AND p.activo = 1';
        if ($ids !== null) {
            if (!$ids) return [];
            $sql .= ' AND p.id IN (' . Db::marcas($ids) . ')';
            array_push($p, ...array_values($ids));
        }
        // "Bebidas" siempre de última; las demás categorías por su orden.
        $platos = Db::todos($sql . " ORDER BY (LOWER(c.nombre) IN ('bebidas', 'bebida')), c.orden, p.orden, p.id", $p);
        if (!$platos) return [];
        $pid = array_map(fn($x) => (int) $x['id'], $platos);
        $in = Db::marcas($pid);

        $variantes = Db::todos("SELECT * FROM plato_variantes WHERE plato_id IN ($in) ORDER BY orden, id", $pid);
        $ingredientes = Db::todos("SELECT pi.plato_id, pi.insumo_id, pi.cantidad, pi.unidad, i.nombre, i.unidad AS unidadInsumo
            FROM plato_ingredientes pi JOIN insumos i ON i.id = pi.insumo_id
            WHERE pi.plato_id IN ($in) ORDER BY i.id", $pid);
        $salsas = Db::todos("SELECT ps.plato_id, ps.insumo_id, i.nombre
            FROM plato_salsas ps JOIN insumos i ON i.id = ps.insumo_id
            WHERE ps.plato_id IN ($in) ORDER BY i.id", $pid);
        $extras = Db::todos("SELECT pe.plato_id, e.* FROM plato_extras pe JOIN extras e ON e.id = pe.extra_id
            WHERE pe.plato_id IN ($in) ORDER BY e.id", $pid);

        $de = fn(array $filas, int $id) => array_values(array_filter($filas, fn($f) => (int) $f['plato_id'] === $id));
        return array_map(function ($p) use ($variantes, $ingredientes, $salsas, $extras, $de) {
            $id = (int) $p['id'];
            // Una foto, GIF o video guardado como data URL no viaja en el listado: se pide aparte por su ruta corta.
            $subida = $p['imagen_mime'] !== null && Medios::tipoDeMime($p['imagen_mime']) !== null;
            return [
                'id' => $id, 'nombre' => $p['nombre'], 'emoji' => $p['emoji'],
                'imagen_url' => $subida ? Medios::url('plato', $id, $p['imagen_version']) : $p['imagen_url'],
                'imagen_tipo' => $subida ? Medios::tipoDeMime($p['imagen_mime']) : null,
                'activo' => (bool) (int) $p['activo'], 'disponible' => (bool) (int) $p['disponible'], 'orden' => (int) $p['orden'], 'categoria' => $p['categoria'],
                'tipoBebidaId' => $p['tipo_bebida_id'] !== null ? (int) $p['tipo_bebida_id'] : null,
                'tipoBebida' => $p['tipo_bebida_id'] !== null ? [
                    'id' => (int) $p['tipo_bebida_id'], 'nombre' => $p['tipo_bebida_nombre'],
                    'mediaUrl' => (int) $p['tipo_bebida_tiene_media'] ? Medios::url('tipo-bebida', (int) $p['tipo_bebida_id'], $p['tipo_bebida_media_version']) : null,
                    'mediaTipo' => (int) $p['tipo_bebida_tiene_media'] ? $p['tipo_bebida_media_tipo'] : null,
                ] : null,
                'variantes' => array_map(fn($v) => [
                    'id' => (int) $v['id'], 'nombre' => $v['nombre'], 'precio' => Fmt::num($v['precio']),
                    'multiplicador' => Fmt::num($v['multiplicador']),
                    'insumoId' => isset($v['insumo_id']) ? (int) $v['insumo_id'] : null,
                    'pizzaTamanoId' => isset($v['pizza_tamano_id']) ? (int) $v['pizza_tamano_id'] : null,
                ], $de($variantes, $id)),
                'ingredientes' => array_map(fn($i) => [
                    'insumoId' => (int) $i['insumo_id'], 'nombre' => $i['nombre'], 'cantidad' => Fmt::num($i['cantidad']),
                    'unidad' => $i['unidad'], 'unidadInsumo' => $i['unidadInsumo'],
                ], $de($ingredientes, $id)),
                'salsas' => array_map(fn($s) => ['insumoId' => (int) $s['insumo_id'], 'nombre' => $s['nombre']], $de($salsas, $id)),
                'extras' => array_map([self::class, 'extraCompleto'], $de($extras, $id)),
            ];
        }, $platos);
    }

    public static function extraCompleto(array $e): array
    {
        return [
            'id' => (int) $e['id'], 'nombre' => $e['nombre'],
            'insumoId' => isset($e['insumo_id']) ? (int) $e['insumo_id'] : null,
            'cantidad' => Fmt::num($e['cantidad'] ?? null), 'unidad' => $e['unidad'] ?? null,
            'precio' => Fmt::num($e['precio']), 'grupo' => ($e['grupo'] ?? '') ?: null,
        ];
    }

    private static function extraCorto(array $e): array
    {
        return ['id' => $e['id'], 'nombre' => $e['nombre'], 'precio' => $e['precio'], 'grupo' => $e['grupo']];
    }

    /** Plato del menú público. */
    public static function publico(array $p, array $promos = []): array
    {
        // promoción por plato o categoría que más rebaja el primer tamaño (el total se anuncia en la config pública)
        $mejor = null;
        $ref = $p['variantes'][0]['precio'] ?? 0;
        $fila = [['plato_id' => $p['id'], 'categoria' => $p['categoria'], 'precio_unitario' => $ref]];
        $desc = 0;
        foreach ($promos as $pr) {
            if ($pr['alcance'] === 'total') continue;
            $d = Promociones::descuentoDe($pr, $fila, $ref);
            if ($d > $desc) { $desc = $d; $mejor = $pr; }
        }
        $precioPromo = function (array $v) use ($mejor) {
            if (!$mejor) return null;
            $fv = [['plato_id' => $mejor['platoId'], 'categoria' => $mejor['categoria'], 'precio_unitario' => $v['precio']]];
            $fv[0] = ['plato_id' => $mejor['alcance'] === 'plato' ? $mejor['platoId'] : null, 'categoria' => $mejor['categoria']] + ['precio_unitario' => $v['precio']];
            return $v['precio'] - Promociones::descuentoDe($mejor, $fv, $v['precio']);
        };
        $pizza = Pizzas::esCategoria($p['categoria']);
        return [
            'id' => $p['id'], 'nombre' => $p['nombre'], 'emoji' => $p['emoji'] ?? null, 'imagenUrl' => $p['imagen_url'] ?: null, 'imagenTipo' => $p['imagen_tipo'],
            'categoria' => $p['categoria'], 'tipoBebida' => $p['tipoBebida'], 'esPizza' => $pizza, 'disponible' => $p['disponible'],
            'promocion' => $mejor ? ['id' => $mejor['id'], 'nombre' => $mejor['nombre'], 'etiqueta' => $mejor['etiqueta']] : null,
            'variantes' => array_map(fn($v) => ['id' => $v['id'], 'nombre' => $v['nombre'], 'precio' => $v['precio'], 'precioPromo' => $precioPromo($v),
                'pizzaTamanoId' => $v['pizzaTamanoId'] ?? null], $p['variantes']),
            'ingredientes' => array_map(fn($i) => $i['nombre'], $p['ingredientes']),
            'salsas' => $pizza ? [] : array_map(fn($s) => $s['nombre'], $p['salsas']), // las pizzas no llevan salsas
            'extras' => array_map([self::class, 'extraCorto'], $p['extras']),
        ];
    }

    /** Plato completo para administración. */
    public static function admin(array $p): array
    {
        return [
            'id' => $p['id'], 'nombre' => $p['nombre'], 'emoji' => $p['emoji'] ?? null, 'imagenUrl' => $p['imagen_url'] ?: null, 'imagenTipo' => $p['imagen_tipo'],
            'categoria' => $p['categoria'], 'activo' => $p['activo'], 'disponible' => $p['disponible'], 'orden' => $p['orden'],
            'tipoBebidaId' => $p['tipoBebidaId'],
            'variantes' => $p['variantes'],
            'ingredientes' => array_map(fn($i) => [
                'insumoId' => $i['insumoId'], 'nombre' => $i['nombre'], 'cantidad' => $i['cantidad'], 'unidad' => $i['unidad'],
                'unidadInsumo' => $i['unidadInsumo'] ?? null,
            ], $p['ingredientes']),
            'salsas' => $p['salsas'],
            'extras' => array_map([self::class, 'extraCorto'], $p['extras']),
        ];
    }
}
