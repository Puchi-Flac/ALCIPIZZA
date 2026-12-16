// Ventana para personalizar un combo: por cada plato, "¿Qué lleva?", salsas y comentario, más la cantidad del combo.
// Uso: <PersonalizarCombo combo={c} onAgregar={item => ...} onCerrar={() => ...} />  (item = itemDeCombo(...))
import { useState } from 'react';
import Modal from './Modal.jsx';
import Contador from './Contador.jsx';
import Medio from './Medio.jsx';
import { pesos } from '../cliente/formato.js';
import { itemDeCombo } from '../cliente/carrito.js';
import { comboAgotado } from '../cliente/menu.js';

const alterna = (lista, k) => (lista.includes(k) ? lista.filter(x => x !== k) : [...lista, k]);

/** @param {{ combo:any, platos?:any[], onAgregar:(item:any)=>void, onCerrar:()=>void }} p  `platos`: el menú, para saber si alguno está agotado */
export default function PersonalizarCombo({ combo, platos = [], onAgregar, onCerrar }) {
  const comps = combo.componentes || [];
  const ag = comboAgotado(combo, platos);
  // Por componente: lo que quita, las salsas encendidas (todas al empezar) y su comentario.
  const [sel, setSel] = useState(() => comps.map(c => ({ sin: [], salsas: [...(c.salsas || [])], nota: '' })));
  const [cantidad, setCantidad] = useState(1);
  const cambia = (i, parte) => setSel(s => s.map((x, j) => (j === i ? { ...x, ...parte } : x)));

  const agregar = () => onAgregar(itemDeCombo({
    ...combo,
    componentes: comps.map((c, i) => ({
      ...c, sin: sel[i].sin, salsas: sel[i].salsas, nota: sel[i].nota.trim(),
      salsasQuitadas: (c.salsas || []).filter(s => !sel[i].salsas.includes(s)),
    })),
  }, cantidad));

  return (
    <Modal>
      <div className="card" role="dialog" aria-label={`Personalizar ${combo.nombre}`} style={{ maxWidth: 480, width: '92%', maxHeight: '92vh', overflow: 'auto' }}>
        {combo.mediaUrl && <Medio className="pim" style={{ height: 160 }} src={combo.mediaUrl} tipo={combo.mediaTipo} alt={combo.nombre} />}
        <h2>🎁 {combo.nombre}</h2>
        <p className="pr">{pesos(combo.precio)}</p>
        {ag && <span className="bd of">Agotado</span>}
        {comps.map((c, i) => (
          <fieldset className="pcomp" key={`${c.platoId}-${c.varianteId}-${i}`}>
            <legend>{c.cantidad}× {c.nombre}{c.variante ? ` (${c.variante})` : ''}</legend>
            {c.ingredientes?.length > 0 && <>
              <label>¿Qué lleva? <small>(toca lo que quieras quitar)</small></label>
              <div className="row">
                {c.ingredientes.map(k => (
                  <button key={k} type="button" className={'chip ig' + (sel[i].sin.includes(k) ? ' off' : '')} aria-pressed={!sel[i].sin.includes(k)}
                    onClick={() => cambia(i, { sin: alterna(sel[i].sin, k) })}>{k}</button>
                ))}
              </div>
            </>}
            {c.salsas?.length > 0 && <>
              <label>Salsas <small>(ya vienen encendidas)</small></label>
              <div className="row">
                {c.salsas.map(k => (
                  <button key={k} type="button" className={'chip sa' + (sel[i].salsas.includes(k) ? ' on' : '')} aria-pressed={sel[i].salsas.includes(k)}
                    onClick={() => cambia(i, { salsas: alterna(sel[i].salsas, k) })}>{k}</button>
                ))}
              </div>
            </>}
            <input aria-label={`Comentario para ${c.nombre}`} placeholder="Comentario (ej: bien asada)" maxLength={300} style={{ marginTop: '.6rem' }}
              value={sel[i].nota} onChange={e => cambia(i, { nota: e.target.value })} />
          </fieldset>
        ))}
        <Contador valor={cantidad} onCambiar={setCantidad} etiqueta="Cantidad de combos" />
        <div className="row" style={{ marginTop: '.8rem' }}>
          <button className="btn" disabled={ag} onClick={agregar}>Agregar combo</button>
          <button className="btn s" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </Modal>
  );
}
