import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { abrirLocal, agente, db, entrarComo, instantanea, send, testApp } from './helpers.js';

const app = testApp();
let restaurar, admin, ana, menu;
const hamb = () => menu.find(p => p.nombre === 'Hamburguesa');
const otro = () => menu.find(p => p.id !== hamb().id && p.variantes.length && !p.esPizza);
const item = (p = hamb(), o = {}) => ({ platoId: p.id, varianteId: p.variantes[0].id, ...o });
const web = (items, o = {}) => ({ destino: 'Recoger en local', cliente: 'Juan', telefono: '3001234567', metodoPago: 'nq', items, ...o });
const agotar = (id, disponible = false, quien = admin) => send(quien, 'put', `/api/admin/platos/${id}/disponible`, { disponible });
const AGOTADO = () => ({ error: 'Hamburguesa está agotado' });

beforeAll(async () => {
  restaurar = await instantanea();
  await abrirLocal();
  menu = (await request(app).get('/api/menu')).body;
  admin = await entrarComo(app, 'admin');
  ana = await entrarComo(app, 'ana');
});
afterEach(async () => {
  await db('platos').update({ disponible: true });
  await db('combos').del();
});
afterAll(async () => { await restaurar(); await db('platos').update({ disponible: true }); await db('combos').del(); await db.destroy(); });

describe('Disponible / Agotado · columna y respuestas', () => {
  it('la migración agrega platos.disponible en 1 para todos', async () => {
    const filas = await db('platos').select('disponible');
    expect(filas.length).toBeGreaterThan(0);
    expect(filas.every(f => Number(f.disponible) === 1)).toBe(true);
  });

  it('menú público, lista de admin y tipos de pizza traen disponible booleano', async () => {
    const m = (await request(app).get('/api/menu').expect(200)).body;
    expect(m.every(p => p.disponible === true)).toBe(true);
    const a = (await admin.get('/api/admin/platos').expect(200)).body;
    expect(a.every(p => p.disponible === true)).toBe(true);
    const pz = (await request(app).get('/api/public/pizzas').expect(200)).body;
    expect(pz.tipos.every(t => typeof t.disponible === 'boolean')).toBe(true);
  });
});

describe('Disponible / Agotado · PUT /api/admin/platos/:id/disponible', () => {
  it('marca agotado y disponible; devuelve el plato y el menú lo refleja', async () => {
    const r = (await agotar(hamb().id).expect(200)).body;
    expect(r).toMatchObject({ id: hamb().id, nombre: 'Hamburguesa', disponible: false, activo: true });
    expect((await request(app).get('/api/menu')).body.find(p => p.id === hamb().id).disponible).toBe(false);
    expect((await admin.get('/api/admin/platos')).body.find(p => p.id === hamb().id).disponible).toBe(false);
    expect(Number((await db('platos').where({ id: hamb().id }).first()).disponible)).toBe(0);
    expect((await agotar(hamb().id, true).expect(200)).body.disponible).toBe(true);
  });

  it('valida el cuerpo, el plato y el rol', async () => {
    for (const body of [{}, { disponible: 1 }, { disponible: 'no' }, { disponible: null }]) {
      expect((await send(admin, 'put', `/api/admin/platos/${hamb().id}/disponible`, body)).status, JSON.stringify(body)).toBe(400);
    }
    await agotar(999999).expect(404);
    await agotar(hamb().id, false, ana).expect(403);
    await send(await agente(app), 'put', `/api/admin/platos/${hamb().id}/disponible`, { disponible: false }).expect(401);
  });

  it('editar el plato con PUT normal conserva el agotado', async () => {
    await agotar(hamb().id).expect(200);
    const actual = (await admin.get('/api/admin/platos')).body.find(p => p.id === hamb().id);
    const { id, imagenTipo, disponible, ...cuerpo } = actual;
    const ed = (await send(admin, 'put', `/api/admin/platos/${id}`, { ...cuerpo, extras: cuerpo.extras.map(e => e.id), salsas: cuerpo.salsas.map(s => s.insumoId) }).expect(200)).body;
    expect(ed.disponible).toBe(false);
  });
});

describe('Disponible / Agotado · pedidos', () => {
  it('rechaza crear y cotizar con un plato agotado (web, mesera y cotización): 409', async () => {
    await agotar(hamb().id).expect(200);
    await send(await agente(app), 'post', '/api/pedidos', web([item(otro()), item()])).expect(409, AGOTADO());
    await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [item()] }).expect(409, AGOTADO());
    await send(admin, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [item()] }).expect(409, AGOTADO());
    await send(ana, 'post', '/api/pedidos/cotizar', { items: [item()] }).expect(409, AGOTADO());
    await send(await agente(app), 'post', '/api/pedidos/cotizar', { items: [item()] }).expect(409, AGOTADO());
    // lo demás se sigue pidiendo
    await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [item(otro())] }).expect(201);
  });

  it('rechaza un combo que incluye un plato agotado; los componentes traen disponible', async () => {
    const c = (await send(admin, 'post', '/api/combos', {
      nombre: 'Combo Agotable', precio: 20000,
      platos: [{ platoId: hamb().id, varianteId: hamb().variantes[0].id, cantidad: 1 }, { platoId: otro().id, varianteId: otro().variantes[0].id, cantidad: 1 }],
    }).expect(201)).body;
    expect(c.componentes.every(x => x.disponible === true)).toBe(true);
    await agotar(hamb().id).expect(200);
    const visto = (await request(app).get('/api/public/combos').expect(200)).body.find(x => x.id === c.id);
    expect(visto.componentes.find(x => x.platoId === hamb().id).disponible).toBe(false);
    await send(await agente(app), 'post', '/api/pedidos', web([{ comboId: c.id }])).expect(409, AGOTADO());
    await send(ana, 'post', '/api/pedidos/cotizar', { items: [{ comboId: c.id }] }).expect(409, AGOTADO());
  });

  it('al editar: lo que ya estaba no rompe la edición; agregar o aumentar un agotado sí', async () => {
    const p = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 2', items: [item(hamb(), { cantidad: 2 })] }).expect(201)).body.pedido;
    await agotar(hamb().id).expect(200);
    // igual o menos cantidad del agotado, y se agregan otros platos: pasa
    await send(ana, 'put', `/api/pedidos/${p.id}`, { destino: 'Mesa 2', items: [item(hamb(), { cantidad: 2 }), item(otro())] }).expect(200);
    await send(ana, 'put', `/api/pedidos/${p.id}`, { destino: 'Mesa 2', items: [item(hamb()), item(otro())] }).expect(200);
    // aumentar de nuevo por encima de lo que había en el pedido: rechaza
    await send(ana, 'put', `/api/pedidos/${p.id}`, { destino: 'Mesa 2', items: [item(hamb(), { cantidad: 2 })] }).expect(409, AGOTADO());
    // un pedido sin el agotado no puede agregarlo
    const q = (await send(ana, 'post', '/api/pedidos', { destino: 'Mesa 3', items: [item(otro())] }).expect(201)).body.pedido;
    await send(ana, 'put', `/api/pedidos/${q.id}`, { destino: 'Mesa 3', items: [item(otro()), item()] }).expect(409, AGOTADO());
  });

  it('el cliente web que edita su pedido sigue la misma regla', async () => {
    const r = (await send(await agente(app), 'post', '/api/pedidos', web([item()])).expect(201)).body;
    await agotar(hamb().id).expect(200);
    const a = await agente(app);
    await send(a, 'put', `/api/pedidos/${r.pedido.id}/cliente`, { ...web([item(), item(otro())]), token: r.token }).expect(200);
    await send(a, 'put', `/api/pedidos/${r.pedido.id}/cliente`, { ...web([item(hamb(), { cantidad: 3 })]), token: r.token }).expect(409, AGOTADO());
  });
});
