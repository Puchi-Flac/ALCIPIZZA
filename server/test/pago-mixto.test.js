import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { abrirLocal, db, entrarComo, instantanea, send, testApp } from './helpers.js';

const app = testApp();
let restaurar, admin, ana, pizza, coca;

beforeAll(async () => {
  restaurar = await instantanea();
  await abrirLocal();
  admin = await entrarComo(app, 'admin');
  ana = await entrarComo(app, 'ana');
  const menu = (await request(app).get('/api/menu')).body;
  pizza = menu.find(p => p.nombre === 'Hamburguesa'); // 2 × 14.000 = 28.000
  coca = menu.find(p => p.nombre === 'Coca-Cola');
});
afterAll(async () => {
  await restaurar();
  await db.destroy();
});

/** Pedido de mesera con dos hamburguesas (28.000) y una Coca-Cola (2.000) = 30.000. */
const pedido = async () => (await send(ana, 'post', '/api/pedidos', {
  destino: 'Mesa 1', items: [{ platoId: pizza.id, varianteId: pizza.variantes[0].id, cantidad: 2 }, { platoId: coca.id, varianteId: coca.variantes[0].id }],
}).expect(201)).body.pedido;

describe('Pago mixto', () => {
  it('cobra con varios métodos cuya suma iguala el total y los guarda en pedido_pagos', async () => {
    const p = await pedido();
    expect(p.total).toBe(30000);
    const r = (await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { pagos: [{ metodo: 'nq', monto: 12000 }, { metodo: 'ef', monto: 18000 }] }).expect(200)).body;
    expect(r).toMatchObject({ pagoEstado: 'pagado', metodoPago: { codigo: 'nq', nombre: 'Nequi' } }); // el primero, por compatibilidad
    expect(r.pagos).toEqual([
      { metodoPago: { codigo: 'nq', nombre: 'Nequi' }, monto: 12000 },
      { metodoPago: { codigo: 'ef', nombre: 'Efectivo' }, monto: 18000 },
    ]);
    const filas = await db('pedido_pagos').where({ pedido_id: p.id }).orderBy('id');
    expect(filas.map(f => [f.metodo_pago, Number(f.monto)])).toEqual([['nq', 12000], ['ef', 18000]]);
  });

  it('rechaza si la suma no cuadra, con montos, métodos o duplicados inválidos', async () => {
    const p = await pedido();
    const url = `/api/pedidos/${p.id}/pago`;
    const corto = await send(ana, 'post', url, { pagos: [{ metodo: 'nq', monto: 10000 }, { metodo: 'ef', monto: 10000 }] }).expect(400);
    expect(corto.body.error).toMatch(/suma/i);
    await send(ana, 'post', url, { pagos: [{ metodo: 'nq', monto: 20000 }, { metodo: 'ef', monto: 20000 }] }).expect(400);
    await send(ana, 'post', url, { pagos: [] }).expect(400);
    await send(ana, 'post', url, { pagos: [{ metodo: 'nq', monto: 0 }, { metodo: 'ef', monto: 30000 }] }).expect(400);
    await send(ana, 'post', url, { pagos: [{ metodo: 'nq', monto: -5000 }, { metodo: 'ef', monto: 35000 }] }).expect(400);
    await send(ana, 'post', url, { pagos: [{ metodo: 'xx', monto: 30000 }] }).expect(400);
    await send(ana, 'post', url, { pagos: [{ metodo: 'nq', monto: 15000 }, { metodo: 'nq', monto: 15000 }] }).expect(400);
    await send(ana, 'post', url, { pagos: [{ metodo: 'nq' }] }).expect(400);
    await send(ana, 'post', url, { pagos: 'nq' }).expect(400);
    expect((await db('pedidos').where({ id: p.id }).first()).pago_estado).toBe('pendiente');
    expect(await db('pedido_pagos').where({ pedido_id: p.id })).toHaveLength(0);
  });

  it('rechaza un método inactivo', async () => {
    const p = await pedido();
    await db('metodos_pago').where({ codigo: 'nq' }).update({ activo: false });
    await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { pagos: [{ metodo: 'nq', monto: 10000 }, { metodo: 'ef', monto: 20000 }] }).expect(400);
    await db('metodos_pago').where({ codigo: 'nq' }).update({ activo: true });
  });

  it('sigue aceptando un solo método en el formato anterior (queda un pago por el total)', async () => {
    const p = await pedido();
    const r = (await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { metodoPago: 'ef' }).expect(200)).body;
    expect(r.metodoPago.codigo).toBe('ef');
    expect(r.pagos).toEqual([{ metodoPago: { codigo: 'ef', nombre: 'Efectivo' }, monto: 30000 }]);
    await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { metodoPago: 'ef' }).expect(409); // ya pagado
  });

  it('valida la suma contra el total ya con el canje de puntos', async () => {
    const celular = '3001112233';
    await send(admin, 'put', '/api/config', { puntosActivos: true, puntosPorMil: 1, puntosCanje: 100, descuentoCanje: 1000 }).expect(200);
    await db('puntos_clientes').insert({ celular, nombre: 'Prueba', saldo: 500 });
    const p = await pedido();
    // 100 puntos valen 1.000: el total pasa de 30.000 a 29.000 y la suma debe cuadrar con ese
    await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { celular, canjearPuntos: 100, pagos: [{ metodo: 'nq', monto: 15000 }, { metodo: 'ef', monto: 15000 }] }).expect(400);
    expect((await db('puntos_clientes').where({ celular }).first()).saldo).toBe(500); // el 400 no deja el canje a medias
    const ok = (await send(ana, 'post', `/api/pedidos/${p.id}/pago`, { celular, canjearPuntos: 100, pagos: [{ metodo: 'nq', monto: 14000 }, { metodo: 'ef', monto: 15000 }] }).expect(200)).body;
    expect(ok.total).toBe(29000);
    expect(ok.pagos.map(x => x.monto)).toEqual([14000, 15000]);
    await db('puntos_movimientos').where({ celular }).del();
    await db('puntos_clientes').where({ celular }).del();
  });

  it('el reporte de ventas por método de pago suma cada método desde pedido_pagos', async () => {
    await db('pedidos').del();
    const a = await pedido();
    const b = await pedido();
    await send(ana, 'post', `/api/pedidos/${a.id}/pago`, { pagos: [{ metodo: 'nq', monto: 12000 }, { metodo: 'ef', monto: 18000 }] }).expect(200);
    await send(ana, 'post', `/api/pedidos/${b.id}/pago`, { metodoPago: 'ef' }).expect(200);
    await pedido(); // sin cobrar: "Sin método"
    const rep = (await admin.get('/api/reportes/ventas').expect(200)).body;
    expect(rep.porMetodo).toEqual(expect.arrayContaining([
      { metodo: 'Efectivo', total: 48000 }, { metodo: 'Nequi', total: 12000 }, { metodo: 'Sin método', total: 30000 },
    ]));
    expect(rep.porMetodo).toHaveLength(3);
    expect(rep.cobrado).toBe(60000);
  });
});

describe('Migración de pagos', () => {
  it('rellena pedido_pagos desde los pedidos ya cobrados (un pago por el total) sin duplicar', async () => {
    await db('pedidos').del();
    const p = await pedido();
    // simula un pedido cobrado antes de la migración: pagado con metodo_pago y sin filas de pago
    await db('pedidos').where({ id: p.id }).update({ pago_estado: 'pagado', metodo_pago: 'nq', pagado_en: db.fn.now() });
    const { up } = await import('../migrations/20261204020100_pedido_pagos.js');
    await db.schema.dropTable('pedido_pagos');
    await up(db);
    // la migración vieja recrea la tabla con la collation por defecto: se vuelve a unificar (como en un despliegue)
    await (await import('../migrations/20261211010000_unificar_collation.js')).up(db);
    const filas = await db('pedido_pagos').where({ pedido_id: p.id });
    expect(filas.map(f => [f.metodo_pago, Number(f.monto)])).toEqual([['nq', 30000]]);
    // volver a correr el relleno no duplica
    await db.raw(`INSERT INTO pedido_pagos (pedido_id, metodo_pago, monto)
      SELECT p.id, p.metodo_pago, p.total FROM pedidos p WHERE p.pago_estado = 'pagado' AND p.metodo_pago IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM pedido_pagos x WHERE x.pedido_id = p.id)`);
    expect(await db('pedido_pagos').where({ pedido_id: p.id })).toHaveLength(1);
  });
});
