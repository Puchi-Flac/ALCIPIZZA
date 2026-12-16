// Menú por categorías (menu() original). Reutilizable por la mesera: <MenuPlatos platos={...} onElegir={p => ...} />
import Medio from './Medio.jsx';
import { useState } from 'react';
import { pesos } from '../cliente/formato.js';
import { esBebida } from '../cliente/carrito.js';
import { categoriasMenu, estaDisponible } from '../cliente/menu.js';
import TarjetaTipoBebida from './TarjetaTipoBebida.jsx';

/**
 * @param {{ platos: import('../cliente/carrito.js').Plato[], onElegir: (p: import('../cliente/carrito.js').Plato) => void }} p
 */
export default function MenuPlatos({ platos, onElegir }) {
  const [cat, setCat] = useState('Todo');
  const cats = categoriasMenu(platos);
  const lista = platos.filter(p => cat === 'Todo' || p.categoria === cat);
  return (
    <>
      <div className="row" style={{ marginBottom: '1rem' }}>
        {cats.map(c => <button key={c} className={'chip ct' + (c === cat ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="grid">
        {lista.length ? lista.map(p => {
          const b = esBebida(p.categoria);
          if (b) return <TarjetaTipoBebida key={p.id} plato={p} onElegir={onElegir} />;
          const ag = !estaDisponible(p);
          return (
            <div className={'card' + (ag ? ' agotado' : '')} key={p.id}>
              {p.imagenUrl ? <Medio className="pim" src={p.imagenUrl} tipo={p.imagenTipo} alt={p.nombre} /> : <div className="em">{p.emoji}</div>}
              <h3>{p.nombre}</h3>
              {ag && <span className="bd of">Agotado</span>}
              {p.promocion && <span className="bd on">{p.promocion.nombre}</span>}
              <div className="pills">{p.variantes.map(v => (
                <span key={v.id} className="pl">{v.nombre}
                  {v.precioPromo != null && <> · <s>{pesos(v.precio)}</s> <b>{pesos(v.precioPromo)}</b></>}
                </span>
              ))}</div>
              {!b && <><p className="lv">Lleva</p><div className="pills">{p.ingredientes.map(k => <span key={k} className="pl ig2">{k}</span>)}</div></>}
              {!b && p.salsas?.length > 0 && <><p className="lv">Salsas</p><div className="pills">{p.salsas.map(k => <span key={k} className="pl">{k}</span>)}</div></>}
              <p className="pr">desde {pesos(Math.min(...p.variantes.map(v => v.precioPromo ?? v.precio)))}</p>
              <button className="btn s" disabled={ag} onClick={() => onElegir(p)}>{ag ? 'Agotado' : 'Elegir y personalizar'}</button>
            </div>
          );
        }) : <div className="card">No hay platos en esta categoría.</div>}
      </div>
    </>
  );
}
