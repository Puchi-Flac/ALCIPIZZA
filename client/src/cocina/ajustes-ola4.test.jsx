import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Ajustes from './Ajustes.jsx';
import { mockApi, renderWith } from '../test/helpers.jsx';
import { config, metodos } from './fixtures.js';

const csrf = { 'GET /api/auth/csrf': { csrfToken: 't' } };
const ajustes = (extra = {}, cfg = {}) => ({
  ...csrf, 'GET /api/config': { ...config, sonido: 'campana', ...cfg }, 'GET /api/metodos-pago': metodos, 'GET /api/sonidos': [], ...extra,
});
const llamada = (f, metodo, url) => f.mock.calls.find(([u, o]) => u === url && (o?.method || 'GET') === metodo);
const cuerpo = (f, metodo, url) => JSON.parse(llamada(f, metodo, url)[1].body);
const card = async t => within((await screen.findByRole('heading', { name: t })).closest('.card'));
const guardar = () => userEvent.click(screen.getByRole('button', { name: '💾 Guardar cambios' }));
const audio = (nombre = 'ding.mp3', tipo = 'audio/mpeg', bytes = 10) => new File([new Uint8Array(bytes)], nombre, { type: tipo });

afterEach(() => {
  document.querySelectorAll('.toast:not([role])').forEach(e => e.remove());
  vi.unstubAllGlobals();
});

describe('Ajustes · pedidos por la web', () => {
  it('viene activo y se puede apagar', async () => {
    const f = mockApi({ ...ajustes(), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Pedidos por la web');
    const check = c.getByLabelText('Recibir pedidos por la web');
    expect(check).toBeChecked();
    await userEvent.click(check);
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').pedidosWebActivos).toBe(false);
  });
});

describe('Ajustes · domicilio mínimo', () => {
  it('muestra el mínimo y lo guarda como número', async () => {
    const f = mockApi({ ...ajustes({}, { domicilioMinimo: 10000 }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Domicilios');
    const campo = c.getByLabelText('Domicilio a partir de ($)');
    expect(campo).toHaveValue(10000);
    await userEvent.clear(campo);
    await userEvent.type(campo, '15000');
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').domicilioMinimo).toBe(15000);
  });

  it('vacío se guarda como 0 (sin mínimo)', async () => {
    const f = mockApi({ ...ajustes({}, { domicilioMinimo: 10000 }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const campo = (await card('Domicilios')).getByLabelText('Domicilio a partir de ($)');
    await userEvent.clear(campo);
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').domicilioMinimo).toBe(0);
  });
});

describe('Ajustes · redes y ubicación', () => {
  it('trae los valores por defecto y guarda los cambios', async () => {
    const f = mockApi({ ...ajustes(), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Redes y ubicación');
    expect(c.getByLabelText('Facebook (enlace)')).toHaveValue('https://www.facebook.com/alcipi');
    expect(c.getByLabelText('Instagram (enlace)')).toHaveValue('https://www.instagram.com/alci.pizza/');
    expect(c.getByLabelText('Texto de la ubicación')).toHaveValue('Calle 4, Güepsa, Santander');
    const ig = c.getByLabelText('Instagram (enlace)');
    await userEvent.clear(ig);
    await userEvent.type(ig, 'https://www.instagram.com/otra/');
    await guardar();
    const b = cuerpo(f, 'PUT', '/api/config');
    expect(b.redes.instagram).toBe('https://www.instagram.com/otra/');
    expect(b.redes.resenaUrl).toContain('writereview');
  });

  it('usa las redes guardadas en la configuración', async () => {
    mockApi(ajustes({}, { redes: { facebook: 'https://fb.com/x', instagram: '', ubicacionTexto: 'Otra', ubicacionUrl: '', resenaUrl: '' } }));
    renderWith(<Ajustes />);
    const c = await card('Redes y ubicación');
    expect(c.getByLabelText('Facebook (enlace)')).toHaveValue('https://fb.com/x');
    expect(c.getByLabelText('Instagram (enlace)')).toHaveValue('');
  });
});

describe('Ajustes · color de las mesas', () => {
  it('hay un selector por mesa y guarda el color elegido', async () => {
    const f = mockApi({ ...ajustes({}, { mesas: 3, mesaColores: { 2: '#112233' } }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Mesas');
    expect(c.getByLabelText('Color de la mesa 1')).toBeInTheDocument();
    expect(c.getByLabelText('Color de la mesa 2')).toHaveValue('#112233');
    expect(c.getByLabelText('Color de la mesa 3')).toBeInTheDocument();
    expect(c.queryByLabelText('Color de la mesa 4')).not.toBeInTheDocument();
    fireEvent.change(c.getByLabelText('Color de la mesa 1'), { target: { value: '#ff0000' } });
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').mesaColores).toEqual({ 1: '#ff0000', 2: '#112233' });
  });

  it('restablecer quita el color propio de esa mesa', async () => {
    const f = mockApi({ ...ajustes({}, { mesas: 2, mesaColores: { 1: '#112233' } }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Mesas');
    await userEvent.click(c.getByRole('button', { name: 'Restablecer color de la mesa 1' }));
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').mesaColores).toEqual({});
  });

  it('no guarda colores de mesas que ya no existen', async () => {
    const f = mockApi({ ...ajustes({}, { mesas: 2, mesaColores: { 1: '#112233', 5: '#445566' } }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    await card('Mesas');
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').mesaColores).toEqual({ 1: '#112233' });
  });
});

describe('Ajustes · sonidos propios', () => {
  const lista = [{ id: 5, nombre: 'Campanita', mime: 'audio/mpeg' }, { id: 6, nombre: 'Gong', mime: 'audio/wav' }];

  it('lista los sonidos propios en el selector y permite usar uno', async () => {
    const f = mockApi({ ...ajustes({ 'GET /api/sonidos': lista }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    expect(await c.findByRole('option', { name: 'Campanita' })).toHaveValue('u5');
    await userEvent.click(c.getByRole('button', { name: 'Usar Gong' }));
    expect(c.getByLabelText('Sonido')).toHaveValue('u6');
    expect(c.getByRole('button', { name: 'Usar Gong' })).toBeDisabled();
    await guardar();
    expect(cuerpo(f, 'PUT', '/api/config').sonido).toBe('u6');
  });

  it('sube un audio con nombre y lo manda como data URL', async () => {
    const f = mockApi({ ...ajustes(), 'POST /api/sonidos': { status: 201, body: { id: 9, nombre: 'Ding', mime: 'audio/mpeg' } } });
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    await userEvent.upload(c.getByLabelText('Archivo de audio'), audio('ding.mp3'));
    expect(c.getByLabelText('Nombre del sonido')).toHaveValue('ding');
    await userEvent.clear(c.getByLabelText('Nombre del sonido'));
    await userEvent.type(c.getByLabelText('Nombre del sonido'), 'Ding');
    await userEvent.click(c.getByRole('button', { name: 'Agregar sonido' }));
    await waitFor(() => expect(llamada(f, 'POST', '/api/sonidos')).toBeTruthy());
    const b = cuerpo(f, 'POST', '/api/sonidos');
    expect(b.nombre).toBe('Ding');
    expect(b.audioUrl).toMatch(/^data:audio\/mpeg;base64,/);
    expect(await screen.findByText('Sonido agregado')).toBeInTheDocument();
  });

  it('rechaza formatos no admitidos sin llamar a la API', async () => {
    const f = mockApi(ajustes());
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    fireEvent.change(c.getByLabelText('Archivo de audio'), { target: { files: [audio('nota.txt', 'text/plain')] } });
    expect(await c.findByRole('alert')).toHaveTextContent(/MP3, WAV u OGG/);
    await userEvent.type(c.getByLabelText('Nombre del sonido'), 'X');
    await userEvent.click(c.getByRole('button', { name: 'Agregar sonido' }));
    expect(llamada(f, 'POST', '/api/sonidos')).toBeFalsy();
  });

  it('rechaza audios de más de 8 MB con un error claro', async () => {
    const f = mockApi(ajustes());
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    const grande = audio('grande.mp3');
    Object.defineProperty(grande, 'size', { value: 8 * 1024 * 1024 + 1 });
    fireEvent.change(c.getByLabelText('Archivo de audio'), { target: { files: [grande] } });
    expect(await c.findByRole('alert')).toHaveTextContent('El audio pesa más de 8 MB');
    expect(llamada(f, 'POST', '/api/sonidos')).toBeFalsy();
  });

  it('pide el archivo y el nombre antes de subir', async () => {
    mockApi(ajustes());
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    await userEvent.click(c.getByRole('button', { name: 'Agregar sonido' }));
    expect(await c.findByRole('alert')).toHaveTextContent('Elige un archivo de audio');
  });

  it('elimina de verdad y vuelve al sonido por defecto si estaba en uso', async () => {
    vi.stubGlobal('confirm', () => true);
    const f = mockApi({ ...ajustes({ 'GET /api/sonidos': lista }, { sonido: 'u5' }), 'DELETE /api/sonidos/5': { ok: true } });
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    await c.findByRole('option', { name: 'Campanita' });
    await userEvent.click(c.getByRole('button', { name: 'Eliminar Campanita' }));
    await waitFor(() => expect(llamada(f, 'DELETE', '/api/sonidos/5')).toBeTruthy());
    expect(c.getByLabelText('Sonido')).toHaveValue('campana');
  });

  it('renombra con PUT', async () => {
    vi.stubGlobal('prompt', () => 'Nuevo nombre');
    const f = mockApi({ ...ajustes({ 'GET /api/sonidos': lista }), 'PUT /api/sonidos/6': b => b });
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    await userEvent.click(await c.findByRole('button', { name: 'Renombrar Gong' }));
    await waitFor(() => expect(llamada(f, 'PUT', '/api/sonidos/6')).toBeTruthy());
    expect(cuerpo(f, 'PUT', '/api/sonidos/6')).toEqual({ nombre: 'Nuevo nombre' });
  });

  it('probar un sonido propio descarga su audio y lo reproduce', async () => {
    const play = vi.fn(() => Promise.resolve());
    vi.stubGlobal('Audio', function () { return { play }; });
    mockApi({ ...ajustes({ 'GET /api/sonidos': lista }), 'GET /api/sonidos/6/audio': { id: 6, mime: 'audio/wav', audioUrl: 'data:audio/wav;base64,AAAA' } });
    renderWith(<Ajustes />);
    const c = await card('Sonido de pedidos nuevos (cocina)');
    await userEvent.click(await c.findByRole('button', { name: 'Probar Gong' }));
    await waitFor(() => expect(play).toHaveBeenCalled());
  });
  it('tiene un selector aparte para ayudantes y meseras, que se guarda como sonidoPersonal', async () => {
    const f = mockApi({ ...ajustes({ 'GET /api/sonidos': lista }), 'PUT /api/config': b => b });
    renderWith(<Ajustes />);
    const c = await card('Sonido para ayudantes de cocina y meseras');
    expect(await c.findByRole('option', { name: 'Gong' })).toHaveValue('u6');
    expect(c.getByLabelText('Sonido para ayudantes de cocina y meseras')).toHaveValue('campana');
    await userEvent.selectOptions(c.getByLabelText('Sonido para ayudantes de cocina y meseras'), 'u6');
    await guardar();
    const b = cuerpo(f, 'PUT', '/api/config');
    expect(b.sonidoPersonal).toBe('u6');
    expect(b.sonido).toBe('campana');
  });

  it('probar el sonido de ayudantes y meseras reproduce el elegido', async () => {
    const play = vi.fn(() => Promise.resolve());
    vi.stubGlobal('Audio', function () { return { play }; });
    mockApi({ ...ajustes({ 'GET /api/sonidos': lista }, { sonidoPersonal: 'u6' }), 'GET /api/sonidos/6/audio': { id: 6, mime: 'audio/wav', audioUrl: 'data:audio/wav;base64,AAAA' } });
    renderWith(<Ajustes />);
    const c = await card('Sonido para ayudantes de cocina y meseras');
    await userEvent.click(c.getByRole('button', { name: 'Probar sonido de ayudantes y meseras' }));
    await waitFor(() => expect(play).toHaveBeenCalled());
  });

  it('eliminar el sonido propio en uso por el personal vuelve a campana', async () => {
    vi.stubGlobal('confirm', () => true);
    mockApi({ ...ajustes({ 'GET /api/sonidos': lista }, { sonidoPersonal: 'u5' }), 'DELETE /api/sonidos/5': { ok: true } });
    renderWith(<Ajustes />);
    const c = await card('Sonido para ayudantes de cocina y meseras');
    const k = await card('Sonido de pedidos nuevos (cocina)');
    await k.findByRole('option', { name: 'Campanita' });
    await userEvent.click(k.getByRole('button', { name: 'Eliminar Campanita' }));
    await waitFor(() => expect(c.getByLabelText('Sonido para ayudantes de cocina y meseras')).toHaveValue('campana'));
  });
});
