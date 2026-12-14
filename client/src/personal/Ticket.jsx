// Pre-ticket y confirmación del pedido de la mesera (ticket() y conf() de la app original).
import { opcionesDestino, totalCarrito } from './carrito.js';
import { subtotalLinea } from '../cliente/carrito.js';
import { conCantidad } from '../cliente/formato.js';
import { DetalleItem, Modal, Total } from './componentes.jsx';
import { pesos } from './formato.js';
import { DestinoMesa } from '../components/IconoMesa.jsx';
import { costoAplicable, faltaMinimo, lineaDomicilio, textoMinimo } from '../cliente/domicilio.js';

/**
 * @typedef {import('./carrito.js').ItemCarrito} ItemCarrito
 * @typedef {{ destino:string, cliente:string, direccion:string, telefono:string, celular?:string }} Datos
 */

/**
 * @param {{ cart:ItemCarrito[], datos:Datos, mesas:number, edit:number, domicilioMinimo?:number, config?:any, onDatos:(d:Datos)=>void,
 *   onQuitar:(i:number)=>void, onEnviar:()=>void, onCancelarEdicion:()=>void }} p
 */
export function Ticket({ cart, datos, mesas, edit, domicilioMinimo = 0, config = {}, onDatos, onQuitar, onEnviar, onCancelarEdicion }) {
  const ops = opcionesDestino(mesas);
  const d = ops.includes(datos.destino) ? datos.destino : '';
  const campo = k => e => onDatos({ ...datos, [k]: e.target.value });
  const costo = costoAplicable(d, config);
  const dom = lineaDomicilio({ destino: d, costoDomicilio: costo }, config, 'mesera');
  return (
    <aside className="tk">
      <h3>{edit ? 'Editando #' + edit : 'PRE-TICKET'}</h3>
      <hr />
      {cart.length ? cart.map((c, i) => (
        <p className="r" key={i}>
          <span>{c.emoji} {conCantidad(c, c.nombre)} <small>({c.variante})</small><DetalleItem c={c} /></span>
          <span>{pesos(subtotalLinea(c))} <button className="x" aria-label="Quitar" onClick={() => onQuitar(i)}>✕</button></span>
        </p>
      )) : <p className="sm">Elige un plato del menú para empezar tu pedido.</p>}
      <hr />
      {dom?.tipo === 'linea' && <p className="r"><span>{dom.texto}</span><span>{pesos(dom.monto)}</span></p>}
      {dom?.tipo === 'nota' && <p className="sm">{dom.texto}</p>}
      <Total valor={totalCarrito(cart) + costo} />
      <label>Destino<select value={d} onChange={e => onDatos({ destino: e.target.value, cliente: '', direccion: '', telefono: '', celular: datos.celular || '' })}>
        <option value="" disabled>Elige la mesa o domicilio…</option>
        {ops.map(o => <option key={o}>{o}</option>)}
      </select></label>
      {d.startsWith('Mesa') && <p className="sm"><DestinoMesa destino={d} /></p>}
      {d === 'Domicilio' && textoMinimo(domicilioMinimo) && <p className="sm">{textoMinimo(domicilioMinimo)}</p>}
      {d === 'Domicilio' && faltaMinimo(totalCarrito(cart), domicilioMinimo) && (
        <p role="alert" className="sm" style={{ color: '#c4161c' }}>
          Este pedido no llega al mínimo para domicilio ({pesos(domicilioMinimo)}). Puedes enviarlo, pero avisa al cliente.</p>
      )}
      {d === 'Domicilio' && <>
        <label>Nombre<input value={datos.cliente} onChange={campo('cliente')} /></label>
        <label>Dirección<input value={datos.direccion} onChange={campo('direccion')} /></label>
        <label>Teléfono (opcional)<input type="tel" inputMode="tel" value={datos.telefono} onChange={campo('telefono')} placeholder="Para avisarte cuando esté listo" /></label>
      </>}
      <label>Celular del cliente (opcional)<input type="tel" inputMode="numeric" maxLength={13} value={datos.celular || ''}
        onChange={campo('celular')} placeholder="Para que acumule puntos" /></label>
      <button className="btn" style={{ width: '100%', marginTop: '.8rem' }} onClick={onEnviar}>{edit ? 'Guardar cambios' : 'Enviar pedido'}</button>
      {edit ? <button className="btn y s" style={{ marginTop: '.5rem' }} onClick={onCancelarEdicion}>Cancelar edición</button> : null}
    </aside>
  );
}

/** @param {{ cart:ItemCarrito[], datos:Datos, config?:any, enviando:boolean, onConfirmar:()=>void, onVolver:()=>void }} p */
export function Confirmar({ cart, datos, enviando, onConfirmar, onVolver, config = {} }) {
  const costo = costoAplicable(datos.destino, config);
  const dom = lineaDomicilio({ destino: datos.destino, costoDomicilio: costo }, config, 'mesera');
  return (
    <Modal etiqueta="Confirmar pedido">
      <div className="card" style={{ maxWidth: 430, width: '92%', maxHeight: '92vh', overflow: 'auto' }}>
        <h2>¿Confirmas el pedido?</h2>
        <p className="sm" style={{ margin: '.4rem 0' }}>Revisa que todo esté bien antes de enviarlo a cocina.</p>
        <hr />
        {cart.map((c, i) => (
          <p className="r" key={i}><span>{c.emoji} <b>{conCantidad(c, c.nombre)}</b> ({c.variante})<DetalleItem c={c} /></span><b>{pesos(subtotalLinea(c))}</b></p>
        ))}
        <hr />
        {dom?.tipo === 'linea' && <p className="r"><span>{dom.texto}</span><span>{pesos(dom.monto)}</span></p>}
        {dom?.tipo === 'nota' && <p className="sm">{dom.texto}</p>}
        <Total valor={totalCarrito(cart) + costo} style={{ fontSize: '1.3rem' }} />
        <p className="sm" style={{ margin: '.5rem 0' }}>
          <DestinoMesa destino={datos.destino} />{datos.cliente ? ' · ' + datos.cliente : ''}{datos.direccion ? ' · ' + datos.direccion : ''}{datos.telefono ? ' · 📞 ' + datos.telefono : ''}{datos.celular ? ' · puntos: ' + datos.celular : ''}
        </p>
        <div className="row">
          <button className="btn" disabled={enviando} onClick={onConfirmar}>✅ Confirmar y enviar</button>
          <button className="btn y" onClick={onVolver}>Volver a revisar</button>
        </div>
      </div>
    </Modal>
  );
}
