// Pizzas editables: el tamaño define el precio (todos los tipos cuestan lo mismo) y la preparación define cuántos
// sabores lleva una pizza (1 Completa, Mitad y mitad; "4 sabores" se quitó después, ver 20261209010000). Solo agrega: las variantes de los tipos de pizza
// (platos de la categoría Pizzas) se ligan a su tamaño con `plato_variantes.pizza_tamano_id`, así el flujo de pedidos
// actual (varianteId) no cambia. Borrado real: sin archivado.

const TAMANOS = [
  { nombre: 'Personal', precio: 22000, multiplicador: 0.5, porciones: 4 },
  { nombre: 'Mediana', precio: 37000, multiplicador: 1, porciones: 8 },
  { nombre: 'Familiar', precio: 47000, multiplicador: 1.5, porciones: 8 },
];
const PREPARACIONES = [
  { nombre: '1 Completa', sabores: 1 },
  { nombre: 'Mitad y mitad', sabores: 2 },
];

/** Siembra los tamaños y preparaciones que falten (por nombre). Idempotente. @param {import('knex').Knex} knex */
async function sembrarTablas(knex) {
  let [{ m }] = await knex('pizza_tamanos').max({ m: 'orden' });
  let orden = (m ?? -1) + 1;
  for (const t of TAMANOS) {
    if (await knex('pizza_tamanos').where({ nombre: t.nombre }).first('id')) continue;
    await knex('pizza_tamanos').insert({ ...t, orden: orden++ });
  }
  [{ m }] = await knex('pizza_preparaciones').max({ m: 'orden' });
  orden = (m ?? -1) + 1;
  for (const p of PREPARACIONES) {
    if (await knex('pizza_preparaciones').where({ nombre: p.nombre }).first('id')) continue;
    await knex('pizza_preparaciones').insert({ ...p, orden: orden++ });
  }
}

/**
 * Liga las variantes de los tipos de pizza a su tamaño (por nombre) y les pone nombre, precio y multiplicador del
 * tamaño; crea la variante que falte. No borra nada (las variantes con otro nombre quedan como estaban).
 * La reutiliza la carga inicial (seeds/01_inicial.js).
 * @param {import('knex').Knex} knex
 */
export async function sincronizarPizzas(knex) {
  const tamanos = await knex('pizza_tamanos').where({ activo: true }).orderBy(['orden', 'id']);
  const platos = await knex('platos as p').join('categorias as c', 'c.id', 'p.categoria_id')
    .whereRaw("LOWER(c.nombre) IN ('pizzas', 'pizza')").select('p.id');
  for (const { id: platoId } of platos) {
    const vars = await knex('plato_variantes').where({ plato_id: platoId });
    for (const t of tamanos) {
      const datos = { nombre: t.nombre, precio: t.precio, multiplicador: t.multiplicador, orden: t.orden, pizza_tamano_id: t.id };
      const v = vars.find(x => x.pizza_tamano_id === t.id) || vars.find(x => x.pizza_tamano_id == null && x.nombre === t.nombre);
      if (v) await knex('plato_variantes').where({ id: v.id }).update(datos);
      else await knex('plato_variantes').insert({ plato_id: platoId, ...datos });
    }
  }
}

/** Siembra tamaños, preparaciones y liga las variantes. Idempotente. @param {import('knex').Knex} knex */
export async function sembrarPizzaCatalogo(knex) {
  await sembrarTablas(knex);
  await sincronizarPizzas(knex);
}

/** @param {import('knex').Knex} knex */
export async function up(knex) {
  await knex.schema.createTable('pizza_tamanos', t => {
    t.increments('id');
    t.string('nombre', 60).notNullable().unique();
    t.decimal('precio', 12, 2).notNullable().defaultTo(0);
    t.decimal('multiplicador', 6, 3).notNullable().defaultTo(1); // escala la receta (que se define para la Mediana)
    t.smallint('porciones').unsigned().notNullable().defaultTo(8);
    t.smallint('orden').notNullable().defaultTo(0);
    t.boolean('activo').notNullable().defaultTo(true);
  });
  await knex.schema.createTable('pizza_preparaciones', t => {
    t.increments('id');
    t.string('nombre', 60).notNullable().unique();
    t.tinyint('sabores').unsigned().notNullable().defaultTo(1); // 1..4
    t.smallint('orden').notNullable().defaultTo(0);
    t.boolean('activo').notNullable().defaultTo(true);
  });
  await knex.schema.alterTable('plato_variantes', t => {
    // SET NULL por seguridad: la API borra las variantes de un tamaño explícitamente antes de borrarlo.
    t.integer('pizza_tamano_id').unsigned().nullable().references('pizza_tamanos.id').onDelete('SET NULL');
  });
  await sembrarPizzaCatalogo(knex);
}

/** @param {import('knex').Knex} knex */
export async function down(knex) {
  await knex.schema.alterTable('plato_variantes', t => {
    t.dropForeign(['pizza_tamano_id']);
    t.dropColumn('pizza_tamano_id');
  });
  await knex.schema.dropTableIfExists('pizza_preparaciones');
  await knex.schema.dropTableIfExists('pizza_tamanos');
}
