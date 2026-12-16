// Carrusel de promociones y combos con multimedia: cambia solo cada 10 s. Si las promociones están apagadas
// (o no hay nada que mostrar) no pinta absolutamente nada.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import Medio from './Medio.jsx';
import { pesos } from '../cliente/formato.js';
import { comboAgotado, estaDisponible } from '../cliente/menu.js';

export const INTERVALO_CARRUSEL = 10000;

/**
 * Qué hacer al tocar una diapositiva: agregar el combo, abrir el plato de la promoción o bajar al menú.
 * Si el combo o el plato de la promoción está agotado devuelve `{tipo:'agotado', nombre}` (no se abre nada).
 * @param {{tipo:string,id:number,nombre:string,precio?:number|null,platoId?:number|null}} item
 * @param {{combos?:any[], platos?:any[]}} ctx
 */
export function accionCarrusel(item, { combos = [], platos = [] } = {}) {
  if (!estaDisponible(item)) return { tipo: 'agotado', nombre: item.nombre };
  if (item.tipo === 'combo') {
    const combo = combos.find(c => c.id === item.id) || { id: item.id, nombre: item.nombre, precio: item.precio || 0, componentes: [] };
    return comboAgotado(combo, platos) ? { tipo: 'agotado', nombre: combo.nombre } : { tipo: 'combo', combo };
  }
  const plato = item.platoId ? platos.find(p => p.id === item.platoId) : null;
  if (plato && !estaDisponible(plato)) return { tipo: 'agotado', nombre: plato.nombre };
  return plato ? { tipo: 'plato', plato } : { tipo: 'menu' };
}

/** @param {{ onElegir: (item:any)=>void, compacto?: boolean }} p */
export default function PromoCarrusel({ onElegir, compacto = false }) {
  const [items, setItems] = useState(/** @type {any[]} */ ([]));
  const [i, setI] = useState(0);

  useEffect(() => {
    let vivo = true;
    api.get('/api/public/carrusel')
      .then(r => { if (vivo) setItems(r?.activo && Array.isArray(r.items) ? r.items : []); })
      .catch(() => {});
    return () => { vivo = false; };
  }, []);

  useEffect(() => {
    if (items.length < 2) return undefined;
    const t = setInterval(() => setI(n => (n + 1) % items.length), INTERVALO_CARRUSEL);
    return () => clearInterval(t);
  }, [items.length]);

  if (!items.length) return null;
  const it = items[i % items.length];
  return (
    <div className={'pcar' + (compacto ? ' compacto' : '')} role="region" aria-label="Promociones">
      <button type="button" className={'pcar-s' + (estaDisponible(it) ? '' : ' agotado')} onClick={() => onElegir(it)} aria-label={`Pedir ${it.nombre}`}>
        <Medio key={`${it.tipo}-${it.id}`} src={it.mediaUrl} tipo={it.mediaTipo} alt={it.nombre} className="pcar-m" />
        <span className="pcar-t">
          <b>{it.nombre}</b>
          {!estaDisponible(it) && <span className="bd of">Agotado</span>}
          <small>{it.etiqueta}{it.precio != null && <> · {pesos(it.precio)}</>}</small>
          <small className="pcar-cta">{it.tipo === 'combo' ? 'Toca para pedirlo' : 'Toca para aprovecharla'}</small>
        </span>
      </button>
      {items.length > 1 && (
        <div className="pcar-d">
          {items.map((x, j) => (
            <button type="button" key={`${x.tipo}-${x.id}`} className={j === i % items.length ? 'on' : ''} aria-label={`Ver ${x.nombre}`} onClick={() => setI(j)} />
          ))}
        </div>
      )}
    </div>
  );
}
