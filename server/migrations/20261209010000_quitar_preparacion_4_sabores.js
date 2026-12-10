// Quita la preparación "4 sabores" que sembraba 20261204040000. Las preparaciones siguen siendo editables por la API
// (+ Combinaciones): el dueño puede volver a crearla. Sin FK: los pedidos guardan copia del nombre
// (pedido_items.preparacion), así que no queda nada huérfano. Borrado real.

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex('pizza_preparaciones').where({ nombre: '4 sabores' }).del();
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  if (await knex('pizza_preparaciones').where({ nombre: '4 sabores' }).first('id')) return;
  const [{ m }] = await knex('pizza_preparaciones').max({ m: 'orden' });
  await knex('pizza_preparaciones').insert({ nombre: '4 sabores', sabores: 4, orden: (m ?? -1) + 1 });
}
