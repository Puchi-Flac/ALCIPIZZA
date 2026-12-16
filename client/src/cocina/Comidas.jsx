import { useState } from 'react';
import Medio from '../components/Medio.jsx';
import { api } from '../api.js';
import { useCarga } from './hooks.js';
import { money } from './util.js';
import { soloBebidas, soloPlatos } from './bebidas.js';
import FichasBebida from './FichasBebida.jsx';
import { pillIngrediente, platoABody, esPizza } from './platos.js';
import { TamanosPizza, PreparacionesPizza } from './PizzaEditores.jsx';
import { exito, toastError } from './toast.js';
import PlatoModal from './PlatoModal.jsx';
import Extras from './Extras.jsx';
import { textoEliminar } from './util.js';
import InterruptorDisponible from './InterruptorDisponible.jsx';
import { estaDisponible } from '../cliente/menu.js';

/** Lista de platos (las bebidas van en su pestaña). */
function Platos({ platos, onEditar, onBorrar, onActivar, onDisponible, onTamanos, onCombinaciones }) {
  return (
    <>
      <h2>Comidas</h2>
      <div className="row" style={{ margin: '.5rem 0' }}>
        <button className="btn s y" onClick={onTamanos}>🍕 Tamaños de pizza</button>
        <button className="btn s y" onClick={onCombinaciones}>+ Combinaciones</button>
      </div>
      <div className="card scr" style={{ margin: '1rem 0' }}>
        <table>
          <tbody>
            {platos.map(p => (
              <tr key={p.id}>
                <td>
                  {p.imagenUrl ? <Medio className="pim2" style={{ width: 44, height: 44, verticalAlign: 'middle' }} src={p.imagenUrl} tipo={p.imagenTipo} alt="" /> : p.emoji}{' '}
                  <b>{p.nombre}</b> <span className="bd">{p.categoria}</span>
                  {p.activo === false && <> <span className="bd">{esPizza(p.categoria) ? 'Inactiva' : 'Inactivo'}</span></>}
                  <div className="pills">{(p.variantes ?? []).map(v => <span key={v.id ?? v.nombre} className="pl">{v.nombre} {money(v.precio)}</span>)}</div>
                  <div className="pills">{(p.ingredientes ?? []).map(g => <span key={g.insumoId ?? g.nombre} className="pl ig2">{pillIngrediente(g)}</span>)}</div>
                  <div className="pills">{(p.salsas ?? []).map(k => { const n = typeof k === 'string' ? k : k.nombre; return <span key={typeof k === 'string' ? k : k.insumoId} className="pl">🥫 {n}</span>; })}</div>
                </td>
                <td>
                  <InterruptorDisponible plato={p} onCambiar={onDisponible} />{' '}
                  {p.activo === false && esPizza(p.categoria) && <><button className="btn s" aria-label={`Activar ${p.nombre}`} onClick={() => onActivar(p)}>Activar</button>{' '}</>}
                  <button className="btn s y" onClick={() => onEditar(p)}>Editar</button>{' '}
                  <button className="btn s" onClick={() => onBorrar(p)}>Eliminar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="btn" onClick={() => onEditar(null)}>+ Nuevo plato</button>
    </>
  );
}

/** Pestaña Comidas: Platos · Bebidas · Extras. */
export default function Comidas() {
  const [ct, setCt] = useState('p');
  const [editando, setEditando] = useState(/** @type {undefined|null|any} */ (undefined));
  const pl = useCarga('/api/admin/platos', /** @type {any[]} */ ([]));
  const ex = useCarga('/api/admin/extras', /** @type {any[]} */ ([]));
  const ins = useCarga('/api/insumos', /** @type {any[]} */ ([]));
  const tm = useCarga('/api/pizza-tamanos', /** @type {any[]} */ ([]));
  const [editor, setEditor] = useState(/** @type {null|'tamanos'|'combinaciones'} */ (null));
  const recargar = () => { pl.recargar(); ex.recargar(); };

  async function borrar(p) {
    if (!confirm(textoEliminar('este plato'))) return;
    try { await api.del(`/api/admin/platos/${p.id}`); exito('Plato eliminado'); } catch (e) { toastError(e); }
    pl.recargar();
  }

  /** Disponible / Agotado al instante: se ve el cambio antes de la respuesta y se revierte si falla. */
  async function alternarDisponible(p) {
    const nuevo = !estaDisponible(p);
    const poner = v => pl.setData(l => l.map(x => (x.id === p.id ? { ...x, disponible: v } : x)));
    poner(nuevo);
    try {
      const r = await api.put(`/api/admin/platos/${p.id}/disponible`, { disponible: nuevo });
      if (r && typeof r.disponible === 'boolean') poner(r.disponible);
      exito(nuevo ? `${p.nombre}: disponible` : `${p.nombre}: agotado`);
    } catch (e) { poner(!nuevo); toastError(e); }
  }

  async function activar(p) {
    try { await api.put(`/api/admin/platos/${p.id}`, { ...platoABody(p, (p.extras ?? []).map(e => e.id ?? e)), activo: true }); exito(`${p.nombre} activada`); } catch (e) { toastError(e); }
    pl.recargar();
  }

  return (
    <>
      <div className="row" style={{ marginBottom: '1rem' }}>
        <button className={`btn s ${ct === 'p' ? 'y' : ''}`} onClick={() => setCt('p')}>Platos</button>
        <button className={`btn s ${ct === 'b' ? 'y' : ''}`} onClick={() => setCt('b')}>Bebidas</button>
        <button className={`btn s ${ct === 'x' ? 'y' : ''}`} onClick={() => setCt('x')}>Extras</button>
      </div>
      {ct === 'x' && <Extras extras={ex.data} platos={pl.data} insumos={ins.data} recargar={recargar} />}
      {ct === 'b' && <FichasBebida fichas={soloBebidas(pl.data)} recargar={pl.recargar} onDisponible={alternarDisponible} />}
      {ct === 'p' && <Platos platos={soloPlatos(pl.data)} onEditar={setEditando} onBorrar={borrar} onActivar={activar} onDisponible={alternarDisponible}
        onTamanos={() => setEditor('tamanos')} onCombinaciones={() => setEditor('combinaciones')} />}
      {editor === 'tamanos' && <TamanosPizza onCambio={() => { tm.recargar(); pl.recargar(); }} onCerrar={() => setEditor(null)} />}
      {editor === 'combinaciones' && <PreparacionesPizza onCerrar={() => setEditor(null)} />}
      {editando !== undefined && (
        <PlatoModal plato={editando} platos={pl.data} extras={ex.data} insumos={ins.data} tamanos={tm.data}
          onCerrar={() => setEditando(undefined)} onGuardado={() => { setEditando(undefined); pl.recargar(); }} />
      )}
    </>
  );
}
