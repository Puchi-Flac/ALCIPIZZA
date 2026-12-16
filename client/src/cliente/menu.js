// Funciones puras del menú compartidas por el cliente y la mesera.
import { esBebida } from './carrito.js';

/**
 * Categorías para los chips de la portada: "Todo" primero, las comidas en el orden en que llegan
 * (ya vienen por `orden`) y las bebidas siempre de última.
 * @param {{categoria:string}[]} platos
 */
export function categoriasMenu(platos) {
  const cats = [...new Set(platos.map(p => p.categoria))];
  return ['Todo', ...cats.filter(c => !esBebida(c)), ...cats.filter(c => esBebida(c))];
}

/** Salsas que ofrece el plato y el cliente apagó. @param {{salsas?:string[]}} plato @param {string[]} [elegidas] */
export const salsasQuitadas = (plato, elegidas = []) => (plato?.salsas || []).filter(s => !elegidas.includes(s));

/** Línea de ticket para las salsas quitadas: "Sin Salsa Rosada, Salsa BBQ." @param {string[]} [quitadas] */
export const lineaSalsasQuitadas = quitadas => (quitadas?.length ? `Sin ${quitadas.join(', ')}.` : '');

/** ¿Se puede pedir? Un plato o bebida sin el campo `disponible` cuenta como disponible. @param {{disponible?:boolean}|null|undefined} p */
export const estaDisponible = p => p?.disponible !== false;

/**
 * ¿El combo está agotado? Lo está si él mismo, o alguno de sus platos (según el componente o el menú), está agotado.
 * @param {{disponible?:boolean, componentes?:{platoId?:number, disponible?:boolean}[]}} combo @param {{id:number, disponible?:boolean}[]} [platos]
 */
export const comboAgotado = (combo, platos = []) => !estaDisponible(combo)
  || (combo?.componentes || []).some(c => !estaDisponible(c) || !estaDisponible(platos.find(p => p.id === c.platoId)));
