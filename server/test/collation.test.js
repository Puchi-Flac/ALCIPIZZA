import { afterAll, describe, expect, it } from 'vitest';
import { db } from './helpers.js';

// Guardián de collation: en producción (MariaDB 11.8) las tablas originales son utf8mb4_unicode_ci y una tabla creada
// sin fijar collation nace en utf8mb4_uca1400_ai_ci, lo que rompe los JOIN con el error 1267. Local y CI usan
// la misma MariaDB 11.8 que producción, así que el fallo se ve en las pruebas; aquí se exige que todo el esquema quede en utf8mb4_unicode_ci tras migrar.
const REGLA = 'Fija `t.charset(\'utf8mb4\'); t.collate(\'utf8mb4_unicode_ci\');` en la migración que crea la tabla (o añade la conversión a una migración nueva).';

afterAll(() => db.destroy());

describe('Collation del esquema', () => {
  it('todas las tablas base están en utf8mb4_unicode_ci', async () => {
    const [filas] = await db.raw(
      `SELECT TABLE_NAME AS tabla, TABLE_COLLATION AS collation FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_COLLATION <> 'utf8mb4_unicode_ci'`);
    const mal = filas.map(f => `${f.tabla} (${f.collation})`);
    expect(mal, `Tablas fuera de utf8mb4_unicode_ci: ${mal.join(', ')}. ${REGLA}`).toEqual([]);
  });

  it('ninguna columna de texto tiene otra collation, salvo las _bin deliberadas', async () => {
    const [filas] = await db.raw(
      `SELECT c.TABLE_NAME AS tabla, c.COLUMN_NAME AS columna, c.COLLATION_NAME AS collation
       FROM information_schema.COLUMNS c
       JOIN information_schema.TABLES t ON t.TABLE_SCHEMA = c.TABLE_SCHEMA AND t.TABLE_NAME = c.TABLE_NAME
       WHERE c.TABLE_SCHEMA = DATABASE() AND t.TABLE_TYPE = 'BASE TABLE' AND c.COLLATION_NAME IS NOT NULL
         AND c.COLLATION_NAME <> 'utf8mb4_unicode_ci' AND c.COLLATION_NAME NOT LIKE '%\\_bin'`);
    const mal = filas.map(f => `${f.tabla}.${f.columna} (${f.collation})`);
    expect(mal, `Columnas fuera de utf8mb4_unicode_ci: ${mal.join(', ')}. ${REGLA}`).toEqual([]);
  });
});
