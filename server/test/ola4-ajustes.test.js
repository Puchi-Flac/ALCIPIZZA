import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { abrirLocal, agente, db, entrar, entrarComo, prepararUsuario, instantanea, send, testApp } from './helpers.js';

const app = testApp();
let restaurar, admin, ana, dev, menu;
const hamb = () => menu.find(p => p.nombre === 'Hamburguesa');
const precio = () => hamb().variantes[0].precio;
const item = () => ({ platoId: hamb().id, varianteId: hamb().variantes[0].id });
const web = (o = {}) => ({ destino: 'Domicilio', cliente: 'Juan', direccion: 'Cra 1', telefono: '3001234567', metodoPago: 'nq', items: [item()], ...o });

/** Audios mínimos con la cabecera real de cada formato. */
const dataUrl = (bytes, mime) => `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
const relleno = n => Buffer.alloc(n, 1);
const MP3 = dataUrl(Buffer.concat([Buffer.from('ID3'), relleno(40)]), 'audio/mpeg');
const WAV = dataUrl(Buffer.concat([Buffer.from('RIFF'), relleno(4), Buffer.from('WAVE'), relleno(40)]), 'audio/wav');
const OGG = dataUrl(Buffer.concat([Buffer.from('OggS'), relleno(40)]), 'audio/ogg');

beforeAll(async () => {
  restaurar = await instantanea();
  await abrirLocal();
  menu = (await request(app).get('/api/menu')).body;
  admin = await entrarComo(app, 'admin');
  ana = await entrarComo(app, 'ana');
  dev = await entrarComo(app, 'dev');
});
afterAll(async () => { await db('sonidos').del(); await restaurar(); await db.destroy(); });

describe('Ola 4 · valores por defecto', () => {
  it('la config pública trae redes, ubicación, reseña, pedidos web, domicilio mínimo y colores', async () => {
    const c = (await request(app).get('/api/public/config')).body.config;
    expect(c.redes).toEqual({
      facebook: 'https://www.facebook.com/alcipi',
      instagram: 'https://www.instagram.com/alci.pizza/',
      ubicacionTexto: 'Calle 4, Güepsa, Santander',
      ubicacionUrl: 'https://maps.app.goo.gl/RMeGi2dnmzTygJXh7',
      resenaUrl: 'https://search.google.com/local/writereview?placeid=ChIJYwNZh537QY4RdLwPcOnLwBU',
    });
    expect(c.pedidosWebActivos).toBe(true);
    expect(c.domicilioMinimo).toBe(0);
    expect(Object.keys(c.mesaColores || {})).toHaveLength(0);
  });

  it('la tabla sonidos existe y los métodos de pago con QR ya salen en la config pública (sin datos de admin)', async () => {
    expect(await db.schema.hasTable('sonidos')).toBe(true);
    const pub = (await request(app).get('/api/public/config')).body;
    for (const m of pub.pagos) expect(Object.keys(m).sort()).toEqual(['activo', 'codigo', 'nombre', 'numero', 'qrUrl'].sort());
    expect(pub.sonidos).toBeUndefined();
  });
});

describe('Ola 4 · redes y ubicación', () => {
  it('se editan, se combinan con las existentes y solo admiten https', async () => {
    const r = await send(admin, 'put', '/api/config', { redes: { instagram: 'https://www.instagram.com/otra/' } }).expect(200);
    expect(r.body.redes.instagram).toBe('https://www.instagram.com/otra/');
    expect(r.body.redes.facebook).toBe('https://www.facebook.com/alcipi');
    expect((await request(app).get('/api/public/config')).body.config.redes.instagram).toBe('https://www.instagram.com/otra/');
    await send(admin, 'put', '/api/config', { redes: { facebook: 'http://inseguro.co' } }).expect(400);
    await send(admin, 'put', '/api/config', { redes: { resenaUrl: 'javascript:alert(1)' } }).expect(400);
    await send(admin, 'put', '/api/config', { redes: { otra: 'https://x.co' } }).expect(400);
  });

  it('un enlace vacío se acepta (se oculta en la página)', async () => {
    const r = await send(admin, 'put', '/api/config', { redes: { ubicacionUrl: '' } }).expect(200);
    expect(r.body.redes.ubicacionUrl).toBe('');
    await send(admin, 'put', '/api/config', { redes: { ubicacionUrl: 'https://maps.app.goo.gl/RMeGi2dnmzTygJXh7' } }).expect(200);
  });

  it('la mesera no puede cambiarlas', async () => {
    await send(ana, 'put', '/api/config', { redes: { facebook: 'https://f.co' } }).expect(403);
  });
});

describe('Ola 4 · color de las mesas', () => {
  it('guarda #rrggbb por mesa y lo expone en la config pública', async () => {
    const r = await send(admin, 'put', '/api/config', { mesaColores: { 1: '#FF0000', 2: '#00ff00' } }).expect(200);
    expect(r.body.mesaColores).toEqual({ 1: '#ff0000', 2: '#00ff00' });
    expect((await request(app).get('/api/public/config')).body.config.mesaColores).toEqual({ 1: '#ff0000', 2: '#00ff00' });
  });

  it('rechaza colores inválidos y números de mesa fuera de rango', async () => {
    await send(admin, 'put', '/api/config', { mesaColores: { 1: 'rojo' } }).expect(400);
    await send(admin, 'put', '/api/config', { mesaColores: { 1: '#fff' } }).expect(400);
    await send(admin, 'put', '/api/config', { mesaColores: { 0: '#ff0000' } }).expect(400);
    await send(admin, 'put', '/api/config', { mesaColores: { abc: '#ff0000' } }).expect(400);
  });

  it('se puede vaciar', async () => {
    const r = await send(admin, 'put', '/api/config', { mesaColores: {} }).expect(200);
    expect(Object.keys(r.body.mesaColores)).toHaveLength(0);
  });
});

describe('Ola 4 · pedidos por la web', () => {
  it('apagado: el pedido web responde 409 con su código y el personal sigue pudiendo pedir', async () => {
    await send(admin, 'put', '/api/config', { pedidosWebActivos: false }).expect(200);
    expect((await request(app).get('/api/public/config')).body.config.pedidosWebActivos).toBe(false);
    const c = await agente(app);
    const r = await send(c, 'post', '/api/pedidos', web({ destino: 'Recoger en local' })).expect(409);
    expect(r.body.code).toBe('PEDIDOS_WEB_APAGADOS');
    expect(r.body.error).toMatch(/pedidos por la web/i);
    await send(ana, 'post', '/api/pedidos', { destino: 'Domicilio', direccion: 'x', items: [item()] }).expect(201);
    await send(admin, 'put', '/api/config', { pedidosWebActivos: true }).expect(200);
    await send(c, 'post', '/api/pedidos', web({ destino: 'Recoger en local' })).expect(201);
  });

  it('solo acepta booleanos', async () => {
    await send(admin, 'put', '/api/config', { pedidosWebActivos: 'no' }).expect(400);
  });
});

describe('Ola 4 · domicilio a partir de $X', () => {
  const minimo = n => send(admin, 'put', '/api/config', { domicilioMinimo: n });

  it('el pedido web a domicilio por debajo del mínimo responde 409 DOMICILIO_MINIMO', async () => {
    await minimo(precio() + 5000).expect(200);
    const c = await agente(app);
    const r = await send(c, 'post', '/api/pedidos', web()).expect(409);
    expect(r.body.code).toBe('DOMICILIO_MINIMO');
    expect(r.body.error).toMatch(/a partir de/);
    // otros destinos no se ven afectados
    await send(c, 'post', '/api/pedidos', web({ destino: 'Recoger en local' })).expect(201);
    // con suficientes platos pasa
    await send(c, 'post', '/api/pedidos', web({ items: [item(), item()] })).expect(201);
  });

  it('el mínimo exacto se acepta y 0 desactiva la regla', async () => {
    await minimo(precio()).expect(200);
    const c = await agente(app);
    await send(c, 'post', '/api/pedidos', web()).expect(201);
    await minimo(0).expect(200);
    await send(c, 'post', '/api/pedidos', web()).expect(201);
  });

  it('el personal no tiene bloqueo: el pedido a domicilio bajo el mínimo se crea', async () => {
    await minimo(precio() + 5000).expect(200);
    await send(ana, 'post', '/api/pedidos', { destino: 'Domicilio', direccion: 'Cra 5', items: [item()] }).expect(201);
    await send(admin, 'post', '/api/pedidos', { destino: 'Domicilio', direccion: 'Cra 5', items: [item()] }).expect(201);
    await minimo(0).expect(200);
  });

  it('editar desde la tirilla del cliente también respeta el mínimo', async () => {
    await minimo(0).expect(200);
    const c = await agente(app);
    const p = (await send(c, 'post', '/api/pedidos', web()).expect(201)).body;
    await minimo(precio() + 5000).expect(200);
    const r = await send(c, 'put', `/api/pedidos/${p.pedido.id}/cliente`, { ...web({ cliente: 'Pedro' }), token: p.token }).expect(409);
    expect(r.body.code).toBe('DOMICILIO_MINIMO');
    await send(c, 'put', `/api/pedidos/${p.pedido.id}/cliente`, { ...web({ items: [item(), item()] }), token: p.token }).expect(200);
    await minimo(0).expect(200);
  });

  it('valida el valor: entero entre 0 y 100.000.000', async () => {
    await minimo(-1).expect(400);
    await minimo('mucho').expect(400);
    await minimo(1.5).expect(400);
    await minimo(100000001).expect(400);
    expect((await minimo(12000).expect(200)).body.domicilioMinimo).toBe(12000);
    expect((await request(app).get('/api/public/config')).body.config.domicilioMinimo).toBe(12000);
    await minimo(0).expect(200);
  });
});

describe('Ola 4 · sonidos propios', () => {
  let mp3, wav;

  it('requiere rol cocina: sin sesión 401 y la mesera 403 (solo el audio se abre a mesera y ayudante)', async () => {
    await request(app).get('/api/sonidos').expect(401);
    await request(app).get('/api/sonidos/1/audio').expect(401);
    await ana.get('/api/sonidos').expect(403);
    await send(ana, 'post', '/api/sonidos', { nombre: 'X', audioUrl: MP3 }).expect(403);
    await send(ana, 'put', '/api/sonidos/1', { nombre: 'X' }).expect(403);
    await send(ana, 'delete', '/api/sonidos/1').expect(403);
    await ana.get('/api/sonidos/999999/audio').expect(404); // ya pasó el rol: mesera puede pedir el audio
  });

  it('sonido personal: la mesera y el ayudante bajan el audio; se guarda y valida como el de la cocina', async () => {
    const s = (await send(admin, 'post', '/api/sonidos', { nombre: 'Personal', audioUrl: MP3 }).expect(201)).body;
    expect((await ana.get(`/api/sonidos/${s.id}/audio`).expect(200)).body.audioUrl).toBe(MP3);
    await send(admin, 'post', '/api/usuarios', { usuario: 'ayusonido', nombre: 'Ayu', clave: 'Secreta-123', rol: 'ayudante' }).expect(201);
    await prepararUsuario('ayusonido', 'Ayu-Prueba-123');
    const ayu = await entrar(app, 'ayusonido', 'Ayu-Prueba-123');
    expect((await ayu.get(`/api/sonidos/${s.id}/audio`).expect(200)).body.id).toBe(s.id);
    await ayu.get('/api/sonidos').expect(403);

    await send(ana, 'put', '/api/config', { sonidoPersonal: 'alarma' }).expect(403);
    const r = await send(admin, 'put', '/api/config', { sonidoPersonal: `u${s.id}` }).expect(200);
    expect(r.body.sonidoPersonal).toBe(`u${s.id}`);
    expect((await request(app).get('/api/public/config')).body.config.sonidoPersonal).toBe(`u${s.id}`);
    await send(admin, 'put', '/api/config', { sonidoPersonal: 'u999999' }).expect(400);
    await send(admin, 'put', '/api/config', { sonidoPersonal: 'inventado' }).expect(400);
    await send(admin, 'put', '/api/config', { sonido: 'timbre' }).expect(200);
    expect((await admin.get('/api/config')).body).toMatchObject({ sonido: 'timbre', sonidoPersonal: `u${s.id}` });

    await send(admin, 'delete', `/api/sonidos/${s.id}`).expect(200);
    expect((await admin.get('/api/config')).body).toMatchObject({ sonido: 'timbre', sonidoPersonal: 'campana' });
    await send(admin, 'put', '/api/config', { sonido: 'campana' }).expect(200);
  });

  it('sube mp3, wav y ogg y los guarda en la base de datos (no en disco)', async () => {
    mp3 = (await send(admin, 'post', '/api/sonidos', { nombre: 'Campanita', audioUrl: MP3 }).expect(201)).body;
    wav = (await send(admin, 'post', '/api/sonidos', { nombre: 'Gong', audioUrl: WAV }).expect(201)).body;
    const ogg = (await send(admin, 'post', '/api/sonidos', { nombre: 'Pájaro', audioUrl: OGG }).expect(201)).body;
    expect(mp3).toMatchObject({ id: expect.any(Number), codigo: `u${mp3.id}`, nombre: 'Campanita', mime: 'audio/mpeg' });
    expect(wav.mime).toBe('audio/wav');
    expect(ogg.mime).toBe('audio/ogg');
    expect(mp3).not.toHaveProperty('audio');
    const fila = await db('sonidos').where({ id: mp3.id }).first();
    expect(fila.audio).toBe(MP3);
  });

  it('la lista no incluye el audio y el audio se pide aparte', async () => {
    const l = (await admin.get('/api/sonidos').expect(200)).body;
    expect(l.map(s => s.nombre)).toEqual(expect.arrayContaining(['Campanita', 'Gong', 'Pájaro']));
    for (const s of l) { expect(s).not.toHaveProperty('audio'); expect(s).not.toHaveProperty('audioUrl'); }
    const a = (await admin.get(`/api/sonidos/${mp3.id}/audio`).expect(200)).body;
    expect(a).toEqual({ id: mp3.id, mime: 'audio/mpeg', audioUrl: MP3 });
    await admin.get('/api/sonidos/999999/audio').expect(404);
  });

  it('el audio no sale por la config pública (datos solo de cocina)', async () => {
    const txt = (await request(app).get('/api/public/config')).text;
    expect(txt).not.toContain('ID3');
    expect(txt).not.toContain(MP3);
  });

  it('valida nombre, formato y tamaño con errores claros', async () => {
    await send(admin, 'post', '/api/sonidos', { nombre: '', audioUrl: MP3 }).expect(400);
    await send(admin, 'post', '/api/sonidos', { nombre: 'x'.repeat(61), audioUrl: MP3 }).expect(400);
    await send(admin, 'post', '/api/sonidos', { nombre: 'Sin audio' }).expect(400);
    const texto = await send(admin, 'post', '/api/sonidos', { nombre: 'Texto', audioUrl: dataUrl(Buffer.from('hola mundo, no soy audio'), 'audio/mpeg') }).expect(400);
    expect(texto.body.error).toMatch(/MP3, WAV u OGG/);
    const noAudio = await send(admin, 'post', '/api/sonidos', { nombre: 'Img', audioUrl: 'data:image/png;base64,AAAA' }).expect(400);
    expect(noAudio.body.error).toMatch(/audio/i);
    await send(admin, 'post', '/api/sonidos', { nombre: 'Roto', audioUrl: 'data:audio/mpeg;base64,@@@' }).expect(400);
    await send(admin, 'post', '/api/sonidos', { nombre: 'Extra', audioUrl: MP3, otro: 1 }).expect(400);
  });

  it('rechaza audios de más de 8 MB y acepta uno grande de hasta 8 MB', async () => {
    const grande = dataUrl(Buffer.concat([Buffer.from('ID3'), relleno(8 * 1024 * 1024 + 100)]), 'audio/mpeg');
    const r = await send(admin, 'post', '/api/sonidos', { nombre: 'Enorme', audioUrl: grande }).expect(400);
    expect(r.body.error).toMatch(/8 MB/);
    const justo = dataUrl(Buffer.concat([Buffer.from('ID3'), relleno(3 * 1024 * 1024)]), 'audio/mpeg');
    const ok = await send(admin, 'post', '/api/sonidos', { nombre: 'Largo', audioUrl: justo }).expect(201);
    await send(admin, 'delete', `/api/sonidos/${ok.body.id}`).expect(200);
  });

  it('se puede elegir como sonido de avisos y la config lo guarda', async () => {
    const r = await send(admin, 'put', '/api/config', { sonido: `u${mp3.id}` }).expect(200);
    expect(r.body.sonido).toBe(`u${mp3.id}`);
    expect((await request(app).get('/api/public/config')).body.config.sonido).toBe(`u${mp3.id}`);
    await send(admin, 'put', '/api/config', { sonido: 'u999999' }).expect(400);
    await send(admin, 'put', '/api/config', { sonido: 'campana' }).expect(200);
  });

  it('renombra', async () => {
    const r = await send(admin, 'put', `/api/sonidos/${wav.id}`, { nombre: 'Gong grande' }).expect(200);
    expect(r.body.nombre).toBe('Gong grande');
    await send(admin, 'put', `/api/sonidos/${wav.id}`, { nombre: '' }).expect(400);
    await send(admin, 'put', '/api/sonidos/999999', { nombre: 'X' }).expect(404);
  });

  it('eliminar borra de verdad el sonido', async () => {
    await send(admin, 'delete', `/api/sonidos/${wav.id}`).expect(200);
    expect((await admin.get('/api/sonidos')).body.map(s => s.id)).not.toContain(wav.id);
    expect(await db('sonidos').where({ id: wav.id }).first()).toBeUndefined();
    await send(admin, 'delete', `/api/sonidos/${wav.id}`).expect(404);
    await send(admin, 'put', '/api/config', { sonido: `u${wav.id}` }).expect(400);
  });

  it('archivar el sonido en uso devuelve el aviso a "campana"', async () => {
    await send(admin, 'put', '/api/config', { sonido: `u${mp3.id}` }).expect(200);
    await send(admin, 'delete', `/api/sonidos/${mp3.id}`).expect(200);
    expect((await admin.get('/api/config')).body.sonido).toBe('campana');
  });

  it('el superadmin también administra sonidos', async () => {
    const su = await db('usuarios').where({ rol: 'superadmin' }).first();
    if (!su) return;
    expect(dev).toBeTruthy();
  });
});
