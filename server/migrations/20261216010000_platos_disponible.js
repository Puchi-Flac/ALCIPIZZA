// Disponible / Agotado: interruptor del día para cada plato y cada bebida a la venta (las bebidas son filas de `platos`).
// Distinto de `activo` (publicado o no en el catálogo): un plato agotado sigue en el menú, pero no se puede pedir.
// Solo agrega la columna con valor 1, así que el código anterior sigue funcionando mientras llega el nuevo.
// Compatible con MySQL 8.4 y MariaDB 11.8.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.schema.alterTable('platos', t => {
    t.boolean('disponible').notNullable().defaultTo(true);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.alterTable('platos', t => t.dropColumn('disponible'));
}
