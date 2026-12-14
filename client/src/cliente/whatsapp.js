// Enlace de WhatsApp con el texto del pedido (waLink original, adaptado al Pedido de la API).
import { conCantidad, textoPagadoCon, fechaCorta, textoComboDetalle, textoPizza, pesos, subtotalItem } from './formato.js';
import { lineaSalsasQuitadas } from './menu.js';
import { textoDomicilio } from './domicilio.js';

/**
 * @param {any} o Pedido de la API
 * @param {{ n:string, tel:string }} cfg
 * @returns {string}
 */
export function waLink(o, cfg) {
  const mp = o.metodoPago?.nombre || '';
  const t = [
    `*${cfg.n}* · Pedido #${o.id}`,
    fechaCorta(o.creadoEn),
    `${o.destino}${o.cliente ? ' · ' + o.cliente : ''}${o.telefono ? ' · Tel ' + o.telefono : ''}${o.direccion ? ' · ' + o.direccion : ''}`,
    '',
    ...o.items.map(c => `• ${conCantidad(c, c.nombre)} (${c.variante}) ${pesos(subtotalItem(c))}`
      + (textoPizza(c) ? ' · ' + textoPizza(c) : '')
    + (c.componentes?.length ? ' · lleva: ' + textoComboDetalle(c.componentes) : '')
      + (c.sin?.length ? ' · sin ' + c.sin.join(', ') : '')
      + (c.salsasQuitadas?.length ? ' · ' + lineaSalsasQuitadas(c.salsasQuitadas) : '')
      + (c.salsas?.length ? ' · salsas: ' + c.salsas.join(', ') : '')
      + (c.extras?.length ? ' · + ' + c.extras.map(e => e.nombre).join(', ') : '')
      + (c.nota ? ' · "' + c.nota + '"' : '')),
    '',
    ...(textoDomicilio(o, cfg) ? [textoDomicilio(o, cfg)] : []),
    `*TOTAL ${pesos(o.total)}*`,
    o.pagoEstado === 'pagado' ? 'Pagado con ' + textoPagadoCon(o) : 'Pago pendiente' + (mp ? ' (' + mp + ')' : ''),
    o.mesera ? 'Mesera: ' + o.mesera.nombre : 'Compra web',
  ];
  return `https://wa.me/57${cfg.tel}?text=${encodeURIComponent(t.join('\n'))}`;
}
