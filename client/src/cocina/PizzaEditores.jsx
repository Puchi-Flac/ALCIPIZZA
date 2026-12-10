import { useState } from 'react';
import { api } from '../api.js';
import Modal from '../components/Modal.jsx';
import { useCarga } from './hooks.js';
import { validarTamano, validarPreparacion, tamanoAForm, preparacionAForm } from './pizzas.js';
import { aviso, exito, toastError } from './toast.js';

const confirmar = que => confirm(`¿Eliminar ${que}?\n\nSe borra definitivamente y no se puede deshacer.`);

/**
 * Editor CRUD genérico: una fila editable por registro y una fila al final para crear.
 * @param {{ titulo: string, ayuda: string, ruta: string, nuevo: any, aForm: (x:any)=>any, validar: (f:any)=>any, quien: string,
 *   columnas: { clave: string, titulo: string, tipo: 'texto'|'numero'|'select', paso?: string, ancho?: number, opciones?: string[], marca?: string }[],
 *   onCambio?: () => void, onCerrar: () => void }} p
 */
function EditorCrud({ titulo, ayuda, ruta, nuevo, aForm, validar, quien, columnas, onCambio, onCerrar }) {
  const lista = useCarga(ruta, /** @type {any[]} */ ([]));
  const [borrador, setBorrador] = useState(nuevo);
  const [cambios, setCambios] = useState(/** @type {Record<number, any>} */ ({}));
  const [bloqueo, setBloqueo] = useState(/** @type {null|string} */ (null));

  const valor = x => cambios[x.id] ?? aForm(x);
  const editar = (x, campo, v) => setCambios(c => ({ ...c, [x.id]: { ...valor(x), [campo]: v } }));
  async function tras(msg) { exito(msg); setBloqueo(null); await lista.recargar(); onCambio?.(); }
  function falla(e) { if (e?.status === 409) setBloqueo(e.message); else toastError(e); }

  async function guardar(x) {
    const r = validar(valor(x));
    if ('error' in r) return aviso(r.error);
    try { await api.put(`${ruta}/${x.id}`, r.body); setCambios(c => { const { [x.id]: _, ...resto } = c; return resto; }); await tras(`${quien} actualizado`); } catch (e) { falla(e); }
  }
  async function alternar(x) {
    const f = { ...valor(x), activo: !valor(x).activo };
    const r = validar(f);
    if ('error' in r) return aviso(r.error);
    try { await api.put(`${ruta}/${x.id}`, r.body); setCambios(c => { const { [x.id]: _, ...resto } = c; return resto; }); await tras(f.activo ? `${quien} activado` : `${quien} desactivado`); } catch (e) { falla(e); }
  }
  async function borrar(x) {
    if (!confirmar(`"${x.nombre}"`)) return;
    try { await api.del(`${ruta}/${x.id}`); await tras(`${quien} eliminado`); } catch (e) { falla(e); }
  }
  async function crear() {
    const r = validar(borrador);
    if ('error' in r) return aviso(r.error);
    try { await api.post(ruta, r.body); setBorrador(nuevo); await tras(`${quien} creado`); } catch (e) { falla(e); }
  }

  const celda = (f, campo, c, etiqueta) => c.tipo === 'select'
    ? <select aria-label={etiqueta} value={f[campo]} onChange={e => (f === borrador ? setBorrador({ ...borrador, [campo]: e.target.value }) : editar(f.__x, campo, e.target.value))}>
        {c.opciones.map(o => <option key={o}>{o}</option>)}
      </select>
    : <input aria-label={etiqueta} type={c.tipo === 'numero' ? 'number' : 'text'} step={c.paso} value={f[campo]} style={c.ancho ? { maxWidth: c.ancho } : undefined}
        onChange={e => (f === borrador ? setBorrador({ ...borrador, [campo]: e.target.value }) : editar(f.__x, campo, e.target.value))} />;

  return (
    <Modal>
      <div className="card" role="dialog" aria-label={titulo} style={{ maxWidth: 760, width: '94%', maxHeight: '92vh', overflow: 'auto' }}>
        <h3>{titulo}</h3>
        <p className="sm">{ayuda}</p>
        {bloqueo && <p role="alert" className="sm" style={{ color: '#c4161c', margin: '.5rem 0' }}>{bloqueo}</p>}
        <div className="scr">
          <table>
            <thead>
              <tr>{columnas.map(c => <th key={c.clave}>{c.titulo}</th>)}<th>Activo</th><th /></tr>
            </thead>
            <tbody>
              {lista.data.map(x => {
                const f = { ...valor(x), __x: x };
                return (
                  <tr key={x.id}>
                    {columnas.map(c => <td key={c.clave}>{celda(f, c.clave, c, `${c.titulo} de ${x.nombre}`)}</td>)}
                    <td><input type="checkbox" aria-label={`Activo ${x.nombre}`} checked={!!f.activo} onChange={() => alternar(x)} /></td>
                    <td>
                      <button className="btn s y" aria-label={`Guardar ${x.nombre}`} onClick={() => guardar(x)}>Guardar</button>{' '}
                      <button className="btn s" aria-label={`Eliminar ${x.nombre}`} onClick={() => borrar(x)}>Eliminar</button>
                    </td>
                  </tr>
                );
              })}
              <tr>
                {columnas.map(c => <td key={c.clave}>{celda(borrador, c.clave, c, `${c.titulo} nuevo`)}</td>)}
                <td><input type="checkbox" aria-label="Activo nuevo" checked={borrador.activo} onChange={e => setBorrador({ ...borrador, activo: e.target.checked })} /></td>
                <td><button className="btn s" onClick={crear}>+ Agregar</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="row" style={{ marginTop: '.8rem' }}>
          <button className="btn s y" onClick={onCerrar}>Cerrar</button>
        </div>
      </div>
    </Modal>
  );
}

/** 🍕 Tamaños de pizza: nombre, precio, porciones, consumo (1 = normal, 0.5 = mitad), orden y activo. */
export function TamanosPizza({ onCambio, onCerrar }) {
  return (
    <EditorCrud titulo="Tamaños de pizza" quien="Tamaño" ruta="/api/pizza-tamanos" onCambio={onCambio} onCerrar={onCerrar}
      ayuda="El precio lo define el tamaño y es el mismo para todas las pizzas. Consumo: 1 = normal (la receta es para la Mediana), 0.5 = mitad."
      nuevo={tamanoAForm(null)} aForm={tamanoAForm} validar={validarTamano}
      columnas={[
        { clave: 'nombre', titulo: 'Nombre', tipo: 'texto' },
        { clave: 'precio', titulo: 'Precio', tipo: 'numero', ancho: 110 },
        { clave: 'porciones', titulo: 'Porciones', tipo: 'numero', ancho: 80 },
        { clave: 'multiplicador', titulo: 'Consumo', tipo: 'numero', paso: '.05', ancho: 80 },
        { clave: 'orden', titulo: 'Orden', tipo: 'numero', ancho: 70 },
      ]} />
  );
}

/** + Combinaciones: preparaciones de pizza (completa y mitad y mitad vienen de fábrica; el dueño crea las demás: 3 sabores, 4 sabores…). */
export function PreparacionesPizza({ onCambio, onCerrar }) {
  return (
    <EditorCrud titulo="Combinaciones de pizza" quien="Combinación" ruta="/api/pizza-preparaciones" onCambio={onCambio} onCerrar={onCerrar}
      ayuda="Cada combinación indica de cuántos sabores es la pizza (de 1 a 4). Todos los sabores van en el mismo tamaño."
      nuevo={preparacionAForm(null)} aForm={preparacionAForm} validar={validarPreparacion}
      columnas={[
        { clave: 'nombre', titulo: 'Nombre', tipo: 'texto' },
        { clave: 'sabores', titulo: 'Sabores', tipo: 'select', opciones: ['1', '2', '3', '4'] },
        { clave: 'orden', titulo: 'Orden', tipo: 'numero', ancho: 70 },
      ]} />
  );
}
