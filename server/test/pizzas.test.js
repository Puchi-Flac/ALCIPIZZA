import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { sembrarPizzas } from '../migrations/20261129060000_pizzas_tipos_tamanos.js';
import { sembrarPizzaCatalogo } from '../migrations/20261204040000_pizza_tamanos_preparaciones.js';
import { sembrarIngredientesPizza } from '../migrations/20261204040100_pizza_ingredientes.js';
import { abrirLocal, agente, db, entrar, entrarComo, instantanea, prepararUsuario, send, testApp } from './helpers.js';

const app = testApp();
let restaurar, admin, ana;
const TIPOS = ['Hawaiana', 'Pollo Champiñones', 'Carnes', 'Mexicana', 'Napolitana', 'Veleña', 'Peperoni'];
const stock = async n => Number((await db('insumos').where({ nombre: n }).first()).stock);
const ponerStock = (n, v) => db('insumos').where({ nombre: n }).update({ stock: v });
const platoAdmin = async nombre => (await admin.get('/api/admin/platos').expect(200)).body.find(x => x.nombre === nombre);
const tamanos = async () => (await admin.get('/api/pizza-tamanos').expect(200)).body;
const prepar = async () => (await admin.get('/api/pizza-preparaciones').expect(200)).body;
const porNombre = (lista, n) => lista.find(x => x.nombre === n);

/** Activa un tipo de pizza (el precio sale del tamaño, no se manda). */
async function activar(nombre) {
  const p = await platoAdmin(nombre);
  await send(admin, 'put', `/api/admin/platos/${p.id}`, {
    nombre: p.nombre, emoji: p.emoji, categoria: 'Pizzas', activo: true, orden: p.orden, variantes: [],
    ingredientes: p.ingredientes.map(i => ({ insumoId: i.insumoId, cantidad: i.cantidad, unidad: i.unidad })),
  }).expect(200);
}
const web = items => ({ destino: 'Recoger en local', cliente: 'Juan', telefono: '3001234567', metodoPago: 'nq', items });

beforeAll(async () => {
  restaurar = await instantanea();
  await abrirLocal();
  admin = await entrarComo(app, 'admin');
  ana = await entrarComo(app, 'ana');
});
afterAll(async () => {
  await restaurar();
  await db.destroy();
});

describe('Siembra', () => {
  it('tamaños y preparaciones de la carta, y las variantes de cada tipo ligadas al tamaño', async () => {
    const t = await tamanos();
    expect(t.map(x => [x.nombre, x.precio, x.multiplicador, x.porciones, x.activo])).toEqual([
      ['Personal', 22000, 0.5, 4, true], ['Mediana', 37000, 1, 8, true], ['Familiar', 47000, 1.5, 8, true]]);
    expect((await prepar()).map(x => [x.nombre, x.sabores])).toEqual([['1 Completa', 1], ['Mitad y mitad', 2]]);
    const todos = (await admin.get('/api/admin/platos').expect(200)).body;
    for (const tipo of TIPOS) {
      const p = todos.find(x => x.nombre === `Pizza ${tipo}`);
      expect(p, tipo).toMatchObject({ categoria: 'Pizzas', activo: false });
      expect(p.variantes.map(v => [v.nombre, v.precio, v.multiplicador, v.pizzaTamanoId])).toEqual(
        t.map(x => [x.nombre, x.precio, x.multiplicador, x.id]));
    }
    // la pizza antigua conserva sus tamaños propios y gana los nuevos
    const vieja = todos.find(x => x.nombre === 'Pizza');
    expect(vieja.variantes.map(v => v.nombre)).toEqual(expect.arrayContaining(['Porción', 'Pequeña', 'Personal', 'Mediana', 'Familiar']));
    expect(vieja.variantes.find(v => v.nombre === 'Porción').pizzaTamanoId).toBeNull();
  });

  it('siembra los ingredientes de la carta (creando los insumos que faltan) y no duplica al repetir', async () => {
    const ing = async tipo => (await platoAdmin(`Pizza ${tipo}`)).ingredientes.map(i => i.nombre).sort();
    expect(await ing('Hawaiana')).toEqual(['Jamón', 'Piña', 'Queso']);
    expect(await ing('Mexicana')).toEqual(['Carne', 'Chorizo', 'Jalapeño', 'Maíz', 'Queso']);
    expect(await ing('Veleña')).toEqual(['Bocadillo Veleño', 'Queso']);
    expect(await ing('Peperoni')).toEqual(['Peperoni', 'Queso', 'Tocineta']);
    expect(await ing('Napolitana')).toEqual(['Albahaca', 'Champiñones', 'Queso', 'Tomate']);
    // el Queso y el Pollo que ya existían se reutilizan (no se crea otro)
    expect(await db('insumos').whereRaw('LOWER(nombre) = ?', ['queso']).count({ n: '*' }).first()).toEqual({ n: 1 });

    const antes = {
      platos: await db('platos').count({ n: '*' }).first(), vars: await db('plato_variantes').count({ n: '*' }).first(),
      ings: await db('plato_ingredientes').count({ n: '*' }).first(), insumos: await db('insumos').count({ n: '*' }).first(),
      tam: await db('pizza_tamanos').count({ n: '*' }).first(), prep: await db('pizza_preparaciones').count({ n: '*' }).first(),
    };
    await sembrarPizzas(db);
    await sembrarPizzaCatalogo(db);
    await sembrarIngredientesPizza(db);
    expect({
      platos: await db('platos').count({ n: '*' }).first(), vars: await db('plato_variantes').count({ n: '*' }).first(),
      ings: await db('plato_ingredientes').count({ n: '*' }).first(), insumos: await db('insumos').count({ n: '*' }).first(),
      tam: await db('pizza_tamanos').count({ n: '*' }).first(), prep: await db('pizza_preparaciones').count({ n: '*' }).first(),
    }).toEqual(antes);
  });

  it('no pisa ingredientes que la cocina ya cargó en un tipo', async () => {
    const p = await db('platos').where({ nombre: 'Pizza Veleña' }).first();
    const masa = await db('insumos').where({ nombre: 'Masa pizza' }).first();
    await db('plato_ingredientes').where({ plato_id: p.id }).del();
    await db('plato_ingredientes').insert({ plato_id: p.id, insumo_id: masa.id, cantidad: 10, unidad: 'g' });
    await sembrarIngredientesPizza(db);
    expect((await platoAdmin('Pizza Veleña')).ingredientes.map(i => i.nombre)).toEqual(['Masa pizza']);
  });
});

describe('CRUD de tamaños (B5/B12)', () => {
  it('exige cocina y valida', async () => {
    await send(ana, 'post', '/api/pizza-tamanos', { nombre: 'X', precio: 1, multiplicador: 1, porciones: 2 }).expect(403);
    await request(app).get('/api/pizza-tamanos').expect(401);
    await send(admin, 'post', '/api/pizza-tamanos', { nombre: '', precio: 1000, multiplicador: 1, porciones: 2 }).expect(400);
    await send(admin, 'post', '/api/pizza-tamanos', { nombre: 'Xl', precio: -5, multiplicador: 1, porciones: 2 }).expect(400);
    await send(admin, 'post', '/api/pizza-tamanos', { nombre: 'Xl', precio: 1000, multiplicador: 0, porciones: 2 }).expect(400);
    await send(admin, 'post', '/api/pizza-tamanos', { nombre: 'Xl', precio: 1000, multiplicador: 1, porciones: 0 }).expect(400);
    await send(admin, 'post', '/api/pizza-tamanos', { nombre: 'mediana', precio: 1000, multiplicador: 1, porciones: 2 }).expect(409);
  });

  it('crear un tamaño crea su variante en cada tipo; editarlo actualiza nombre, precio y consumo; borrarlo las quita', async () => {
    const g = (await send(admin, 'post', '/api/pizza-tamanos', { nombre: 'Gigante', precio: 60000, multiplicador: 2, porciones: 12 }).expect(201)).body;
    expect(g).toMatchObject({ nombre: 'Gigante', precio: 60000, multiplicador: 2, porciones: 12, activo: true });
    expect(g.platos).toBeGreaterThanOrEqual(8); // los 7 tipos y la pizza antigua
    const p = await platoAdmin('Pizza Carnes');
    expect(p.variantes.find(v => v.nombre === 'Gigante')).toMatchObject({ precio: 60000, multiplicador: 2, pizzaTamanoId: g.id });

    const e = (await send(admin, 'put', `/api/pizza-tamanos/${g.id}`, { nombre: 'Enorme', precio: 65000, multiplicador: 2.5 }).expect(200)).body;
    expect(e).toMatchObject({ nombre: 'Enorme', precio: 65000, multiplicador: 2.5, porciones: 12 });
    const p2 = await platoAdmin('Pizza Carnes');
    expect(p2.variantes.find(v => v.pizzaTamanoId === g.id)).toMatchObject({ nombre: 'Enorme', precio: 65000, multiplicador: 2.5 });

    await send(admin, 'delete', `/api/pizza-tamanos/${g.id}`).expect(200);
    expect((await platoAdmin('Pizza Carnes')).variantes.map(v => v.nombre)).not.toContain('Enorme');
    expect(await db('pizza_tamanos').where({ id: g.id }).first()).toBeUndefined();
    await send(admin, 'delete', `/api/pizza-tamanos/${g.id}`).expect(404);
  });

  it('el precio de un tipo de pizza no se edita por plato: se ignora y los tamaños los fija el tamaño', async () => {
    const p = await platoAdmin('Pizza Hawaiana');
    const r = await send(admin, 'put', `/api/admin/platos/${p.id}`, {
      nombre: p.nombre, emoji: p.emoji, categoria: 'Pizzas', activo: false, orden: p.orden,
      variantes: [{ nombre: 'Mediana', precio: 1, multiplicador: 9 }, { nombre: 'Rara', precio: 5 }],
      ingredientes: p.ingredientes.map(i => ({ insumoId: i.insumoId, cantidad: i.cantidad, unidad: i.unidad })), salsas: [],
    }).expect(200);
    expect(r.body.variantes.map(v => [v.nombre, v.precio, v.multiplicador])).toEqual([['Personal', 22000, 0.5], ['Mediana', 37000, 1], ['Familiar', 47000, 1.5]]);
  });

  it('un tipo de pizza nuevo nace con las variantes de los tamaños activos', async () => {
    const r = await send(admin, 'post', '/api/admin/platos', { nombre: 'Pizza Prueba', categoria: 'Pizzas', activo: true, variantes: [], ingredientes: [] }).expect(201);
    expect(r.body.variantes.map(v => [v.nombre, v.precio])).toEqual([['Personal', 22000], ['Mediana', 37000], ['Familiar', 47000]]);
  });

  it('desactivar o borrar un tamaño se rechaza (409) si una pizza activa solo tiene ese tamaño', async () => {
    const t = await tamanos();
    const personal = porNombre(t, 'Personal'), mediana = porNombre(t, 'Mediana'), familiar = porNombre(t, 'Familiar');
    await send(admin, 'put', `/api/pizza-tamanos/${personal.id}`, { activo: false }).expect(200);
    await send(admin, 'put', `/api/pizza-tamanos/${familiar.id}`, { activo: false }).expect(200);
    expect((await platoAdmin('Pizza Prueba')).variantes.map(v => v.nombre)).toEqual(['Mediana']);
    const r = await send(admin, 'delete', `/api/pizza-tamanos/${mediana.id}`).expect(409);
    expect(r.body.error).toMatch(/Pizza Prueba/);
    await send(admin, 'put', `/api/pizza-tamanos/${mediana.id}`, { activo: false }).expect(409);
    expect(await db('pizza_tamanos').where({ id: mediana.id }).first()).toBeTruthy();
    // reactivar vuelve a crear las variantes
    await send(admin, 'put', `/api/pizza-tamanos/${personal.id}`, { activo: true }).expect(200);
    await send(admin, 'put', `/api/pizza-tamanos/${familiar.id}`, { activo: true }).expect(200);
    expect((await platoAdmin('Pizza Prueba')).variantes.map(v => [v.nombre, v.precio])).toEqual([['Personal', 22000], ['Mediana', 37000], ['Familiar', 47000]]);
    // la pizza de prueba se va con el borrado real
    const p = await platoAdmin('Pizza Prueba');
    await send(admin, 'delete', `/api/admin/platos/${p.id}`).expect(200);
  });
});

describe('CRUD de preparaciones (B12)', () => {
  it('crea, edita, valida y borra', async () => {
    await send(ana, 'post', '/api/pizza-preparaciones', { nombre: 'Tres', sabores: 3 }).expect(403);
    await send(admin, 'post', '/api/pizza-preparaciones', { nombre: 'Cinco', sabores: 5 }).expect(400);
    await send(admin, 'post', '/api/pizza-preparaciones', { nombre: 'Mitad y mitad', sabores: 2 }).expect(409);
    const c = (await send(admin, 'post', '/api/pizza-preparaciones', { nombre: 'Tres sabores', sabores: 3 }).expect(201)).body;
    expect(c).toMatchObject({ nombre: 'Tres sabores', sabores: 3, activo: true });
    const e = (await send(admin, 'put', `/api/pizza-preparaciones/${c.id}`, { nombre: 'Tercios', activo: false }).expect(200)).body;
    expect(e).toMatchObject({ nombre: 'Tercios', sabores: 3, activo: false });
    const pub = (await request(app).get('/api/public/pizzas').expect(200)).body;
    expect(pub.preparaciones.map(x => x.nombre)).toEqual(['1 Completa', 'Mitad y mitad']); // solo activas
    await send(admin, 'delete', `/api/pizza-preparaciones/${c.id}`).expect(200);
    await send(admin, 'delete', `/api/pizza-preparaciones/${c.id}`).expect(404);
  });

  it('GET público: tamaños activos, preparaciones activas e ingredientes por tipo activo', async () => {
    await activar('Pizza Hawaiana');
    const pub = (await request(app).get('/api/public/pizzas').expect(200)).body;
    expect(pub.tamanos.map(t => t.nombre)).toEqual(['Personal', 'Mediana', 'Familiar']);
    expect(pub.tamanos[1]).toMatchObject({ precio: 37000, multiplicador: 1, porciones: 8 });
    const h = pub.tipos.find(t => t.nombre === 'Pizza Hawaiana');
    expect(h.ingredientes.sort()).toEqual(['Jamón', 'Piña', 'Queso']);
    expect(pub.tipos.some(t => t.nombre === 'Pizza Carnes')).toBe(false); // inactiva
    const menu = (await request(app).get('/api/menu')).body.find(x => x.nombre === 'Pizza Hawaiana');
    expect(menu).toMatchObject({ esPizza: true, salsas: [] });
    expect(menu.variantes.map(v => [v.nombre, v.precio])).toEqual([['Personal', 22000], ['Mediana', 37000], ['Familiar', 47000]]);
  });
});

describe('Pedidos de pizza: preparación y sabores', () => {
  let hawa, pepe, carnes, med, fam;
  const itemPizza = (plato, tamano, extra = {}) => ({ platoId: plato.id, varianteId: plato.variantes.find(v => v.nombre === tamano).id, ...extra });
  const mitad = () => porNombre(prepsCache, 'Mitad y mitad').id;
  let prepsCache;
  beforeAll(async () => {
    await activar('Pizza Peperoni');
    await activar('Pizza Carnes');
    const menu = (await request(app).get('/api/menu')).body;
    hawa = menu.find(x => x.nombre === 'Pizza Hawaiana');
    pepe = menu.find(x => x.nombre === 'Pizza Peperoni');
    carnes = menu.find(x => x.nombre === 'Pizza Carnes');
    prepsCache = await prepar();
    for (const n of ['Queso', 'Piña', 'Jamón', 'Peperoni', 'Tocineta', 'Pollo', 'Carne']) await ponerStock(n, 1000);
    med = 'Mediana';
    fam = 'Familiar';
  });

  it('una pizza completa cobra el precio del tamaño y descuenta la receta × tamaño', async () => {
    const c = await agente(app);
    const ped = (await send(c, 'post', '/api/pedidos', web([itemPizza(hawa, fam)])).expect(201)).body.pedido;
    expect(ped.items[0]).toMatchObject({ nombre: 'Pizza Hawaiana', variante: 'Familiar', precioUnitario: 47000, preparacion: null });
    expect(ped.items[0].sabores).toEqual([{ platoId: hawa.id, nombre: 'Pizza Hawaiana', fraccion: 1 }]);
    expect(ped.total).toBe(47000);
    await send(admin, 'patch', `/api/pedidos/${ped.id}/estado`, { estado: 'preparando' }).expect(200);
    expect(await stock('Queso')).toBe(850); // 100 g × 1.5
    expect(await stock('Piña')).toBe(910); // 60 g × 1.5
  });

  it('mitad y mitad: un tamaño, precio del tamaño, 1/2 de cada receta, lo quitado aplica a la unión y cantidad multiplica', async () => {
    await ponerStock('Queso', 1000); await ponerStock('Piña', 1000); await ponerStock('Peperoni', 1000); await ponerStock('Jamón', 1000);
    const cuerpo = web([itemPizza(hawa, med, { preparacionId: mitad(), sabores: [hawa.id, pepe.id], sin: ['Jamón'], cantidad: 2 })]);
    const cot = (await send(await agente(app), 'post', '/api/pedidos/cotizar', cuerpo).expect(200)).body;
    expect(cot.subtotal).toBe(74000);
    const ped = (await send(await agente(app), 'post', '/api/pedidos', cuerpo).expect(201)).body.pedido;
    const it = ped.items[0];
    expect(it).toMatchObject({ nombre: 'Pizza Hawaiana / Pizza Peperoni', variante: 'Mediana', precioUnitario: 37000, cantidad: 2, preparacion: 'Mitad y mitad', sin: ['Jamón'] });
    expect(it.sabores).toEqual([{ platoId: hawa.id, nombre: 'Pizza Hawaiana', fraccion: 0.5 }, { platoId: pepe.id, nombre: 'Pizza Peperoni', fraccion: 0.5 }]);
    expect(ped.total).toBe(74000);
    await send(admin, 'patch', `/api/pedidos/${ped.id}/estado`, { estado: 'preparando' }).expect(200);
    expect(await stock('Queso')).toBe(800); // (100 × .5 + 100 × .5) × 2
    expect(await stock('Piña')).toBe(940); // 60 × .5 × 2
    expect(await stock('Peperoni')).toBe(950); // 50 × .5 × 2
    expect(await stock('Jamón')).toBe(1000); // quitado
    // al leerlo por la lista del personal también trae preparación y sabores
    const lista = (await admin.get('/api/pedidos').expect(200)).body.find(p => p.id === ped.id);
    expect(lista.items[0].sabores).toHaveLength(2);
  });

  it('4 sabores y se edita por PUT; el cliente puede editar con su token', async () => {
    const cuatro = (await send(admin, 'post', '/api/pizza-preparaciones', { nombre: '4 sabores', sabores: 4 }).expect(201)).body.id;
    const mex = (await request(app).get('/api/menu')).body.find(x => x.nombre === 'Pizza Hawaiana');
    const it = itemPizza(hawa, med, { preparacionId: cuatro, sabores: [hawa.id, pepe.id, carnes.id] });
    const r = await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [it] }).expect(400);
    expect(r.body.error).toMatch(/4 sabores/);
    // con un cuarto tipo activo
    await activar('Pizza Mexicana');
    const menu = (await request(app).get('/api/menu')).body;
    const mx = menu.find(x => x.nombre === 'Pizza Mexicana');
    const ok = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [itemPizza(hawa, med, { preparacionId: cuatro, sabores: [hawa.id, pepe.id, carnes.id, mx.id] })] }).expect(201)).body.pedido;
    expect(ok.items[0].sabores.map(s => s.fraccion)).toEqual([0.25, 0.25, 0.25, 0.25]);
    const edit = (await send(ana, 'put', `/api/pedidos/${ok.id}`, { destino: 'Mesa 2', items: [itemPizza(hawa, fam, { preparacionId: mitad(), sabores: [pepe.id, hawa.id] })] }).expect(200)).body;
    expect(edit.items[0]).toMatchObject({ variante: 'Familiar', precioUnitario: 47000, preparacion: 'Mitad y mitad' });
    expect(edit.items[0].sabores).toHaveLength(2);
    expect(mex).toBeTruthy();
    await send(admin, 'delete', `/api/pizza-preparaciones/${cuatro}`).expect(200);

    const c = await agente(app);
    const { pedido, token } = (await send(c, 'post', '/api/pedidos', web([itemPizza(hawa, med)])).expect(201)).body;
    const e2 = (await send(c, 'put', `/api/pedidos/${pedido.id}/cliente`, { ...web([itemPizza(pepe, med, { preparacionId: mitad(), sabores: [pepe.id, carnes.id] })]), token }).expect(200)).body;
    expect(e2.items[0]).toMatchObject({ preparacion: 'Mitad y mitad', precioUnitario: 37000 });
  });

  it('rechaza sabores mal armados, salsas en pizzas y preparación en platos que no son pizza', async () => {
    const c = await agente(app);
    const post = it => send(c, 'post', '/api/pedidos', web([it]));
    const base = itemPizza(hawa, med);
    expect((await post({ ...base, preparacionId: mitad(), sabores: [hawa.id] }).expect(400)).body.error).toMatch(/2 sabores/);
    expect((await post({ ...base, preparacionId: mitad(), sabores: [hawa.id, hawa.id] }).expect(400)).body.error).toMatch(/distintos/);
    expect((await post({ ...base, preparacionId: mitad(), sabores: [pepe.id, carnes.id] }).expect(400)).body.error).toMatch(/principal/);
    expect((await post({ ...base, sabores: [hawa.id, pepe.id] }).expect(400)).body.error).toMatch(/preparación/);
    expect((await post({ ...base, preparacionId: 99999 }).expect(400)).body.error).toMatch(/preparación/);
    expect((await post({ ...base, salsas: ['Ketchup'] }).expect(400)).body.error).toMatch(/no llevan salsas/);
    expect((await post({ ...base, sin: ['Cebolla'] }).expect(400)).body.error).toMatch(/ingrediente/);
    // lo quitado puede ser de cualquiera de los sabores
    await post({ ...base, preparacionId: mitad(), sabores: [hawa.id, pepe.id], sin: ['Tocineta'] }).expect(201);
    // sabor que no es pizza
    const hamb = (await request(app).get('/api/menu')).body.find(x => x.nombre === 'Hamburguesa');
    expect((await post({ ...base, preparacionId: mitad(), sabores: [hawa.id, hamb.id] }).expect(400)).body.error).toMatch(/tipo de pizza/);
    expect((await post({ platoId: hamb.id, varianteId: hamb.variantes[0].id, preparacionId: mitad() }).expect(400)).body.error).toMatch(/no es una pizza/);
    // tipo inactivo
    const inactiva = await platoAdmin('Pizza Napolitana');
    expect((await post({ ...base, preparacionId: mitad(), sabores: [hawa.id, inactiva.id] }).expect(400)).body.error).toMatch(/ya no está disponible/);
  });

  it('la vista del ayudante trae preparación y sabores, sin dinero', async () => {
    await send(admin, 'post', '/api/usuarios', { usuario: 'ayu', nombre: 'Ayu', clave: 'Secreta-123', rol: 'ayudante' }).expect(201);
    await prepararUsuario('ayu', 'Secreta-123');
    const ayu = await entrar(app, 'ayu', 'Secreta-123');
    const ped = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 3', items: [itemPizza(hawa, med, { preparacionId: mitad(), sabores: [hawa.id, pepe.id] })] }).expect(201)).body.pedido;
    const v = (await ayu.get('/api/pedidos').expect(200)).body.find(p => p.id === ped.id);
    expect(v.items[0]).toMatchObject({ preparacion: 'Mitad y mitad' });
    expect(v.items[0].sabores.map(s => s.nombre)).toEqual(['Pizza Hawaiana', 'Pizza Peperoni']);
    expect(JSON.stringify(v)).not.toMatch(/precio|total/i);
    const u = await db('usuarios').where({ usuario: 'ayu' }).first();
    await send(admin, 'delete', `/api/usuarios/${u.id}`).expect(200);
  });

  it('el reinicio de reportes borra pedidos con sabores sin dejar filas huérfanas', async () => {
    for (const p of await db('pedidos').select('id')) {
      await send(admin, 'patch', `/api/pedidos/${p.id}/estado`, { estado: 'cancelado' }).expect(200);
    }
    expect((await db('pedido_item_sabores').count({ n: '*' }).first()).n).toBeGreaterThan(0);
    await send(admin, 'post', '/api/admin/reiniciar-reportes', { confirmar: 'BORRAR' }).expect(200);
    expect((await db('pedido_item_sabores').count({ n: '*' }).first()).n).toBe(0);
    expect((await db('pedido_items').count({ n: '*' }).first()).n).toBe(0);
  });
});

describe('Combos personalizables (B8)', () => {
  let combo, hamb;
  beforeAll(async () => {
    hamb = (await request(app).get('/api/menu')).body.find(x => x.nombre === 'Hamburguesa');
    combo = (await send(admin, 'post', '/api/combos', { nombre: 'Combo Burger', precio: 25000, platos: [{ platoId: hamb.id, varianteId: hamb.variantes[0].id, cantidad: 2 }] }).expect(201)).body;
  });
  const comp = extra => ({ platoId: hamb.id, varianteId: hamb.variantes[0].id, ...extra });

  it('el combo expone los ingredientes y salsas de cada plato para personalizar', async () => {
    const c = (await request(app).get('/api/public/combos').expect(200)).body.find(x => x.id === combo.id);
    expect(c.componentes[0].ingredientes).toEqual(expect.arrayContaining(['Queso', 'Tomate']));
    expect(c.componentes[0].salsas).toEqual(expect.arrayContaining(['Ketchup']));
  });

  it('guarda sin, salsas y nota por componente y el inventario respeta lo quitado', async () => {
    await ponerStock('Queso', 1000); await ponerStock('Carne', 1000); await ponerStock('Ketchup', 1000);
    const ped = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 1', items: [{ comboId: combo.id, cantidad: 2, nota: 'para llevar', componentes: [comp({ sin: ['Queso'], salsas: ['Ketchup'], nota: 'bien asada' })] }] }).expect(201)).body.pedido;
    expect(ped.total).toBe(50000);
    expect(ped.items[0].componentes[0]).toMatchObject({ nombre: 'Hamburguesa', cantidad: 2, sin: ['Queso'], salsas: ['Ketchup'], nota: 'bien asada' });
    // salsasQuitadas: las que ofrece el plato menos las elegidas (para "Sin Salsa BBQ." bajo cada plato del combo)
    const ofrecidas = (await request(app).get('/api/public/combos').expect(200)).body.find(x => x.id === combo.id).componentes[0].salsas;
    expect(ofrecidas.length).toBeGreaterThan(1);
    expect(ped.items[0].componentes[0].salsasQuitadas).toEqual(ofrecidas.filter(s => s !== 'Ketchup').sort());
    const leido = (await send(ana, 'get', `/api/pedidos?desde=2000-01-01T00:00:00Z`).expect(200)).body.find(x => x.id === ped.id);
    expect(leido.items[0].componentes[0].salsasQuitadas).toEqual(ped.items[0].componentes[0].salsasQuitadas);
    await send(admin, 'patch', `/api/pedidos/${ped.id}/estado`, { estado: 'preparando' }).expect(200);
    expect(await stock('Queso')).toBe(1000); // quitado
    expect(await stock('Carne')).toBeCloseTo(1000 - 480 / 453.592, 2); // 120 g × 2 componentes × 2 combos (el insumo está en lb)
    expect(await stock('Ketchup')).toBe(940); // 15 g × 2 × 2
    // sin personalizar: el componente sale con listas vacías
    const otro = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 1', items: [{ comboId: combo.id }] }).expect(201)).body.pedido;
    expect(otro.items[0].componentes[0]).toMatchObject({ sin: [], salsas: [], nota: '' });
  });

  it('rechaza ingredientes, salsas o platos que no son del combo', async () => {
    const post = componentes => send(ana, 'post', '/api/pedidos', { destino: 'Mesa 1', items: [{ comboId: combo.id, componentes }] });
    expect((await post([comp({ sin: ['Piña'] })]).expect(400)).body.error).toMatch(/ingrediente/);
    expect((await post([comp({ salsas: ['Mostaza de la luna'] })]).expect(400)).body.error).toMatch(/salsa/);
    expect((await post([{ platoId: hamb.id, varianteId: 999999 }]).expect(400)).body.error).toMatch(/no está en el combo/);
    expect((await post([comp({}), comp({})]).expect(400)).body.error).toMatch(/repetido/);
  });

  it('el reinicio de reportes borra la personalización con el pedido', async () => {
    for (const p of await db('pedidos').select('id')) await send(admin, 'patch', `/api/pedidos/${p.id}/estado`, { estado: 'cancelado' }).expect(200);
    await send(admin, 'post', '/api/admin/reiniciar-reportes', { confirmar: 'BORRAR' }).expect(200);
    for (const t of ['pedido_item_combo', 'pedido_item_combo_sin', 'pedido_item_combo_salsas']) {
      expect((await db(t).count({ n: '*' }).first()).n, t).toBe(0);
    }
  });
});
