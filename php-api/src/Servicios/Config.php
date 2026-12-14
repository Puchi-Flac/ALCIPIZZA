<?php
declare(strict_types=1);

namespace Alci\Servicios;

use Alci\Core\Db;

final class Config
{
    /** Sonidos de notificación de cocina (los sintetiza el navegador). */
    public const SONIDOS = ['campana', 'timbre', 'pulso', 'arpegio', 'alarma'];

    /** Config general como array asociativo ([] si no existe). */
    public static function leer(): array
    {
        $v = Db::valor("SELECT valor FROM config WHERE clave = 'general'");
        $d = is_string($v) ? json_decode($v, true) : null;
        return is_array($d) ? $d : [];
    }

    /** Tiques que pueden mostrar el costo del domicilio. */
    public const DOMICILIO_TICKETS = ['preticket', 'mesera', 'tirilla'];

    /**
     * Costo de domicilio con sus valores por defecto: $3.000, solo informativo y visible en todos los tiques.
     * @return array{costo: int, modo: string, tickets: array<string, bool>}
     */
    public static function domicilio(?array $cfg = null): array
    {
        $cfg ??= self::leer();
        $costo = $cfg['domicilioCosto'] ?? 3000;
        $t = is_array($cfg['domicilioCostoTickets'] ?? null) ? $cfg['domicilioCostoTickets'] : [];
        $tickets = [];
        foreach (self::DOMICILIO_TICKETS as $k) $tickets[$k] = ($t[$k] ?? true) !== false;
        return [
            'costo' => is_numeric($costo) ? max(0, (int) round((float) $costo)) : 3000,
            'modo' => ($cfg['domicilioCostoModo'] ?? 'informativo') === 'sumar' ? 'sumar' : 'informativo',
            'tickets' => $tickets,
        ];
    }

    public static function guardar(array $cfg): void
    {
        $json = json_encode($cfg ?: new \stdClass(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        Db::ejecutar("INSERT INTO config (clave, valor) VALUES ('general', ?) ON DUPLICATE KEY UPDATE valor = VALUES(valor)", [$json]);
    }

    public static function aMetodo(array $m): array
    {
        return ['codigo' => $m['codigo'], 'nombre' => $m['nombre'], 'numero' => $m['numero'] ?? null, 'activo' => (bool) (int) $m['activo'],
            'qrUrl' => ($m['qr_url'] ?? '') !== '' ? $m['qr_url'] : null];
    }

    public static function metodosPago(bool $soloActivos = false): array
    {
        $where = $soloActivos ? ' WHERE activo = 1' : '';
        return array_map([self::class, 'aMetodo'], Db::todos('SELECT * FROM metodos_pago' . $where . ' ORDER BY orden'));
    }
}
