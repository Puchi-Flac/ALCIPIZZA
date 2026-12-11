// Unificar la collation de todas las tablas en utf8mb4_unicode_ci.
//
// Problema: las 24 tablas originales de producción (MariaDB 11.8) están en utf8mb4_unicode_ci, pero las migraciones
// no fijaban la collation y las tablas creadas por migración nacieron con el valor por defecto de MariaDB 11.8
// (utf8mb4_uca1400_ai_ci). Comparar columnas de ambos grupos (p. ej. `metodos_pago.codigo = pedido_pagos.metodo_pago`)
// da el error 1267 "Illegal mix of collations". En local/CI (MySQL 8.4, utf8mb4_0900_ai_ci) todas nacían iguales y no fallaba.
//
// REGLA: toda tabla nueva fija `utf8mb4_unicode_ci` en su migración
//   (`t.charset('utf8mb4'); t.collate('utf8mb4_unicode_ci');`). La prueba test/collation.test.js lo vigila.
//
// Qué hace: recorre information_schema.TABLES del esquema actual y convierte (ALTER TABLE ... CONVERT TO) las tablas
// base que no estén en utf8mb4_unicode_ci. Es idempotente: si ya están todas, no hace nada. No usa ALTER DATABASE
// (en Hostinger puede no haber permiso).
// CONVERT TO cambia la collation de TODAS las columnas de texto, incluidas las `_bin` puestas a propósito (en MariaDB
// las columnas JSON son LONGTEXT utf8mb4_bin con CHECK json_valid). Por eso, antes de convertir se guarda la definición
// exacta de cada columna `_bin` (SHOW CREATE TABLE) y después se restaura con MODIFY. Tipos, NULL, DEFAULT y comentarios
// de las demás columnas no cambian: CONVERT TO solo toca la collation.
// Las llaves foráneas sobre columnas de texto se quitan antes de convertir y se vuelven a crear igual después: MariaDB
// 11.8 rechaza el CONVERT (error 1833 "used in a foreign key constraint") aunque FOREIGN_KEY_CHECKS esté en 0.
// FOREIGN_KEY_CHECKS=0 (en la misma conexión) se mantiene mientras tanto y se restaura el valor anterior al terminar. Compatible con MySQL 8.4 y MariaDB 11.8, y con el código anterior (solo
// cambia la collation de las columnas; no hay cambios de esquema que el código note).

const COLLATION = 'utf8mb4_unicode_ci';
const CHARSET = 'utf8mb4';

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  const filas = r => (Array.isArray(r) ? r[0] : r.rows ?? r);
  const q = async (sql, bind = []) => filas(await knex.raw(sql, bind));

  const tablas = await q(
    `SELECT TABLE_NAME AS t FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' AND TABLE_COLLATION <> ?
     ORDER BY TABLE_NAME`, [COLLATION]);
  // También las tablas que ya están en la collation correcta pero tienen alguna columna de texto distinta (no _bin).
  const sueltas = await q(
    `SELECT DISTINCT c.TABLE_NAME AS t FROM information_schema.COLUMNS c
     JOIN information_schema.TABLES x ON x.TABLE_SCHEMA = c.TABLE_SCHEMA AND x.TABLE_NAME = c.TABLE_NAME
     WHERE c.TABLE_SCHEMA = DATABASE() AND x.TABLE_TYPE = 'BASE TABLE' AND x.TABLE_COLLATION = ?
       AND c.COLLATION_NAME IS NOT NULL AND c.COLLATION_NAME <> ? AND c.COLLATION_NAME NOT LIKE '%\\_bin'`,
    [COLLATION, COLLATION]);
  const lista = [...new Set([...tablas, ...sueltas].map(f => f.t))];
  if (!lista.length) return;

  const fk = (await q('SELECT @@SESSION.foreign_key_checks AS v'))[0].v;
  await knex.raw('SET SESSION foreign_key_checks = 0');
  try {
    // Llaves foráneas con columnas de texto en cualquiera de los dos lados de una tabla a convertir.
    const cols = await q(
      `SELECT k.CONSTRAINT_NAME AS n, k.TABLE_NAME AS t, k.COLUMN_NAME AS c, k.REFERENCED_TABLE_NAME AS rt,
              k.REFERENCED_COLUMN_NAME AS rc, k.ORDINAL_POSITION AS o, r.UPDATE_RULE AS ur, r.DELETE_RULE AS dr
       FROM information_schema.KEY_COLUMN_USAGE k
       JOIN information_schema.REFERENTIAL_CONSTRAINTS r ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA
         AND r.TABLE_NAME = k.TABLE_NAME AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME
       JOIN information_schema.COLUMNS c ON c.TABLE_SCHEMA = k.TABLE_SCHEMA AND c.TABLE_NAME = k.TABLE_NAME
         AND c.COLUMN_NAME = k.COLUMN_NAME AND c.COLLATION_NAME IS NOT NULL
       WHERE k.TABLE_SCHEMA = DATABASE() AND k.REFERENCED_TABLE_NAME IS NOT NULL
       ORDER BY k.TABLE_NAME, k.CONSTRAINT_NAME, k.ORDINAL_POSITION`);
    const fks = new Map();
    for (const f of cols) {
      if (!lista.includes(f.t) && !lista.includes(f.rt)) continue;
      const clave = `${f.t}.${f.n}`;
      if (!fks.has(clave)) fks.set(clave, { n: f.n, t: f.t, rt: f.rt, c: [], rc: [], ur: f.ur, dr: f.dr });
      fks.get(clave).c.push(f.c);
      fks.get(clave).rc.push(f.rc);
    }
    for (const fk of fks.values()) await knex.raw(`ALTER TABLE \`${fk.t}\` DROP FOREIGN KEY \`${fk.n}\``);

    for (const tabla of lista) {
      // Definición exacta de las columnas _bin (si hay), para restaurarlas tras la conversión.
      const bin = await q(
        `SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLLATION_NAME LIKE '%\\_bin'`, [tabla]);
      let definiciones = [];
      if (bin.length) {
        const ddl = (await q(`SHOW CREATE TABLE \`${tabla}\``))[0]['Create Table'];
        definiciones = bin.map(({ c }) => {
          const linea = ddl.split('\n').map(l => l.trim().replace(/,$/, '')).find(l => l.startsWith(`\`${c}\` `));
          if (!linea) throw new Error(`No se encontró la definición de ${tabla}.${c} para preservar su collation _bin`);
          return linea;
        });
      }
      await knex.raw(`ALTER TABLE \`${tabla}\` CONVERT TO CHARACTER SET ${CHARSET} COLLATE ${COLLATION}`);
      for (const def of definiciones) await knex.raw(`ALTER TABLE \`${tabla}\` MODIFY ${def}`);
    }

    const ids = a => a.map(x => `\`${x}\``).join(', ');
    for (const fk of fks.values()) {
      await knex.raw(`ALTER TABLE \`${fk.t}\` ADD CONSTRAINT \`${fk.n}\` FOREIGN KEY (${ids(fk.c)}) `
        + `REFERENCES \`${fk.rt}\` (${ids(fk.rc)}) ON DELETE ${fk.dr} ON UPDATE ${fk.ur}`);
    }
  } finally {
    await knex.raw('SET SESSION foreign_key_checks = ?', [fk]);
  }
}

/**
 * Sin efecto: volver a la collation anterior (0900_ai_ci o uca1400_ai_ci según el motor) reintroduciría el error 1267
 * en producción y no hay un valor único al que volver. La conversión además no pierde datos, así que no hace falta deshacerla.
 */
export async function down() {}
