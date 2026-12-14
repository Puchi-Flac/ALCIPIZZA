import { describe, expect, it } from 'vitest';
import {
  ajustesCostoDomicilio, costoAplicable, costoDomicilio, esDomicilio, lineaDomicilio, textoCostoInformativo, textoDomicilio,
} from './domicilio.js';
import { configBody } from '../cocina/ajustes.js';
import { waLink } from './whatsapp.js';
import { pdfRecibo } from './pdf.js';
import { waLink as waLinkPersonal } from '../personal/whatsapp.js';

const CFG = { n: 'Alci', tel: '3100000000' };
const pedido = (extra = {}) => ({
  id: 5, creadoEn: '2026-12-14T18:00:00Z', destino: 'Domicilio', cliente: 'Ana', items: [{ nombre: 'Hamburguesa', variante: 'Sencilla', precioUnitario: 8000, cantidad: 1, extras: [], salsas: [], sin: [] }],
  total: 8000, pagoEstado: 'pendiente', metodoPago: null, ...extra,
});
const textoPdf = b => Buffer.from(b).toString('latin1');

describe('costo de domicilio · ajustes con valores por defecto', () => {
  it('sin configurar: $3.000, informativo y visible en los tres tiques', () => {
    expect(ajustesCostoDomicilio({})).toEqual({ costo: 3000, modo: 'informativo', tickets: { preticket: true, mesera: true, tirilla: true } });
  });
  it('el costo es un entero >= 0 y 0 se respeta', () => {
    expect(costoDomicilio(0)).toBe(0);
    expect(costoDomicilio('4500')).toBe(4500);
    expect(costoDomicilio(-5)).toBe(0);
    expect(costoDomicilio(undefined)).toBe(3000);
  });
  it('lee modo y tiques configurados', () => {
    const a = ajustesCostoDomicilio({ domicilioCosto: 2500, domicilioCostoModo: 'sumar', domicilioCostoTickets: { mesera: false } });
    expect(a).toEqual({ costo: 2500, modo: 'sumar', tickets: { preticket: true, mesera: false, tirilla: true } });
    expect(ajustesCostoDomicilio({ domicilioCostoModo: 'otro' }).modo).toBe('informativo');
  });
  it('esDomicilio ignora mayúsculas y espacios', () => {
    expect(esDomicilio(' domicilio ')).toBe(true);
    expect(esDomicilio('Mesa 3')).toBe(false);
  });
  it('costoAplicable solo suma en modo "sumar" y para domicilio', () => {
    expect(costoAplicable('Domicilio', { domicilioCostoModo: 'sumar' })).toBe(3000);
    expect(costoAplicable('Domicilio', {})).toBe(0);
    expect(costoAplicable('Mesa 2', { domicilioCostoModo: 'sumar' })).toBe(0);
    expect(costoAplicable('Domicilio', { domicilioCostoModo: 'sumar', domicilioCosto: 0 })).toBe(0);
  });
});

describe('costo de domicilio · qué muestra cada tique', () => {
  it('informativo: nota en los tiques activados', () => {
    const l = lineaDomicilio({ destino: 'Domicilio' }, {}, 'preticket');
    expect(l).toEqual({ tipo: 'nota', texto: textoCostoInformativo(3000), monto: 3000 });
    expect(l.texto).toMatch(/El domicilio tiene un costo de \$\s?3\.000/);
  });
  it('cada tique se puede apagar por separado', () => {
    const c = { domicilioCostoTickets: { preticket: false, mesera: true, tirilla: false } };
    expect(lineaDomicilio({ destino: 'Domicilio' }, c, 'preticket')).toBeNull();
    expect(lineaDomicilio({ destino: 'Domicilio' }, c, 'mesera')).not.toBeNull();
    expect(lineaDomicilio({ destino: 'Domicilio' }, c, 'tirilla')).toBeNull();
  });
  it('costo 0: no se muestra nada', () => {
    expect(lineaDomicilio({ destino: 'Domicilio' }, { domicilioCosto: 0 }, 'tirilla')).toBeNull();
  });
  it('mesa o recoger: nunca', () => {
    expect(lineaDomicilio({ destino: 'Mesa 1' }, {}, 'tirilla')).toBeNull();
    expect(lineaDomicilio({ destino: 'Recoger en local' }, {}, 'preticket')).toBeNull();
  });
  it('con costo aplicado al pedido siempre es una línea, aunque el tique esté apagado o cambie la config', () => {
    const c = { domicilioCosto: 9999, domicilioCostoModo: 'informativo', domicilioCostoTickets: { tirilla: false } };
    expect(lineaDomicilio({ destino: 'Domicilio', costoDomicilio: 3000 }, c, 'tirilla')).toEqual({ tipo: 'linea', texto: 'Domicilio', monto: 3000 });
  });
});

describe('costo de domicilio · tirilla en PDF y WhatsApp', () => {
  it('informativo: la nota aparece en WhatsApp y PDF, y el total no cambia', () => {
    const t = decodeURIComponent(waLink(pedido(), CFG).split('text=')[1]);
    expect(t).toMatch(/El domicilio tiene un costo de \$\s?3\.000/);
    expect(t).toMatch(/\*TOTAL \$\s?8\.000\*/);
    expect(textoPdf(pdfRecibo(pedido(), CFG))).toContain('El domicilio tiene un costo de');
  });
  it('sumar: línea "Domicilio" con el monto guardado en el pedido', () => {
    const o = pedido({ costoDomicilio: 3000, total: 11000 });
    expect(textoDomicilio(o, CFG)).toMatch(/^Domicilio \$\s?3\.000$/);
    expect(decodeURIComponent(waLinkPersonal(o, CFG).split('text=')[1])).toMatch(/Domicilio \$\s?3\.000\n\*TOTAL \$\s?11\.000\*/);
  });
  it('con la tirilla apagada no se añade nada', () => {
    const c = { ...CFG, domicilioCostoTickets: { tirilla: false } };
    expect(decodeURIComponent(waLink(pedido(), c).split('text=')[1])).not.toMatch(/costo/);
    expect(textoDomicilio(pedido({ destino: 'Mesa 3' }), CFG)).toBe('');
  });
});

describe('costo de domicilio · cuerpo de Ajustes', () => {
  it('configBody lleva el costo como entero, el modo válido y los tres tiques', () => {
    const b = configBody({ mesas: 4, domicilioCosto: '3500.4', domicilioCostoModo: 'raro', domicilioCostoTickets: { mesera: false } });
    expect(b.domicilioCosto).toBe(3500);
    expect(b.domicilioCostoModo).toBe('informativo');
    expect(b.domicilioCostoTickets).toEqual({ preticket: true, mesera: false, tirilla: true });
    expect(configBody({ mesas: 4, domicilioCosto: '', domicilioCostoModo: 'sumar' })).toMatchObject({ domicilioCosto: 0, domicilioCostoModo: 'sumar' });
    expect(configBody({ mesas: 4, domicilioCosto: -9 }).domicilioCosto).toBe(0);
  });
});
