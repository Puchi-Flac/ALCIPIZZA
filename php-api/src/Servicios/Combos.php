<?php
declare(strict_types=1);

namespace Alci\Servicios;

use Alci\Core\Db;
use Alci\Core\Fmt;
use Alci\Core\V;

/**
 * Combos: varios platos (con cantidades) bajo un nombre y un precio. Se piden como un plato más.
 * El precio y los componentes los pone siempre el servidor.
 */
final class Combos
{
    private const SELECT = 'SELECT id, nombre, descripcion, precio, media_tipo, media_version, fecha_limite, activo, orden, creado_en,
        (media_url IS NOT NULL) AS tiene_media FROM combos';

    /** Interruptores globales de Promociones: los combos dependen de ambos (por defecto, encendidos). */
    public static function habilitado(?array $cfg = null): bool
    {
        $cfg ??= Config::leer();
        return ($cfg['promocionesActivas'] ?? true) !== false && ($cfg['combosActivos'] ?? true) !== false;
    }

    /** ¿Se puede pedir ahora? Activo y sin pasar de la fecha límite (comparada en hora de Bogotá, sin tareas programadas). */
    public static function vigente(array $c, ?\DateTimeInterface $ahora = null): bool
    {
        if (!$c['activo']) return false;
        return $c['fechaLimite'] === null || Horario::fecha($ahora) <= $c['fechaLimite'];
    }

    /**
     * @param list<array> $filas filas de combos
     * @return list<array> combos en formato de la API, con componentes y precio normal
     */
    private static function armar(array $filas): array
    {
        if (!$filas) return [];
        $ids = array_map(fn($f) => (int) $f['id'], $filas);
        $comps = Db::todos('SELECT * FROM combo_platos WHERE combo_id IN (' . Db::marcas($ids) . ') ORDER BY id', $ids);
        $platoIds = array_values(array_unique(array_map(fn($c) => (int) $c['plato_id'], $comps)));
        $platos = [];
        if ($platoIds) foreach (Menu::cargarPlatos(false, $platoIds) as $p) $platos[$p['id']] = $p;
        $habilitado = self::habilitado();
        return array_map(function ($f) use ($comps, $platos, $habilitado) {
            $id = (int) $f['id'];
            $componentes = [];
            $normal = 0;
            $disponible = true;
            foreach ($comps as $c) {
                if ((int) $c['combo_id'] !== $id) continue;
                $p = $platos[(int) $c['plato_id']] ?? null;
                $v = null;
                foreach ($p['variantes'] ?? [] as $x) if ($x['id'] === (int) $c['variante_id']) { $v = $x; break; }
                $cant = (int) $c['cantidad'];
                if (!$p || !$v || !$p['activo']) $disponible = false;
                else $normal += $v['precio'] * $cant;
                $componentes[] = [
                    'platoId' => (int) $c['plato_id'], 'varianteId' => (int) $c['variante_id'], 'cantidad' => $cant,
                    'nombre' => $p['nombre'] ?? 'Plato no disponible', 'variante' => $v['nombre'] ?? null, 'emoji' => $p['emoji'] ?? null,
                    'disponible' => (bool) ($p['disponible'] ?? false), // false = agotado hoy (o el plato ya no existe)
                    // para personalizar el plato al pedirlo (`sin` y `salsas` del componente)
                    'ingredientes' => array_map(fn($i) => $i['nombre'], $p['ingredientes'] ?? []),
                    'salsas' => Pizzas::esCategoria($p['categoria'] ?? null) ? [] : array_map(fn($s) => $s['nombre'], $p['salsas'] ?? []),
                ];
            }
            $precio = Fmt::num($f['precio']);
            $dto = [
                'id' => $id, 'nombre' => $f['nombre'], 'descripcion' => $f['descripcion'], 'precio' => $precio,
                'precioNormal' => Fmt::num($normal), 'ahorro' => max(0, Fmt::num($normal) - $precio),
                'mediaUrl' => (int) $f['tiene_media'] ? Medios::url('combo', $id, $f['media_version']) : null,
                'mediaTipo' => (int) $f['tiene_media'] ? $f['media_tipo'] : null,
                'fechaLimite' => $f['fecha_limite'] ? substr((string) $f['fecha_limite'], 0, 10) : null,
                'activo' => (bool) (int) $f['activo'], 'orden' => (int) $f['orden'],
                'disponible' => $disponible && $componentes !== [], 'componentes' => $componentes,
            ];
            $dto['vigente'] = $habilitado && $dto['disponible'] && self::vigente($dto);
            return $dto;
        }, $filas);
    }

    /** @return list<array> */
    public static function todos(): array
    {
        return self::armar(Db::todos(self::SELECT . ' ORDER BY orden, id DESC'));
    }

    /** @return list<array> los que se pueden pedir ahora. */
    public static function vigentes(): array
    {
        if (!self::habilitado()) return [];
        return array_values(array_filter(self::todos(), fn($c) => $c['vigente']));
    }

    public static function uno(int $id): ?array
    {
        $f = Db::uno(self::SELECT . ' WHERE id = ?', [$id]);
        return $f ? self::armar([$f])[0] : null;
    }

    // ---------------------------------------------------------------- validación

    private static function fechaValida(mixed $v): bool
    {
        if (!is_string($v) || !preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) return false;
        return checkdate((int) $m[2], (int) $m[3], (int) $m[1]);
    }

    /**
     * Valida el cuerpo completo (ya mezclado con lo existente).
     * @return array{fila: array, platos: list<array>, media: ?array}  media: null = no cambia; [url|null, tipo|null] = cambia.
     */
    public static function validar(array $d): array
    {
        $nombre = is_string($d['nombre'] ?? null) ? Pedidos::trim($d['nombre']) : '';
        if ($nombre === '' || mb_strlen($nombre) > 80) V::fallo('Escribe el nombre del combo (máximo 80 caracteres)', 'nombre');
        $desc = $d['descripcion'] ?? null;
        if ($desc !== null) {
            if (!is_string($desc) || mb_strlen(Pedidos::trim($desc)) > 300) V::fallo('La descripción no puede pasar de 300 caracteres', 'descripcion');
            $desc = Pedidos::trim($desc) ?: null;
        }
        $precio = $d['precio'] ?? null;
        if (!(is_int($precio) || is_float($precio)) || $precio <= 0 || $precio > 100000000) V::fallo('El precio debe ser mayor que 0', 'precio');

        $lista = $d['platos'] ?? null;
        if (!is_array($lista) || !array_is_list($lista) || !$lista) V::fallo('Agrega al menos un plato al combo', 'platos');
        if (count($lista) > 20) V::fallo('Un combo admite máximo 20 platos distintos', 'platos');
        $unidos = []; // plato+variante → cantidad
        foreach ($lista as $i => $c) {
            if (!is_array($c)) V::fallo('Plato no válido', ['platos', $i]);
            $pid = $c['platoId'] ?? null;
            $vid = $c['varianteId'] ?? null;
            $cant = $c['cantidad'] ?? 1;
            if (!is_int($pid) || $pid < 1) V::fallo('Elige el plato', ['platos', $i, 'platoId']);
            if (!is_int($vid) || $vid < 1) V::fallo('Elige el tamaño', ['platos', $i, 'varianteId']);
            if (!is_int($cant) || $cant < 1 || $cant > 20) V::fallo('La cantidad debe estar entre 1 y 20', ['platos', $i, 'cantidad']);
            $ok = Db::valor('SELECT v.id FROM plato_variantes v JOIN platos p ON p.id = v.plato_id
                WHERE v.id = ? AND p.id = ?', [$vid, $pid]);
            if ($ok === null) V::fallo('Ese plato o tamaño ya no existe', ['platos', $i]);
            $k = "$pid:$vid";
            $unidos[$k] = [$pid, $vid, ($unidos[$k][2] ?? 0) + $cant];
        }
        $platos = [];
        foreach ($unidos as [$pid, $vid, $cant]) {
            if ($cant > 20) V::fallo('La cantidad de un mismo plato no puede pasar de 20', 'platos');
            $platos[] = ['plato_id' => $pid, 'variante_id' => $vid, 'cantidad' => $cant];
        }

        $limite = $d['fechaLimite'] ?? null;
        if ($limite !== null && !self::fechaValida($limite)) V::fallo('Fecha límite no válida (AAAA-MM-DD)', 'fechaLimite');
        $act = $d['activo'] ?? true;
        if (!is_bool($act)) V::fallo('"activo" debe ser verdadero o falso', 'activo');

        $media = null;
        if (array_key_exists('media', $d)) {
            $media = $d['media'] === null ? [null, null] : Medios::validar($d['media']);
        }
        return [
            'fila' => ['nombre' => $nombre, 'descripcion' => $desc, 'precio' => $precio, 'fecha_limite' => $limite, 'activo' => (int) $act],
            'platos' => $platos, 'media' => $media,
        ];
    }

    /**
     * Combo listo para pedir: lanza si ya no se puede pedir. Devuelve nombre, precio y componentes (copia).
     * @return array{id: int, nombre: string, precio: int|float, componentes: list<array>}
     */
    public static function paraPedido(int $id): ?array
    {
        $c = self::uno($id);
        if (!$c || !$c['vigente']) return null;
        return ['id' => $c['id'], 'nombre' => $c['nombre'], 'precio' => $c['precio'], 'componentes' => array_map(fn($x) => [
            'plato_id' => $x['platoId'], 'variante_id' => $x['varianteId'], 'nombre' => $x['nombre'], 'variante' => $x['variante'], 'cantidad' => $x['cantidad'],
        ], $c['componentes'])];
    }
}
