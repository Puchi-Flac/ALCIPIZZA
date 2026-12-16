import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { useCarga } from './hooks.js';
import Modal from '../components/Modal.jsx';
import Medio from '../components/Medio.jsx';
import CampoMedia from './CampoMedia.jsx';
import { filasDeFicha, filasPropuestas, productosLibres, validarFicha } from './bebidas.js';
import { money, textoEliminar } from './util.js';
import { aviso, exito, toastError } from './toast.js';
import InterruptorDisponible from './InterruptorDisponible.jsx';

/**
 * Ficha de venta de un tipo de bebida: elegir el tipo y poner el precio de cada tamaño del inventario.
 * @param {{ plato: any|null, tipos: any[], onCerrar: () => void, onGuardado: () => void }} p
 */
function FichaModal({ plato, tipos, onCerrar, onGuardado }) {
  const [tipoId, setTipoId] = useState(plato?.tipoBebidaId ? String(plato.tipoBebidaId) : '');
  const [productos, setProductos] = useState(/** @type {any[]} */ ([]));
  const [filas, setFilas] = useState(/** @type {any[]} */ ([]));
  const [media, setMedia] = useState(/** @type {string|null|undefined} */ (undefined));
  const tipo = tipos.find(t => String(t.id) === tipoId) ?? null;

  useEffect(() => {
    if (!tipoId) { setProductos([]); setFilas([]); return undefined; }
    let vivo = true;
    api.get(`/api/tipos-bebida/${tipoId}/productos`).then(p => {
      if (!vivo) return;
      setProductos(p);
      // Ficha existente del mismo tipo: sus tamaños; ficha nueva (o tipo distinto): lo propuesto desde el inventario.
      setFilas(plato && String(plato.tipoBebidaId) === tipoId ? filasDeFicha(plato, p) : filasPropuestas(p));
    }).catch(toastError);
    return () => { vivo = false; };
  }, [tipoId, plato]);

  const cambiar = (i, k, v) => setFilas(s => s.map((f, j) => (j === i ? { ...f, [k]: v } : f)));
  const libres = productosLibres(productos, filas, plato);
  const agregar = id => {
    const x = productos.find(p => String(p.insumoId) === id);
    if (x) setFilas(s => [...s, { insumoId: x.insumoId, producto: x.nombre, nombre: x.tamano || '', precio: '' }]);
  };

  async function guardar() {
    const r = validarFicha({ tipo, filas, plato });
    if ('error' in r) return aviso(r.error);
    try {
      if (media !== undefined) await api.put(`/api/tipos-bebida/${tipo.id}`, { media });
      if (plato) await api.put(`/api/admin/platos/${plato.id}`, r.body);
      else await api.post('/api/admin/platos', r.body);
      exito(plato ? 'Bebida actualizada' : 'Bebida creada');
      onGuardado();
    } catch (e) { toastError(e); }
  }

  return (
    <Modal>
      <div className="card" role="dialog" aria-label={plato ? 'Editar bebida' : 'Nueva bebida'} style={{ maxWidth: 560, width: '92%', maxHeight: '92vh', overflow: 'auto' }}>
        <h2>{plato ? 'Editar' : 'Nueva'} bebida</h2>
        <label>Elegir el tipo de bebida
          <select aria-label="Tipo de bebida" value={tipoId} disabled={!!plato?.tipoBebidaId} onChange={e => setTipoId(e.target.value)}>
            <option value="">Elegir…</option>
            {tipos.map(t => <option key={t.id} value={String(t.id)}>{t.nombre}</option>)}
          </select>
        </label>
        {tipo && (
          <>
            <label>Tamaños y precios <small>(se descuenta 1 unidad del inventario por cada venta)</small></label>
            {filas.length === 0 && <p className="sm">Este tipo no tiene productos en el inventario: ingrésalos primero en Inventario → Bebidas.</p>}
            {filas.map((f, i) => (
              <div className="fg vrow" key={f.insumoId ?? i} style={{ flexWrap: 'wrap' }}>
                <span style={{ flexBasis: '100%' }}>Producto del inventario: <b>{f.producto}</b></span>
                <input placeholder="Tamaño" aria-label={`Tamaño de ${f.producto}`} value={f.nombre} style={{ maxWidth: 130 }} onChange={e => cambiar(i, 'nombre', e.target.value)} />
                <input type="number" min="0" placeholder="Precio de venta" aria-label={`Precio de venta de ${f.producto}`} value={f.precio} onChange={e => cambiar(i, 'precio', e.target.value)} />
                <input value="1" readOnly disabled aria-label={`Consumo de ${f.producto}`} title="Consumo fijo: 1 unidad por venta" style={{ maxWidth: 60 }} />
                <button className="btn s" aria-label={`Quitar ${f.producto}`} onClick={() => setFilas(s => s.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            {libres.length > 0 && (
              <select aria-label="Agregar tamaño" value="" style={{ marginTop: '.5rem' }} onChange={e => agregar(e.target.value)}>
                <option value="">+ Agregar tamaño del inventario…</option>
                {libres.map(x => <option key={x.insumoId} value={String(x.insumoId)}>{x.nombre}</option>)}
              </select>
            )}
            <label style={{ marginTop: '.8rem' }}>Foto del tipo <small>(es la misma para todos los tamaños)</small></label>
            <CampoMedia valor={media} actual={{ url: tipo.mediaUrl ?? null, tipo: tipo.mediaTipo ?? null }} onCambio={setMedia} />
          </>
        )}
        <div className="row" style={{ marginTop: '1rem' }}>
          <button className="btn" onClick={guardar}>Guardar</button>
          <button className="btn y" onClick={onCerrar}>Cancelar</button>
        </div>
      </div>
    </Modal>
  );
}

/** Pestaña Bebidas de Comidas: una ficha por tipo de bebida, con sus tamaños y precios de venta. */
export default function FichasBebida({ fichas, recargar, onDisponible }) {
  const tipos = useCarga('/api/tipos-bebida', /** @type {any[]} */ ([]));
  const [editando, setEditando] = useState(/** @type {undefined|null|any} */ (undefined));

  async function borrar(p) {
    if (!confirm(textoEliminar(`la ficha de ${p.nombre}`))) return;
    try { await api.del(`/api/admin/platos/${p.id}`); exito('Bebida eliminada'); } catch (e) { toastError(e); }
    recargar();
  }

  return (
    <>
      <h2>Bebidas</h2>
      <div className="card scr" style={{ margin: '1rem 0' }}>
        <table>
          <tbody>
            {fichas.length ? fichas.map(p => {
              const t = tipos.data.find(x => x.id === p.tipoBebidaId);
              return (
                <tr key={p.id}>
                  <td>
                    {t?.mediaUrl ? <Medio className="pim2" style={{ width: 44, height: 44, verticalAlign: 'middle' }} src={t.mediaUrl} tipo={t.mediaTipo} alt="" /> : p.emoji}{' '}
                    <b>{p.nombre}</b>
                    {!p.tipoBebidaId && <> <span className="bd">Sin tipo de bebida: edítala para elegir uno</span></>}
                    {p.activo === false && <> <span className="bd">Inactivo</span></>}
                    <div className="pills">{(p.variantes ?? []).map(v => <span key={v.id ?? v.nombre} className="pl">{v.nombre} {money(v.precio)}</span>)}</div>
                  </td>
                  <td>
                    {onDisponible && <><InterruptorDisponible plato={p} onCambiar={onDisponible} />{' '}</>}
                    <button className="btn s y" onClick={() => setEditando(p)}>Editar</button>{' '}
                    <button className="btn s" onClick={() => borrar(p)}>Eliminar</button>
                  </td>
                </tr>
              );
            }) : <tr><td>Aún no hay bebidas a la venta</td></tr>}
          </tbody>
        </table>
      </div>
      <button className="btn" onClick={() => setEditando(null)}>+ Nueva bebida</button>
      {editando !== undefined && (
        <FichaModal plato={editando} tipos={tipos.data}
          onCerrar={() => setEditando(undefined)} onGuardado={() => { setEditando(undefined); tipos.recargar(); recargar(); }} />
      )}
    </>
  );
}

