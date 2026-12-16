<?php
declare(strict_types=1);

namespace Alci\Servicios;

use Alci\Core\Db;
use Alci\Core\Fmt;
use Alci\Core\HttpError;
use Alci\Core\V;

/**
 * Pizzas: tamaños (definen el precio de todos los tipos), preparaciones (cuántos sabores lleva una pizza) y
 * pizzas combinadas. Un tipo de pizza es un plato de la categoría "Pizzas"; sus variantes son los tamaños
 * (`plato_variantes.pizza_tamano_id`) y se sincronizan al crear, editar o borrar un tamaño.
 */
final class Pizzas
{
    public const SABORES_MAX = 4;

    /** ¿Es la categoría de los tipos de pizza? */
    public static function esCategoria(?string $nombre): bool
    {
        return $nombre !== null && preg_match('/^pizzas?$/i', trim($nombre)) === 1;
    }

    // ---------------------------------------------------------------- tamaños

    private const SEL_TAMANO = 'SELECT t.id, t.nombre, t.precio, t.multiplicador, t.porciones, t.orden, t.activo,
        (SELECT COUNT(*) FROM plato_variantes v WHERE v.pizza_tamano_id = t.id) AS platos FROM pizza_tamanos t';

    private static function tamanoDto(array $f): array
    {
        return [
            'id' => (int) $f['id'], 'nombre' => $f['nombre'], 'precio' => Fmt::num($f['precio']),
            'multiplicador' => Fmt::num($f['multiplicador']), 'porciones' => (int) $f['porciones'],
            'orden' => (int) $f['orden'], 'activo' => (bool) (int) $f['activo'], 'platos' => (int) $f['platos'],
        ];
    }

    /** @return list<array> todos (o solo los activos), por su orden. */
    public static function tamanos(bool $soloActivos = false): array
    {
        return array_map([self::class, 'tamanoDto'], Db::todos(self::SEL_TAMANO . ($soloActivos ? ' WHERE t.activo = 1' : '') . ' ORDER BY t.orden, t.id'));
    }

    public static function tamano(int $id): array
    {
        $f = Db::uno(self::SEL_TAMANO . ' WHERE t.id = ?', [$id]);
        return $f ? self::tamanoDto($f) : throw new HttpError(404, 'Tamaño de pizza no encontrado');
    }

    /** Valida un tamaño (ya mezclado con lo existente). @return array fila de pizza_tamanos */
    public static function validarTamano(array $d, ?int $id = null): array
    {
        $nombre = is_string($d['nombre'] ?? null) ? Pedidos::trim($d['nombre']) : '';
        if ($nombre === '' || mb_strlen($nombre) > 60) V::fallo('Escribe el nombre del tamaño (máximo 60 caracteres)', 'nombre');
        $dup = Db::valor('SELECT id FROM pizza_tamanos WHERE nombre = ?' . ($id ? ' AND id <> ?' : '') . ' LIMIT 1', $id ? [$nombre, $id] : [$nombre]);
        if ($dup !== null) throw new HttpError(409, 'Ya existe un tamaño de pizza con ese nombre');
        $precio = $d['precio'] ?? null;
        if (!(is_int($precio) || (is_float($precio) && floor($precio) == $precio)) || $precio < 0 || $precio > 100000000) {
            V::fallo('El precio debe ser un número entero de pesos (0 o más)', 'precio');
        }
        $mult = $d['multiplicador'] ?? null;
        if (!(is_int($mult) || is_float($mult)) || $mult <= 0 || $mult > 100) V::fallo('El consumo debe ser un número mayor que 0 (máximo 100)', 'multiplicador');
        $porc = $d['porciones'] ?? null;
        if (!is_int($porc) || $porc < 1 || $porc > 100) V::fallo('Las porciones deben ser un entero entre 1 y 100', 'porciones');
        $orden = $d['orden'] ?? 0;
        if (!is_int($orden) || $orden < 0 || $orden > 32000) V::fallo('El orden debe ser un entero de 0 en adelante', 'orden');
        $activo = $d['activo'] ?? true;
        if (!is_bool($activo)) V::fallo('"activo" debe ser verdadero o falso', 'activo');
        return ['nombre' => $nombre, 'precio' => $precio, 'multiplicador' => $mult, 'porciones' => $porc, 'orden' => $orden, 'activo' => (int) $activo];
    }

    /** Ids de los platos de la categoría Pizzas. @return list<int> */
    private static function idsPlatosPizza(): array
    {
        return array_map('intval', array_column(Db::todos(
            "SELECT p.id FROM platos p JOIN categorias c ON c.id = p.categoria_id WHERE LOWER(c.nombre) IN ('pizzas', 'pizza')"), 'id'));
    }

    /**
     * Deja las variantes de los tipos de pizza (todos, o solo $platoId) iguales a los tamaños activos: liga la que ya
     * existe (por tamaño o, si no estaba ligada, por nombre) y le pone nombre, precio, consumo y orden del tamaño;
     * crea la que falte. No toca las variantes con otro nombre. Dentro de Db::tx.
     */
    public static function sincronizar(?int $platoId = null): void
    {
        $tamanos = array_filter(self::tamanos(), fn($t) => $t['activo']);
        foreach ($platoId !== null ? [$platoId] : self::idsPlatosPizza() as $pid) {
            $vars = Db::todos('SELECT id, nombre, pizza_tamano_id FROM plato_variantes WHERE plato_id = ?', [$pid]);
            foreach ($tamanos as $t) {
                $datos = ['nombre' => $t['nombre'], 'precio' => $t['precio'], 'multiplicador' => $t['multiplicador'], 'orden' => $t['orden'], 'pizza_tamano_id' => $t['id']];
                $v = null;
                foreach ($vars as $x) if ((int) $x['pizza_tamano_id'] === $t['id']) { $v = $x; break; }
                if (!$v) foreach ($vars as $x) if ($x['pizza_tamano_id'] === null && $x['nombre'] === $t['nombre']) { $v = $x; break; }
                if ($v) Db::actualizar('plato_variantes', $datos, 'id = ?', [(int) $v['id']]);
                else Db::insertar('plato_variantes', ['plato_id' => $pid, ...$datos]);
            }
        }
    }

    /**
     * Quita un tamaño de las pizzas (al borrarlo o desactivarlo): borra sus variantes. 409 si alguna pizza ACTIVA
     * se quedaría sin ningún tamaño. Los pedidos ya hechos guardan copia del nombre y el precio. Dentro de Db::tx.
     */
    public static function retirarTamano(int $id, string $nombre): void
    {
        $solas = array_column(Db::todos(
            "SELECT p.nombre FROM platos p JOIN categorias c ON c.id = p.categoria_id
             WHERE LOWER(c.nombre) IN ('pizzas', 'pizza') AND p.activo = 1
               AND EXISTS (SELECT 1 FROM plato_variantes v WHERE v.plato_id = p.id AND v.pizza_tamano_id = ?)
               AND NOT EXISTS (SELECT 1 FROM plato_variantes v2 WHERE v2.plato_id = p.id AND (v2.pizza_tamano_id IS NULL OR v2.pizza_tamano_id <> ?))
             ORDER BY p.nombre", [$id, $id]), 'nombre');
        if ($solas) {
            throw new HttpError(409, "No se puede quitar el tamaño $nombre: estas pizzas activas solo tienen ese tamaño: " . implode(', ', $solas)
                . '. Agrega otro tamaño o desactiva esas pizzas primero.', 'TAMANO_EN_USO');
        }
        Db::ejecutar('DELETE FROM plato_variantes WHERE pizza_tamano_id = ?', [$id]);
    }

    /** Antes de renombrar un tamaño: ninguna pizza puede tener ya otra variante (sin ligar) con ese nombre. */
    public static function revisarNombreLibre(int $id, string $nombre): void
    {
        $choca = Db::valor("SELECT v.id FROM plato_variantes v JOIN platos p ON p.id = v.plato_id JOIN categorias c ON c.id = p.categoria_id
            WHERE LOWER(c.nombre) IN ('pizzas', 'pizza') AND v.nombre = ? AND (v.pizza_tamano_id IS NULL OR v.pizza_tamano_id <> ?) LIMIT 1", [$nombre, $id]);
        if ($choca !== null) throw new HttpError(409, "Hay pizzas con otro tamaño llamado $nombre: quítalo o usa otro nombre");
    }

    /**
     * Variantes de un tipo de pizza al guardarlo: siempre los tamaños activos con su precio (el precio del cuerpo se
     * ignora), más las variantes antiguas sin tamaño que ya tenía y que el cuerpo conserva. Sin salsas.
     */
    public static function imponer(array $b, ?int $platoId): array
    {
        if (($b['tipoBebidaId'] ?? null) !== null) throw new HttpError(400, 'Las bebidas a la venta van en la categoría Bebidas');
        $tamanos = array_values(array_filter(self::tamanos(), fn($t) => $t['activo']));
        if (!$tamanos) throw new HttpError(400, 'Crea al menos un tamaño de pizza antes de guardar tipos de pizza');
        $actuales = $platoId ? Db::todos('SELECT id, nombre, pizza_tamano_id FROM plato_variantes WHERE plato_id = ?', [$platoId]) : [];
        $variantes = [];
        $usadas = [];
        foreach ($tamanos as $t) {
            $v = null;
            foreach ($actuales as $x) if ((int) $x['pizza_tamano_id'] === $t['id']) { $v = $x; break; }
            if (!$v) foreach ($actuales as $x) if ($x['pizza_tamano_id'] === null && $x['nombre'] === $t['nombre']) { $v = $x; break; }
            if ($v) $usadas[(int) $v['id']] = true;
            $variantes[] = ['id' => $v ? (int) $v['id'] : null, 'nombre' => $t['nombre'], 'precio' => $t['precio'], 'multiplicador' => $t['multiplicador'], 'pizzaTamanoId' => $t['id']];
        }
        foreach ($b['variantes'] as $v) {
            $id = $v['id'] ?? null;
            if (!$id || isset($usadas[$id])) continue;
            foreach ($actuales as $x) {
                if ((int) $x['id'] === $id && $x['pizza_tamano_id'] === null) { $variantes[] = $v; $usadas[$id] = true; break; }
            }
        }
        $b['variantes'] = $variantes;
        $b['salsas'] = [];
        return $b;
    }

    // ---------------------------------------------------------------- preparaciones

    private static function prepDto(array $f): array
    {
        return ['id' => (int) $f['id'], 'nombre' => $f['nombre'], 'sabores' => (int) $f['sabores'], 'orden' => (int) $f['orden'], 'activo' => (bool) (int) $f['activo']];
    }

    /** @return list<array> */
    public static function preparaciones(bool $soloActivas = false): array
    {
        return array_map([self::class, 'prepDto'], Db::todos('SELECT * FROM pizza_preparaciones' . ($soloActivas ? ' WHERE activo = 1' : '') . ' ORDER BY orden, id'));
    }

    public static function preparacion(int $id): array
    {
        $f = Db::uno('SELECT * FROM pizza_preparaciones WHERE id = ?', [$id]);
        return $f ? self::prepDto($f) : throw new HttpError(404, 'Preparación de pizza no encontrada');
    }

    /** @return array fila de pizza_preparaciones */
    public static function validarPreparacion(array $d, ?int $id = null): array
    {
        $nombre = is_string($d['nombre'] ?? null) ? Pedidos::trim($d['nombre']) : '';
        if ($nombre === '' || mb_strlen($nombre) > 60) V::fallo('Escribe el nombre de la preparación (máximo 60 caracteres)', 'nombre');
        $dup = Db::valor('SELECT id FROM pizza_preparaciones WHERE nombre = ?' . ($id ? ' AND id <> ?' : '') . ' LIMIT 1', $id ? [$nombre, $id] : [$nombre]);
        if ($dup !== null) throw new HttpError(409, 'Ya existe una preparación con ese nombre');
        $sab = $d['sabores'] ?? null;
        if (!is_int($sab) || $sab < 1 || $sab > self::SABORES_MAX) V::fallo('Los sabores deben ser un entero entre 1 y ' . self::SABORES_MAX, 'sabores');
        $orden = $d['orden'] ?? 0;
        if (!is_int($orden) || $orden < 0 || $orden > 32000) V::fallo('El orden debe ser un entero de 0 en adelante', 'orden');
        $activo = $d['activo'] ?? true;
        if (!is_bool($activo)) V::fallo('"activo" debe ser verdadero o falso', 'activo');
        return ['nombre' => $nombre, 'sabores' => $sab, 'orden' => $orden, 'activo' => (int) $activo];
    }

    // ---------------------------------------------------------------- lectura pública

    /**
     * Para armar el pedido de una pizza: tamaños y preparaciones activos y, por cada tipo de pizza activo, sus
     * ingredientes ("¿Qué lleva?"; el frontend une los de los sabores elegidos sin repetir).
     */
    public static function publico(): array
    {
        $tipos = [];
        foreach (Menu::cargarPlatos(true) as $p) {
            if (!self::esCategoria($p['categoria'])) continue;
            $tipos[] = ['platoId' => $p['id'], 'nombre' => $p['nombre'], 'disponible' => $p['disponible'], 'ingredientes' => array_map(fn($i) => $i['nombre'], $p['ingredientes'])];
        }
        return [
            'tamanos' => array_map(fn($t) => array_diff_key($t, ['platos' => 0]), self::tamanos(true)),
            'preparaciones' => self::preparaciones(true),
            'tipos' => $tipos,
        ];
    }

    // ---------------------------------------------------------------- pedidos

    /**
     * Sabores de un ítem de pizza (ya validado el formato). Devuelve los platos de cada sabor, la preparación y la
     * fracción de cada uno. platoId es el tipo principal: con más de un sabor debe estar entre los elegidos.
     * @param array $p plato principal (Menu::cargarPlatos) · $v su variante elegida · $platos platos activos por id
     * @return array{sabores: list<array>, preparacion: ?string}
     */
    public static function resolver(array $c, array $p, array $v, array $platos): array
    {
        $prepId = $c['preparacionId'] ?? null;
        $ids = $c['sabores'] ?? [];
        if ($prepId === null) {
            if (count($ids) > 1) throw new HttpError(400, 'Elige la preparación de la pizza');
            $n = 1;
            $prep = null;
        } else {
            $f = Db::uno('SELECT nombre, sabores FROM pizza_preparaciones WHERE id = ? AND activo = 1', [$prepId]);
            if (!$f) throw new HttpError(400, 'La preparación elegida ya no está disponible');
            $n = (int) $f['sabores'];
            $prep = $f['nombre'];
        }
        if ($n === 1) {
            if ($ids && $ids !== [$p['id']]) throw new HttpError(400, "Con {$prep} el único sabor es {$p['nombre']}");
            $ids = [$p['id']];
        } else {
            if (count($ids) !== $n) throw new HttpError(400, "$prep lleva $n sabores: elige $n tipos de pizza");
            if (count(array_unique($ids)) !== $n) throw new HttpError(400, 'Los sabores de la pizza deben ser distintos');
            if (!in_array($p['id'], $ids, true)) throw new HttpError(400, 'El plato principal debe ser uno de los sabores elegidos');
            if (($v['pizzaTamanoId'] ?? null) === null) throw new HttpError(400, 'Elige un tamaño de pizza (Personal, Mediana, Familiar…) para combinar sabores');
        }
        $sabores = [];
        foreach ($ids as $id) {
            $sp = $platos[$id] ?? null;
            if (!$sp || !self::esCategoria($sp['categoria'])) throw new HttpError(400, 'Hay un tipo de pizza que ya no está disponible');
            if ($n > 1) {
                $ok = false;
                foreach ($sp['variantes'] as $x) if ($x['pizzaTamanoId'] === $v['pizzaTamanoId']) { $ok = true; break; }
                if (!$ok) throw new HttpError(400, "{$sp['nombre']} no tiene el tamaño {$v['nombre']}");
            }
            $sabores[] = ['plato_id' => $sp['id'], 'nombre' => $sp['nombre'], 'fraccion' => round(1 / $n, 5)];
        }
        return ['sabores' => $sabores, 'preparacion' => $prep];
    }
}
