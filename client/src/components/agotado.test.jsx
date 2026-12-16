// Platos y bebidas agotados: se ven en gris con "Agotado" y no se pueden agregar (cliente y mesera).
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MenuPlatos from './MenuPlatos.jsx';
import TarjetaTipoBebida from './TarjetaTipoBebida.jsx';
import PersonalizarPlato from './PersonalizarPlato.jsx';
import PersonalizarCombo from './PersonalizarCombo.jsx';
import CombosMenu from './CombosMenu.jsx';
import PromoCarrusel, { accionCarrusel } from './PromoCarrusel.jsx';
import { Menu, Personalizar } from '../personal/Menu.jsx';
import { comboAgotado, estaDisponible } from '../cliente/menu.js';
import { mockApi } from '../test/helpers.jsx';

const HAMB = {
  id: 2, nombre: 'Hamburguesa', emoji: '🍔', categoria: 'Hamburguesas', variantes: [{ id: 21, nombre: 'Sencilla', precio: 14000 }],
  ingredientes: ['Pan'], salsas: [], extras: [],
};
const COCA = {
  id: 9, nombre: 'Coca-Cola', emoji: '🥤', categoria: 'Bebidas', ingredientes: [], salsas: [], extras: [],
  tipoBebida: { id: 3, nombre: 'Coca-Cola', mediaUrl: null, mediaTipo: null },
  variantes: [{ id: 91, nombre: '400 ml', precio: 3000 }, { id: 92, nombre: '1.5 L', precio: 7000 }],
};
const agotado = p => ({ ...p, disponible: false });
const COMBO = {
  id: 5, nombre: 'Combo Hamburguesa', precio: 18000, precioNormal: 20000, ahorro: 2000,
  componentes: [{ platoId: 2, varianteId: 21, nombre: 'Hamburguesa', variante: 'Sencilla', cantidad: 1, ingredientes: ['Pan'], salsas: [] },
    { platoId: 9, varianteId: 91, nombre: 'Coca-Cola', variante: '400 ml', cantidad: 1, ingredientes: [], salsas: [] }],
};

describe('lógica de disponibilidad', () => {
  it('sin el campo, el plato está disponible', () => {
    expect(estaDisponible(HAMB)).toBe(true);
    expect(estaDisponible({ ...HAMB, disponible: true })).toBe(true);
    expect(estaDisponible(agotado(HAMB))).toBe(false);
  });

  it('un combo está agotado si él o alguno de sus platos lo está', () => {
    expect(comboAgotado(COMBO, [HAMB, COCA])).toBe(false);
    expect(comboAgotado(COMBO, [HAMB, agotado(COCA)])).toBe(true);
    expect(comboAgotado({ ...COMBO, disponible: false }, [])).toBe(true);
    expect(comboAgotado({ ...COMBO, componentes: [{ ...COMBO.componentes[0], disponible: false }] })).toBe(true);
  });
});

describe('menú del cliente', () => {
  it('el plato agotado sigue visible, en gris, con "Agotado" y el botón deshabilitado', async () => {
    const onElegir = vi.fn();
    render(<MenuPlatos platos={[agotado(HAMB), COCA]} onElegir={onElegir} />);
    const tarjeta = screen.getByRole('heading', { name: 'Hamburguesa' }).closest('.card');
    expect(tarjeta).toHaveClass('agotado');
    expect(within(tarjeta).getByText('Agotado', { selector: '.bd' })).toBeInTheDocument();
    const boton = within(tarjeta).getByRole('button', { name: 'Agotado' });
    expect(boton).toBeDisabled();
    await userEvent.click(boton);
    expect(onElegir).not.toHaveBeenCalled();
    // La bebida disponible no cambia.
    const coca = screen.getByRole('heading', { name: 'Coca-Cola' }).closest('.card');
    expect(coca).not.toHaveClass('agotado');
    expect(within(coca).getByRole('button', { name: 'Elegir tamaño' })).toBeEnabled();
  });

  it('la bebida agotada (todos sus tamaños) se ve agotada y no se elige', () => {
    const onElegir = vi.fn();
    render(<TarjetaTipoBebida plato={agotado(COCA)} onElegir={onElegir} />);
    const tarjeta = screen.getByRole('heading', { name: 'Coca-Cola' }).closest('.card');
    expect(tarjeta).toHaveClass('agotado');
    expect(within(tarjeta).getByRole('button', { name: 'Agotado' })).toBeDisabled();
  });

  it('si la ventana de un plato agotado llega a abrirse, no deja agregar', () => {
    const onAgregar = vi.fn();
    render(<PersonalizarPlato plato={agotado(HAMB)} onAgregar={onAgregar} onCerrar={() => {}} />);
    expect(screen.getByText('Agotado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Pedir con todo' })).toBeDisabled();
  });
});

describe('combos y promociones', () => {
  it('el combo con un plato agotado se ve agotado y no se personaliza', () => {
    const onElegir = vi.fn();
    render(<CombosMenu combos={[COMBO]} platos={[HAMB, agotado(COCA)]} onElegir={onElegir} />);
    const tarjeta = screen.getByRole('heading', { name: 'Combo Hamburguesa' }).closest('.card');
    expect(tarjeta).toHaveClass('agotado');
    expect(within(tarjeta).getByRole('button', { name: 'Agotado' })).toBeDisabled();
  });

  it('el combo con todo disponible se puede personalizar', () => {
    render(<CombosMenu combos={[COMBO]} platos={[HAMB, COCA]} onElegir={() => {}} />);
    expect(screen.getByRole('button', { name: 'Personalizar combo' })).toBeEnabled();
  });

  it('la ventana del combo agotado no deja agregarlo', () => {
    render(<PersonalizarCombo combo={COMBO} platos={[agotado(HAMB), COCA]} onAgregar={() => {}} onCerrar={() => {}} />);
    expect(screen.getByRole('button', { name: 'Agregar combo' })).toBeDisabled();
    expect(screen.getByText('Agotado')).toBeInTheDocument();
  });

  it('el carrusel no abre un combo ni una promoción con algo agotado', () => {
    const combo = { tipo: 'combo', id: 5, nombre: 'Combo Hamburguesa' };
    expect(accionCarrusel(combo, { combos: [COMBO], platos: [HAMB, agotado(COCA)] })).toEqual({ tipo: 'agotado', nombre: 'Combo Hamburguesa' });
    expect(accionCarrusel(combo, { combos: [COMBO], platos: [HAMB, COCA] }).tipo).toBe('combo');
    const promo = { tipo: 'promocion', id: 2, nombre: '2x1', platoId: 2 };
    expect(accionCarrusel(promo, { platos: [agotado(HAMB)] })).toEqual({ tipo: 'agotado', nombre: 'Hamburguesa' });
    expect(accionCarrusel({ ...promo, disponible: false }, { platos: [HAMB] })).toEqual({ tipo: 'agotado', nombre: '2x1' });
  });

  it('la diapositiva de algo agotado lo dice', async () => {
    mockApi({ 'GET /api/public/carrusel': { activo: true, items: [{ tipo: 'combo', id: 5, nombre: 'Combo Hamburguesa', mediaUrl: null, mediaTipo: null, precio: 18000, etiqueta: 'Combo', disponible: false }] } });
    render(<PromoCarrusel onElegir={() => {}} />);
    const boton = await screen.findByRole('button', { name: 'Pedir Combo Hamburguesa' });
    expect(boton).toHaveClass('agotado');
    expect(within(boton).getByText('Agotado')).toBeInTheDocument();
  });
});

describe('menú de la mesera', () => {
  it('el plato agotado sigue en el menú pero no se puede elegir', () => {
    const onElegir = vi.fn();
    render(<Menu platos={[agotado(HAMB), agotado(COCA)]} onElegir={onElegir} />);
    const tarjeta = screen.getByRole('heading', { name: 'Hamburguesa' }).closest('.card');
    expect(tarjeta).toHaveClass('agotado');
    expect(within(tarjeta).getByRole('button', { name: 'Agotado' })).toBeDisabled();
    const coca = screen.getByRole('heading', { name: 'Coca-Cola' }).closest('.card');
    expect(within(coca).getByRole('button', { name: 'Agotado' })).toBeDisabled();
  });

  it('la ventana de la mesera tampoco agrega un agotado', () => {
    render(<Personalizar plato={agotado(HAMB)} onAgregar={() => {}} onCerrar={() => {}} />);
    expect(screen.getByRole('button', { name: 'Agregar' })).toBeDisabled();
  });
});
