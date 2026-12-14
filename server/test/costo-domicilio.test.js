import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { abrirLocal, agente, db, entrarComo, instantanea, send, testApp } from './helpers.js';

const app = testApp();
let restaurar, admin, ana, menu;
const hamb = () => menu.find(p => p.nombre === 'Hamburguesa');
const precio = () => hamb().variantes[0].precio;
const item = (cantidad = 1) => ({ platoId: hamb().id, varianteId: hamb().variantes[0].id, cantidad });
const CEL = '3001234567';
const cotizar = async b => (await send(await agente(app), 'post', '/api/pedidos/cotizar', b).expect(200)).body;
const web = (o = {}) => ({ destino: 'Domicilio', cliente: 'Juan', direccion: 'Cra 1', telefono: CEL, metodoPago: 'nq', items: [item()], ...o });
const pedirWeb = async (o, esperado = 201) => (await send(await agente(app), 'post', '/api/pedidos', web(o)).expect(esperado)).body;
const pedirMesera = async (o, esperado = 201) => (await send(ana, 'post', '/api/pedidos', { destino: 'Domicilio', cliente: 'Luz', direccion: 'Cll 2', items: [item()], ...o }).expect(esperado)).body.pedido;
const config = o => send(admin, 'put', '/api/config', o);
const modo = (m, costo = 3000, extra = {}) => config({ domicilioCostoModo: m, domicilioCosto: costo, ...extra }).expect(200);
const fila = id => db('pedidos').where({ id }).first();

beforeAll(async () => {
  restaurar = await instantanea();
  await abrirLocal();
  menu = (await request(app).get('/api/menu')).body;
  admin = await entrarComo(app, 'admin');
  ana = await entrarComo(app, 'ana');
});
beforeEach(async () => {
  await db('promociones').del();
  await db('puntos_movimientos').del();
  await db('puntos_clientes').del();
  await modo('informativo', 3000, { domicilioMinimo: 0, puntosActivos: false, domicilioCostoTickets: { preticket: true, mesera: true, tirilla: true } });
});
afterAll(async () => {
  await db('puntos_movimientos').del();
  await db('puntos_clientes').del();
  await restaurar();
  await db.destroy();
});

describe('Costo de domicilio · migración y ajustes', () => {
  it('la columna pedidos.costo_domicilio existe y vale 0 por defecto', async () => {
    expect(await db.schema.hasColumn('pedidos', 'costo_domicilio')).toBe(true);
    const p = await pedirWeb({ destino: 'Recoger en local' });
    expect((await fila(p.pedido.id)).costo_domicilio).toBe(0);
  });

  it('guarda costo, modo y tiques, y los expone en la config pública', async () => {
    const r = await config({ domicilioCosto: 4500, domicilioCostoModo: 'sumar', domicilioCostoTickets: { mesera: false } }).expect(200);
    expect(r.body).toMatchObject({ domicilioCosto: 4500, domicilioCostoModo: 'sumar' });
    const c = (await request(app).get('/api/public/config')).body.config;
    expect(c).toMatchObject({ domicilioCosto: 4500, domicilioCostoModo: 'sumar' });
    expect(c.domicilioCostoTickets.mesera).toBe(false);
  });

  it('los tiques se combinan con lo guardado (cambiar uno no borra los demás)', async () => {
    await config({ domicilioCostoTickets: { preticket: false } }).expect(200);
    const c = (await request(app).get('/api/public/config')).body.config;
    expect(c.domicilioCostoTickets).toEqual({ preticket: false, mesera: true, tirilla: true });
  });

  it('valida costo, modo y tiques', async () => {
    await config({ domicilioCosto: -1 }).expect(400);
    await config({ domicilioCosto: 1.5 }).expect(400);
    await config({ domicilioCosto: 'mucho' }).expect(400);
    await config({ domicilioCosto: 200_000_000 }).expect(400);
    await config({ domicilioCostoModo: 'cobrar' }).expect(400);
    await config({ domicilioCostoTickets: { otro: true } }).expect(400);
    await config({ domicilioCostoTickets: { tirilla: 'si' } }).expect(400);
    await config({ domicilioCosto: 0 }).expect(200);
  });

  it('la mesera no puede cambiarlos', async () => {
    await send(ana, 'put', '/api/config', { domicilioCosto: 1000 }).expect(403);
  });
});

describe('Costo de domicilio · modo informativo', () => {
  it('no cambia el total ni guarda costo, en web ni con la mesera', async () => {
    const w = (await pedirWeb()).pedido;
    expect(w).toMatchObject({ costoDomicilio: 0, total: precio(), subtotal: precio() });
    const m = await pedirMesera();
    expect(m).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('con config sin las claves nuevas también es informativo', async () => {
    const fc = await db('config').where({ clave: 'general' }).first();
    const cfg = typeof fc.valor === 'string' ? JSON.parse(fc.valor) : fc.valor;
    for (const k of ['domicilioCosto', 'domicilioCostoModo', 'domicilioCostoTickets']) delete cfg[k];
    await db('config').where({ clave: 'general' }).update({ valor: JSON.stringify(cfg) });
    expect((await pedirWeb()).pedido).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('la cotización de un domicilio no suma nada', async () => {
    const q = await cotizar({ destino: 'Domicilio', items: [item()] });
    expect(q).toMatchObject({ costoDomicilio: 0, total: precio() });
  });
});

describe('Costo de domicilio · modo sumar', () => {
  it('el servidor suma el costo al total de un domicilio web y lo guarda en el pedido', async () => {
    await modo('sumar');
    const p = (await pedirWeb()).pedido;
    expect(p).toMatchObject({ subtotal: precio(), costoDomicilio: 3000, total: precio() + 3000 });
    expect((await fila(p.id)).costo_domicilio).toBe(3000);
  });

  it('también en los domicilios de la mesera (destino libre, sin importar mayúsculas)', async () => {
    await modo('sumar', 2500);
    expect(await pedirMesera()).toMatchObject({ costoDomicilio: 2500, total: precio() + 2500 });
    expect(await pedirMesera({ destino: 'domicilio' })).toMatchObject({ costoDomicilio: 2500 });
  });

  it('el cliente no puede mandar su propio costo', async () => {
    await modo('sumar');
    const p = (await pedirWeb({ costoDomicilio: 0, total: 1 })).pedido;
    expect(p.costoDomicilio).toBe(3000);
  });

  it('pedidos de mesa y para recoger no llevan costo', async () => {
    await modo('sumar');
    expect((await pedirWeb({ destino: 'Recoger en local' })).pedido).toMatchObject({ costoDomicilio: 0, total: precio() });
    expect((await pedirWeb({ destino: 'En el local', mesa: 1 })).pedido).toMatchObject({ costoDomicilio: 0, total: precio() });
    expect(await pedirMesera({ destino: 'Mesa 2' })).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('costo 0 con "sumar" no cobra nada', async () => {
    await modo('sumar', 0);
    expect((await pedirWeb()).pedido).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('la cotización de un domicilio incluye el costo; sin destino domicilio, no', async () => {
    await modo('sumar');
    const q = await cotizar({ destino: 'Domicilio', items: [item()] });
    expect(q).toMatchObject({ subtotal: precio(), costoDomicilio: 3000, total: precio() + 3000 });
    const s = await cotizar({ items: [item()] });
    expect(s).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('el mínimo de domicilio se compara con el subtotal de los platos, sin el costo', async () => {
    await modo('sumar', 3000, { domicilioMinimo: precio() + 1 });
    const e = await pedirWeb({}, 409);
    expect(e.code).toBe('DOMICILIO_MINIMO');
    await config({ domicilioMinimo: precio() }).expect(200);
    expect((await pedirWeb()).pedido.total).toBe(precio() + 3000);
  });

  it('la promoción descuenta solo de los platos: el domicilio se suma después', async () => {
    await modo('sumar');
    await config({ promocionesActivas: true }).expect(200);
    const dia = d => new Date(Date.now() - 5 * 3600e3 + d * 86400e3).toISOString().slice(0, 10);
    await send(admin, 'post', '/api/promociones', { nombre: 'Mitad', tipo: 'porcentaje', alcance: 'total', valor: 50, inicio: dia(-1), fin: dia(1) }).expect(201);
    const p = (await pedirWeb()).pedido;
    expect(p.descuentoPromo).toBeGreaterThan(0);
    expect(p.total).toBe(precio() - p.descuentoPromo + 3000);
    await db('promociones').del();
  });
});

describe('Costo de domicilio · pedidos viejos y cambios de configuración', () => {
  it('cambiar la configuración después no altera pedidos ya creados', async () => {
    await modo('sumar', 3000);
    const a = (await pedirWeb()).pedido;
    await modo('sumar', 5000);
    expect((await send(admin, 'get', `/api/pedidos/${a.id}`).expect(200)).body).toMatchObject({ costoDomicilio: 3000, total: precio() + 3000 });
    await modo('informativo', 3000);
    expect((await send(admin, 'get', `/api/pedidos/${a.id}`).expect(200)).body).toMatchObject({ costoDomicilio: 3000, total: precio() + 3000 });
    const b = (await pedirWeb()).pedido; // el nuevo ya es informativo
    await modo('sumar', 5000);
    expect((await send(admin, 'get', `/api/pedidos/${b.id}`).expect(200)).body).toMatchObject({ costoDomicilio: 0, total: precio() });
  });

  it('un pedido anterior a la columna (costo 0) se lee sin costo', async () => {
    const p = await pedirMesera({ destino: 'Mesa 1' });
    await db('pedidos').where({ id: p.id }).update({ costo_domicilio: 0 });
    expect((await send(admin, 'get', `/api/pedidos/${p.id}`).expect(200)).body.costoDomicilio).toBe(0);
  });
});

describe('Costo de domicilio · editar pedido', () => {
  const editar = (id, o) => send(ana, 'put', `/api/pedidos/${id}`, { destino: 'Domicilio', cliente: 'Luz', direccion: 'Cll 2', items: [item()], ...o });

  it('pasar de domicilio a mesa quita el costo y de mesa a domicilio lo pone', async () => {
    await modo('sumar');
    const p = await pedirMesera();
    expect(p.costoDomicilio).toBe(3000);
    const aMesa = (await editar(p.id, { destino: 'Mesa 3', direccion: undefined, cliente: undefined }).expect(200)).body;
    expect(aMesa).toMatchObject({ costoDomicilio: 0, total: precio() });
    const aDom = (await editar(p.id, {}).expect(200)).body;
    expect(aDom).toMatchObject({ costoDomicilio: 3000, total: precio() + 3000 });
    expect((await editar(p.id, { items: [item(2)] }).expect(200)).body).toMatchObject({ subtotal: precio() * 2, total: precio() * 2 + 3000 });
  });

  it('el cliente que edita su pedido web recibe el costo vigente', async () => {
    await modo('sumar');
    const ag = await agente(app);
    const { pedido, token } = (await send(ag, 'post', '/api/pedidos', web()).expect(201)).body;
    const r = (await send(ag, 'put', `/api/pedidos/${pedido.id}/cliente`, { token, ...web({ items: [item(2)] }) }).expect(200)).body;
    expect(r).toMatchObject({ costoDomicilio: 3000, total: precio() * 2 + 3000 });
    const aLocal = (await send(ag, 'put', `/api/pedidos/${pedido.id}/cliente`, { token, ...web({ destino: 'Recoger en local' }) }).expect(200)).body;
    expect(aLocal).toMatchObject({ costoDomicilio: 0, total: precio() });
  });
});

describe('Costo de domicilio · cobro, puntos y reportes', () => {
  it('el cobro exige el total con el domicilio (también en pago mixto)', async () => {
    await modo('sumar');
    const a = (await pedirWeb()).pedido;
    const mal = await send(admin, 'post', `/api/pedidos/${a.id}/pago`, { pagos: [{ metodo: 'nq', monto: precio() }] }).expect(400);
    expect(mal.body.code).toBe('PAGOS_NO_CUADRAN');
    const ok = (await send(admin, 'post', `/api/pedidos/${a.id}/pago`, { metodoPago: 'nq' }).expect(200)).body;
    expect(ok).toMatchObject({ pagoEstado: 'pagado', total: precio() + 3000 });
    const b = (await pedirWeb()).pedido;
    const mixto = (await send(admin, 'post', `/api/pedidos/${b.id}/pago`, { pagos: [{ metodo: 'nq', monto: 3000 }, { metodo: 'ef', monto: precio() }] }).expect(200)).body;
    expect(mixto.pagos).toHaveLength(2);
  });

  it('los puntos se ganan solo por los platos, no por el domicilio', async () => {
    await modo('sumar', 5000, { puntosActivos: true, puntosPorMil: 1, puntosCanje: 100, descuentoCanje: 1000 });
    const n = 3;
    const a = (await pedirWeb({ items: [item(n)], celular: CEL })).pedido;
    expect(a.total).toBe(precio() * n + 5000);
    const pagado = (await send(admin, 'post', `/api/pedidos/${a.id}/pago`, { metodoPago: 'nq' }).expect(200)).body;
    expect(pagado.puntosGanados).toBe(Math.floor((precio() * n) / 1000));
  });

  it('canjear puntos descuenta de los platos y conserva el domicilio en el total', async () => {
    await modo('sumar', 3000, { puntosActivos: true, puntosPorMil: 1, puntosCanje: 100, descuentoCanje: 1000 });
    await db('puntos_clientes').insert({ celular: CEL, saldo: 200 });
    const a = (await pedirWeb({ celular: CEL })).pedido;
    const r = (await send(admin, 'post', `/api/pedidos/${a.id}/pago`, { metodoPago: 'nq', celular: CEL, canjearPuntos: 100 }).expect(200)).body;
    expect(r).toMatchObject({ descuentoPuntos: 1000, costoDomicilio: 3000, total: precio() - 1000 + 3000 });
  });

  it('el reporte cuenta el total cobrado, domicilio incluido', async () => {
    await modo('sumar');
    const a = (await pedirWeb()).pedido;
    await send(admin, 'post', `/api/pedidos/${a.id}/pago`, { metodoPago: 'nq' }).expect(200);
    const hoy = new Date().toISOString().slice(0, 10);
    const lista = (await send(admin, 'get', `/api/pedidos?desde=${hoy}&hasta=${hoy}`).expect(200)).body;
    expect(lista.find(x => x.id === a.id)).toMatchObject({ total: precio() + 3000, costoDomicilio: 3000 });
  });

  it('cancelar un pedido con domicilio y canje devuelve los puntos', async () => {
    await modo('sumar', 3000, { puntosActivos: true, puntosPorMil: 1, puntosCanje: 100, descuentoCanje: 1000 });
    await db('puntos_clientes').insert({ celular: CEL, saldo: 100 });
    const a = (await pedirMesera({ celular: CEL, canjearPuntos: 100 }));
    expect(a).toMatchObject({ descuentoPuntos: 1000, costoDomicilio: 3000, total: precio() - 1000 + 3000 });
    await send(admin, 'patch', `/api/pedidos/${a.id}/estado`, { estado: 'cancelado' }).expect(200);
    expect((await db('puntos_clientes').where({ celular: CEL }).first()).saldo).toBe(100);
  });
});
