// Costo de domicilio aplicado a cada pedido: `pedidos.costo_domicilio` guarda lo que se sumó al total al crearlo
// (0 en los pedidos de mesa o para llevar, en modo "solo informativo" y en todos los anteriores). Así, cambiar
// el costo en Ajustes no altera pedidos ya hechos. El costo y su modo viven en el JSON de `config`
// (domicilioCosto, domicilioCostoModo, domicilioCostoTickets): no necesitan migración, el código aplica los valores
// por defecto. Compatible con MySQL 8.4 y MariaDB 11.8.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.schema.alterTable('pedidos', t => {
    t.integer('costo_domicilio').unsigned().notNullable().defaultTo(0);
  });
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.alterTable('pedidos', t => t.dropColumn('costo_domicilio'));
}
