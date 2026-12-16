// Menú y personalización del plato para la mesera (menu() y pick() de la app original).
import Medio from '../components/Medio.jsx';
import { useState } from 'react';
import { esBebida, itemDesdeSeleccion } from './carrito.js';
import { Modal } from './componentes.jsx';
import { pesos } from './formato.js';
import { categoriasMenu, estaDisponible } from '../cliente/menu.js';
import Contador from '../components/Contador.jsx';
import TarjetaTipoBebida from '../components/TarjetaTipoBebida.jsx';
import PizzaOpciones, { usePizza } from '../components/PizzaOpciones.jsx';
import { PIZZAS_VACIAS } from '../cliente/pizza.js';

/** @typedef {import('./carrito.js').Plato} Plato */

/** @param {{ platos:Plato[], onElegir:(p:Plato)=>void }} p */
export function Menu({ platos, onElegir }) {
  const [cat, setCat] = useState('Todo');
  const cats = categoriasMenu(platos);
  const vis = platos.filter(p => cat === 'Todo' || p.categoria === cat);
  return (
    <>
      <div className="row" style={{ marginBottom: '1rem' }}>
        {cats.map(c => <button key={c} className={'chip ct' + (c === cat ? ' on' : '')} onClick={() => setCat(c)}>{c}</button>)}
      </div>
      <div className="grid">
        {vis.map(p => esBebida(p) ? <TarjetaTipoBebida key={p.id} plato={p} onElegir={onElegir} /> : (
          <div className={'card' + (estaDisponible(p) ? '' : ' agotado')} key={p.id}>
            {p.imagenUrl ? <Medio className="pim" src={p.imagenUrl} tipo={p.imagenTipo} alt={p.nombre} /> : <div className="em">{p.emoji}</div>}
            <h3>{p.nombre}</h3>
            {!estaDisponible(p) && <span className="bd of">Agotado</span>}
            <div className="pills">{p.variantes.map(v => <span className="pl" key={v.id}>{v.nombre}</span>)}</div>
            {!esBebida(p) && <>
              <p className="lv">Lleva</p>
              <div className="pills">{p.ingredientes.map(k => <span className="pl ig2" key={k}>{k}</span>)}</div>
            </>}
            {p.salsas?.length && !esBebida(p) ? <>
              <p className="lv">Salsas</p>
              <div className="pills">{p.salsas.map(k => <span className="pl" key={k}>{k}</span>)}</div>
            </> : null}
            <p className="pr">desde {pesos(Math.min(...p.variantes.map(v => v.precio)))}</p>
            <button className="btn s" disabled={!estaDisponible(p)} onClick={() => onElegir(p)}>{estaDisponible(p) ? 'Elegir y personalizar' : 'Agotado'}</button>
          </div>
        ))}
        {!vis.length && <div className="card">No hay platos en esta categoría.</div>}
      </div>
    </>
  );
}

const alternar = (lista, v) => lista.includes(v) ? lista.filter(x => x !== v) : [...lista, v];

/**
 * Modal de personalización. Los extras del mismo grupo son excluyentes (xtog() original).
 * @param {{ plato:Plato, onAgregar:(item:import('./carrito.js').ItemCarrito)=>void, onCerrar:()=>void }} p
 */
export function Personalizar({ plato: p, onAgregar, onCerrar, pizzas = PIZZAS_VACIAS }) {
  const b = esBebida(p);
  const pz = usePizza(p, pizzas);
  const puede = pz.completo && estaDisponible(p);
  const [varianteId, setVariante] = useState(p.variantes[0]?.id);
  const [extras, setExtras] = useState(/** @type {number[]} */ ([]));
  const [sin, setSin] = useState(/** @type {string[]} */ ([]));
  const [salsas, setSalsas] = useState(/** @type {string[]} */ ([...(p.salsas || [])]));
  const [nota, setNota] = useState('');
  const [cantidad, setCantidad] = useState(1);

  const tocarExtra = x => {
    if (extras.includes(x.id)) return setExtras(extras.filter(id => id !== x.id));
    const mismoGrupo = x.grupo ? p.extras.filter(e => e.grupo === x.grupo).map(e => e.id) : [];
    setExtras([...extras.filter(id => !mismoGrupo.includes(id)), x.id]);
  };
  const agregar = todo => onAgregar(itemDesdeSeleccion(p, {
    varianteId, extras, sin: sin.filter(k => pz.ingredientes.includes(k)), salsas: pz.esPizza ? [] : salsas, nota, cantidad,
    preparacion: pz.prep, sabores: pz.sabores,
  }, todo));
  const porciones = v => (pz.esPizza ? pizzas.tamanos.find(t => t.id === v.pizzaTamanoId)?.porciones : null);

  return (
    <Modal etiqueta={p.nombre}>
      <div className="card" style={{ maxWidth: 440, width: '92%', maxHeight: '92vh', overflow: 'auto' }}>
        {(p.tipoBebida?.mediaUrl || p.imagenUrl) && <Medio className="pim" style={{ height: 200 }} src={p.tipoBebida?.mediaUrl || p.imagenUrl} tipo={p.tipoBebida?.mediaUrl ? p.tipoBebida.mediaTipo : p.imagenTipo} alt={p.tipoBebida?.nombre || p.nombre} />}
        <h2>{p.emoji} {p.tipoBebida?.nombre || p.nombre}</h2>
        {!estaDisponible(p) && <span className="bd of">Agotado</span>}
        <label>{b ? 'Tamaño' : 'Tamaño / tipo'}</label>
        <div className="row">
          {p.variantes.map(v => (
            <button key={v.id} className={'chip vr' + (v.id === varianteId ? ' on' : '')} onClick={() => setVariante(v.id)}>{v.nombre} · {pesos(v.precio)}{porciones(v) ? ` · ${porciones(v)} porciones` : ''}</button>
          ))}
        </div>
        <PizzaOpciones pz={pz} pizzas={pizzas} plato={p} />
        {p.extras?.length ? <>
          <label>Extras <small>(con costo adicional)</small></label>
          <div className="row">
            {p.extras.map(x => (
              <button key={x.id} className={'chip px' + (extras.includes(x.id) ? ' on' : '')} data-g={x.grupo || ''} onClick={() => tocarExtra(x)}>{x.nombre} · +{pesos(x.precio)}</button>
            ))}
          </div>
        </> : null}
        {!b && <>
          <label>{pz.esPizza ? '¿Qué lleva?' : 'Toca lo que quieras quitar'} <small>(no cuesta nada)</small></label>
          <div className="row">
            {pz.ingredientes.map(k => <button key={k} className={'chip ig' + (sin.includes(k) ? ' off' : '')} onClick={() => setSin(alternar(sin, k))}>{k}</button>)}
          </div>
        </>}
        {p.salsas?.length && !b && !pz.esPizza ? <>
          <label>Salsas <small>(las de este plato ya vienen encendidas)</small></label>
          <div className="row">
            {p.salsas.map(k => <button key={k} className={'chip sa' + (salsas.includes(k) ? ' on' : '')} onClick={() => setSalsas(alternar(salsas, k))}>{k}</button>)}
          </div>
        </> : null}
        <input placeholder="Nota (ej: bien asada)" style={{ marginTop: '.8rem' }} value={nota} onChange={e => setNota(e.target.value)} />
        <Contador valor={cantidad} onCambiar={setCantidad} />
        <div className="row" style={{ marginTop: '.8rem' }}>
          <button className="btn" disabled={!puede} onClick={() => agregar(false)}>Agregar</button>
          {!b && <button className="btn y" disabled={!puede} onClick={() => agregar(true)}>Pedir con todo</button>}
          <button className="btn s" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </Modal>
  );
}
