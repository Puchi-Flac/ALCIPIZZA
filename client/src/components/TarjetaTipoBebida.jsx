// Tarjeta de un tipo de bebida (Quatro, Coca-Cola, Sprite…) para la portada: foto/GIF/video del tipo y "desde" el tamaño más barato.
// Al tocarla se abre la ventana para elegir tamaño y cantidad. Sirve al cliente y a la mesera.
import Medio from './Medio.jsx';
import { pesos } from '../cliente/formato.js';
import { estaDisponible } from '../cliente/menu.js';

/** @param {{ plato:any, onElegir:(p:any)=>void }} p  plato de categoría Bebidas; `tipoBebida` = {id, nombre, mediaUrl, mediaTipo} */
export default function TarjetaTipoBebida({ plato: p, onElegir }) {
  const t = p.tipoBebida;
  const src = t?.mediaUrl || p.imagenUrl;
  const tipo = t?.mediaUrl ? t.mediaTipo : p.imagenTipo;
  const nombre = t?.nombre || p.nombre;
  const ag = !estaDisponible(p); // un solo plato con varios tamaños: agotado entero
  const desde = Math.min(...p.variantes.map(v => v.precioPromo ?? v.precio));
  return (
    <div className={'card tipo-bebida' + (ag ? ' agotado' : '')}>
      {src ? <Medio className="pim" src={src} tipo={tipo} alt={nombre} /> : <div className="em">{p.emoji || '🥤'}</div>}
      <h3>{nombre}</h3>
      {ag && <span className="bd of">Agotado</span>}
      {p.promocion && <span className="bd on">{p.promocion.nombre}</span>}
      <p className="pr">desde {pesos(desde)}</p>
      <button className="btn s" disabled={ag} onClick={() => onElegir(p)}>{ag ? 'Agotado' : 'Elegir tamaño'}</button>
    </div>
  );
}
