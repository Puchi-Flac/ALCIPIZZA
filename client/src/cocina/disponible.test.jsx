// Interruptor "Disponible / Agotado" en Comidas → Platos y Bebidas: cambia al instante con PUT /api/admin/platos/:id/disponible.
import { afterEach, describe, expect, it } from 'vitest';
import { screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Comidas from './Comidas.jsx';
import { mockApi, renderWith } from '../test/helpers.jsx';
import { extras, insumos, platos } from './fixtures.js';

const base = {
  'GET /api/auth/csrf': { csrfToken: 't' }, 'GET /api/admin/platos': platos, 'GET /api/admin/extras': extras, 'GET /api/insumos': insumos,
  'GET /api/pizza-tamanos': [], 'GET /api/tipos-bebida': [],
};
const llamadas = (f, metodo, url) => f.mock.calls.filter(([u, o]) => u === url && (o?.method || 'GET') === metodo);
const fila = async nombre => (await screen.findByText(nombre, { selector: 'b' })).closest('tr');

afterEach(() => { document.querySelectorAll('.toast').forEach(e => e.remove()); });

describe('Comidas: interruptor Disponible / Agotado', () => {
  it('cada plato tiene el interruptor y, sin el campo, sale Disponible', async () => {
    mockApi(base);
    renderWith(<Comidas />);
    const sw = within(await fila('Pizza')).getByRole('switch', { name: 'Disponible Pizza' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveTextContent('Disponible');
  });

  it('marca un plato como agotado al instante con el PUT, sin abrir el formulario', async () => {
    const f = mockApi({ ...base, 'PUT /api/admin/platos/1/disponible': b => ({ ...platos[0], disponible: b.disponible }) });
    renderWith(<Comidas />);
    const sw = within(await fila('Pizza')).getByRole('switch', { name: 'Disponible Pizza' });
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(sw).toHaveTextContent('Agotado');
    const [[, o]] = llamadas(f, 'PUT', '/api/admin/platos/1/disponible');
    expect(JSON.parse(o.body)).toEqual({ disponible: false });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(llamadas(f, 'PUT', '/api/admin/platos/1')).toHaveLength(0);
  });

  it('vuelve a poner disponible un plato agotado', async () => {
    const f = mockApi({ ...base, 'GET /api/admin/platos': [{ ...platos[0], disponible: false }, platos[1]],
      'PUT /api/admin/platos/1/disponible': b => ({ ...platos[0], disponible: b.disponible }) });
    renderWith(<Comidas />);
    const sw = within(await fila('Pizza')).getByRole('switch', { name: 'Disponible Pizza' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(JSON.parse(llamadas(f, 'PUT', '/api/admin/platos/1/disponible')[0][1].body)).toEqual({ disponible: true });
  });

  it('si el PUT falla, el interruptor vuelve como estaba y avisa el error', async () => {
    mockApi({ ...base, 'PUT /api/admin/platos/1/disponible': { status: 500, body: { error: 'No se pudo guardar' } } });
    renderWith(<Comidas />);
    const sw = within(await fila('Pizza')).getByRole('switch', { name: 'Disponible Pizza' });
    await userEvent.click(sw);
    await waitFor(() => expect(sw).toHaveAttribute('aria-checked', 'true'));
    expect(await screen.findByText('No se pudo guardar')).toBeInTheDocument();
  });

  it('la pestaña Bebidas también tiene el interruptor por ficha', async () => {
    const f = mockApi({ ...base, 'PUT /api/admin/platos/2/disponible': b => ({ ...platos[1], disponible: b.disponible }) });
    renderWith(<Comidas />);
    await fila('Pizza');
    await userEvent.click(screen.getByRole('button', { name: 'Bebidas' }));
    const sw = within(await fila('Gaseosa')).getByRole('switch', { name: 'Disponible Gaseosa' });
    await userEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
    expect(JSON.parse(llamadas(f, 'PUT', '/api/admin/platos/2/disponible')[0][1].body)).toEqual({ disponible: false });
  });
});
