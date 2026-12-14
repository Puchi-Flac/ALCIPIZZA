// Domicilio mínimo: "a partir de $X". 0 o vacío = sin mínimo.
import { pesos } from './formato.js';

/** @param {any} v */
export const minimoDomicilio = v => Math.max(0, Math.round(Number(v) || 0));

/** ¿El subtotal no alcanza el mínimo? @param {number} subtotal @param {any} minimo */
export const faltaMinimo = (subtotal, minimo) => { const m = minimoDomicilio(minimo); return m > 0 && subtotal < m; };

/** Texto del aviso, o '' si no hay mínimo. @param {any} minimo */
export const textoMinimo = minimo => (minimoDomicilio(minimo) > 0 ? `Domicilios a partir de ${pesos(minimoDomicilio(minimo))}` : '');

// Costo del domicilio: lo configura la cocina en Ajustes. Modo "informativo" = solo un aviso en los tiques;
// modo "sumar" = el servidor lo suma al total y lo guarda en el pedido (`costoDomicilio`).
export const COSTO_DOMICILIO_INICIAL = 3000;
export const MODOS_COSTO = /** @type {const} */ (['informativo', 'sumar']);
/** Tiques que pueden mostrar el costo: pre-ticket del cliente, tique de la mesera y tirilla (impresa, PDF y WhatsApp). */
export const TIQUES_COSTO = /** @type {const} */ (['preticket', 'mesera', 'tirilla']);

/** Costo en pesos (entero >= 0); sin configurar = $3.000. @param {any} v */
export const costoDomicilio = v => (v === undefined || v === null || v === '' ? COSTO_DOMICILIO_INICIAL : Math.max(0, Math.round(Number(v) || 0)));

/**
 * Ajustes del costo de domicilio con sus valores por defecto.
 * @param {any} c config (pública o de Ajustes)
 * @returns {{ costo:number, modo:'informativo'|'sumar', tickets:{preticket:boolean, mesera:boolean, tirilla:boolean} }}
 */
export function ajustesCostoDomicilio(c) {
  const t = c?.domicilioCostoTickets || {};
  return {
    costo: costoDomicilio(c?.domicilioCosto),
    modo: c?.domicilioCostoModo === 'sumar' ? 'sumar' : 'informativo',
    tickets: { preticket: t.preticket !== false, mesera: t.mesera !== false, tirilla: t.tirilla !== false },
  };
}

/** ¿El destino es un domicilio? @param {any} destino */
export const esDomicilio = destino => String(destino ?? '').trim().toLowerCase() === 'domicilio';

/** Texto de la nota informativa. @param {number} costo */
export const textoCostoInformativo = costo => `El domicilio tiene un costo de ${pesos(costo)}`;

/**
 * Qué mostrar del costo de domicilio en un tique, o null si nada.
 * - Con costo ya aplicado al pedido (`costoDomicilio` > 0): línea "Domicilio $X" en cualquier tique, porque el total lo incluye.
 * - Si no y el modo es informativo: nota, solo en los tiques activados.
 * @param {{ destino?:string, costoDomicilio?:number }|null|undefined} pedido pedido guardado o cotización (con `destino`)
 * @param {any} config
 * @param {'preticket'|'mesera'|'tirilla'} tique
 * @returns {{ tipo:'linea', texto:'Domicilio', monto:number }|{ tipo:'nota', texto:string, monto:number }|null}
 */
export function lineaDomicilio(pedido, config, tique) {
  const aplicado = Math.max(0, Math.round(Number(pedido?.costoDomicilio) || 0));
  if (aplicado > 0) return { tipo: 'linea', texto: 'Domicilio', monto: aplicado };
  if (!esDomicilio(pedido?.destino)) return null;
  const a = ajustesCostoDomicilio(config);
  if (a.modo === 'informativo' && a.costo > 0 && a.tickets[tique]) return { tipo: 'nota', texto: textoCostoInformativo(a.costo), monto: a.costo };
  return null;
}

/** Línea de texto plano para PDF y WhatsApp, o ''. @param {any} pedido @param {any} config */
export function textoDomicilio(pedido, config) {
  const l = lineaDomicilio(pedido, config, 'tirilla');
  return !l ? '' : l.tipo === 'linea' ? `${l.texto} ${pesos(l.monto)}` : l.texto;
}

/** Costo que el servidor sumará al total de un pedido a este destino (0 si no es domicilio o el modo es informativo). @param {any} destino @param {any} config */
export function costoAplicable(destino, config) {
  const a = ajustesCostoDomicilio(config);
  return a.modo === 'sumar' && esDomicilio(destino) ? a.costo : 0;
}
