// Panel del ayudante de cocina: ve los pedidos en curso (sin precios ni datos del cliente) y los pasa a preparando y a listo.
import { useEffect } from 'react';
import { api } from '../api.js';
import { fijarSonidoPersonal } from '../cocina/sonido.js';
import Shell from '../components/Shell.jsx';
import { lineasComboDetalle, textoPizza } from '../cliente/formato.js';
import { lineaSalsasQuitadas } from '../cliente/menu.js';
import { usePedidos } from '../cocina/usePedidos.js';
import { exito, toastError } from '../cocina/toast.js';
import { hora } from '../cocina/util.js';

/** Paso que puede dar el ayudante desde cada estado. */
const PASO = { nuevo: ['preparando', 'Preparar'], preparando: ['listo', 'Finalizar y avisar'] };

function Item({ c }) {
  return (
    <p>
      {c.cantidad ?? 1}× {c.emoji} {c.nombre}{c.variante ? ` (${c.variante})` : ''}
      {textoPizza(c) && <><br /><small>{textoPizza(c)}</small></>}
      {lineasComboDetalle(c.componentes).map((l, i) => <span key={i}><br /><small>{l.texto}</small>{l.detalles.map(d => <span key={d}><br /><small>↳ {d}</small></span>)}</span>)}
      {c.sin?.length > 0 && <><br /><small>SIN {c.sin.join(', ')}</small></>}
      {c.extras?.length > 0 && <><br /><small>+ {c.extras.map(e => e.nombre).join(', ')}</small></>}
      {c.salsasQuitadas?.length > 0 && <><br /><small>{lineaSalsasQuitadas(c.salsasQuitadas)}</small></>}
      {c.salsas?.length > 0 && <><br /><small>SALSAS: {c.salsas.join(', ')}</small></>}
      {c.nota && <><br /><small>“{c.nota}”</small></>}
    </p>
  );
}

function Tarjeta({ o, onPaso }) {
  const paso = PASO[o.estado];
  return (
    <div className="tk">
      <div className="r"><h3>#{o.id}</h3><span className="bd">{o.origen === 'web' ? '🌐 Web' : '🧑‍🍳 ' + (o.mesera?.nombre || '')}</span></div>
      <p><b>{o.destino}</b></p>
      <hr />
      {o.items.map((c, i) => <Item key={c.id ?? i} c={c} />)}
      <hr />
      <p className="r"><small>{hora(o.creadoEn)}</small></p>
      {paso && <button className="btn" style={{ width: '100%', marginTop: '.5rem' }} onClick={() => onPaso(o, paso[0])}>{paso[1]}</button>}
    </div>
  );
}

/** Tablero del ayudante de cocina. */
export default function AyudantePage() {
  // El ayudante oye el sonido personal (no el de la cocina).
  useEffect(() => { api.get('/api/public/config').then(r => fijarSonidoPersonal(r?.config)).catch(() => {}); }, []);
  const { pedidos, recargar } = usePedidos();
  const act = pedidos.filter(o => o.estado === 'nuevo' || o.estado === 'preparando');
  const listos = pedidos.filter(o => o.estado === 'listo');

  async function onPaso(o, estado) {
    try { await api.patch(`/api/pedidos/${o.id}/estado`, { estado }); exito('Pedido actualizado'); } catch (e) { toastError(e); }
    await recargar();
  }

  return (
    <Shell>
      <main className="wrap" data-testid="pagina-ayudante">
        <h2>En cocina</h2>
        <p className="sm" style={{ margin: '.5rem 0 1.2rem' }}>{listos.length} pedido(s) listo(s) esperando entrega.</p>
        {act.length
          ? <div className="tks">{act.map(o => <Tarjeta key={o.id} o={o} onPaso={onPaso} />)}</div>
          : <div className="card">Sin pedidos por ahora. Cuando llegue uno, suena la campana.</div>}
        {listos.length > 0 && (
          <>
            <h2 style={{ marginTop: '1.5rem' }}>Listos para entregar</h2>
            <div className="tks">{listos.map(o => <Tarjeta key={o.id} o={o} onPaso={onPaso} />)}</div>
          </>
        )}
      </main>
    </Shell>
  );
}
