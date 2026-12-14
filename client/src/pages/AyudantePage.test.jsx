import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AyudantePage from './AyudantePage.jsx';
import { INICIO } from '../auth/AuthContext.jsx';
import { mockApi, renderWith } from '../test/helpers.jsx';

const csrf = { 'GET /api/auth/csrf': { csrfToken: 't' } };
const llamada = (f, metodo, url) => f.mock.calls.find(([u, o]) => String(u).split('?')[0] === url && (o?.method || 'GET') === metodo);
const AYU = { id: 7, usuario: 'luz', nombre: 'Luz', rol: 'ayudante', debeCambiarClave: false };
const pedido = (id, estado, extra = {}) => ({
  id, estado, origen: 'mesera', destino: 'Mesa 3', mesera: { nombre: 'Ana' }, creadoEn: '2026-12-04T15:00:00Z',
  items: [{ id: 1, nombre: 'Pizza', emoji: '🍕', variante: 'Grande', sin: ['cebolla'], extras: [{ nombre: 'Queso extra' }], salsas: ['ajo'], nota: 'bien dorada' }], ...extra,
});

afterEach(() => { document.querySelectorAll('.toast:not([role])').forEach(e => e.remove()); });

describe('Panel del ayudante de cocina', () => {
  it('entra por /ayudante', () => {
    expect(INICIO.ayudante).toBe('/ayudante');
  });

  it('muestra los pedidos en curso sin precios ni cobro', async () => {
    mockApi({ ...csrf, 'GET /api/pedidos': [pedido(11, 'nuevo'), pedido(12, 'listo')] });
    renderWith(<AyudantePage />, { user: AYU, route: '/ayudante' });
    expect(await screen.findByText('#11')).toBeInTheDocument();
    expect(screen.getByText('#12')).toBeInTheDocument();
    expect(screen.getAllByText(/SIN cebolla/).length).toBe(2);
    expect(screen.getAllByText(/Queso extra/).length).toBe(2);
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.queryByRole('button', { name: /pago|Cancelar|WhatsApp/i })).toBeNull();
  });

  it('pasa un pedido nuevo a preparando y uno en preparación a listo', async () => {
    const f = mockApi({ ...csrf, 'GET /api/pedidos': [pedido(11, 'nuevo'), pedido(13, 'preparando')],
      'PATCH /api/pedidos/11/estado': { ok: true }, 'PATCH /api/pedidos/13/estado': { ok: true } });
    renderWith(<AyudantePage />, { user: AYU, route: '/ayudante' });
    await userEvent.click(await screen.findByRole('button', { name: 'Preparar' }));
    await vi.waitFor(() => expect(JSON.parse(llamada(f, 'PATCH', '/api/pedidos/11/estado')[1].body)).toEqual({ estado: 'preparando' }));
    await userEvent.click(screen.getByRole('button', { name: 'Finalizar y avisar' }));
    await vi.waitFor(() => expect(JSON.parse(llamada(f, 'PATCH', '/api/pedidos/13/estado')[1].body)).toEqual({ estado: 'listo' }));
  });

  it('un pedido listo no ofrece botón de entrega', async () => {
    mockApi({ ...csrf, 'GET /api/pedidos': [pedido(12, 'listo')] });
    renderWith(<AyudantePage />, { user: AYU, route: '/ayudante' });
    await screen.findByText('#12');
    expect(screen.queryByRole('button', { name: /Entregado|Preparar|Finalizar/ })).toBeNull();
  });
  it('usa el sonido personal de la config (no el de la cocina) para los pedidos nuevos', async () => {
    const f = mockApi({ ...csrf, 'GET /api/pedidos': [], 'GET /api/public/config': { config: { sonido: 'alarma', sonidoPersonal: 'u9' } },
      'GET /api/sonidos/9/audio': { id: 9, mime: 'audio/mpeg', audioUrl: 'data:audio/mpeg;base64,AAAA' } });
    renderWith(<AyudantePage />, { user: AYU, route: '/ayudante' });
    await vi.waitFor(() => expect(llamada(f, 'GET', '/api/sonidos/9/audio')).toBeTruthy());
  });
});
