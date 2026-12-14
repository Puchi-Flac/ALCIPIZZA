import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { logoDe, usePublicConfig } from '../components/ConfigContext.jsx';
import Modal from '../components/Modal.jsx';
import { useCarga } from './hooks.js';
import { diaApi, textoEliminar } from './util.js';
import { configBody, errorAudio, fijarHora, leerAudio, metodoBody, nombreSonido, qrCabe } from './ajustes.js';
import { colorMesa } from '../cliente/mesas.js';
import { redesDe } from '../cliente/redes.js';
import { ajustesCostoDomicilio } from '../cliente/domicilio.js';
import { leerImagen } from './imagen.js';
import { SONIDOS, beep, fijarSonido } from './sonido.js';
import { exito, toastError } from './toast.js';

const TEXTOS = [['n', 'Nombre del negocio'], ['w1', 'Título principal'], ['w2', 'Subtítulo'], ['w3', 'Mensaje destacado'], ['w4', 'Sello (Todo a tu gusto)']];
const REDES_CAMPOS = [['facebook', 'Facebook (enlace)'], ['instagram', 'Instagram (enlace)'], ['ubicacionTexto', 'Texto de la ubicación'], ['ubicacionUrl', 'Enlace de la ubicación (Google Maps)'], ['resenaUrl', 'Enlace para dejar reseña']];
const PELIGRO = { background: '#c4161c', color: '#fff' };

/** Fila de un método de pago (checkbox + número + QR; efectivo sin número). */
function Metodo({ m, onCambio, onQr, onEliminar }) {
  return (
    <div className="fg" style={{ flexWrap: 'wrap' }}>
      <label style={{ margin: 0, minWidth: 140 }}>
        <input type="checkbox" style={{ width: 'auto' }} checked={!!m.activo} onChange={e => onCambio(m, { activo: e.target.checked })} /> {m.nombre}
      </label>
      {m.codigo !== 'ef' && (
        <>
          <input key={m.numero} defaultValue={m.numero || ''} placeholder="Número de cuenta/celular"
            onBlur={e => e.target.value !== (m.numero || '') && onCambio(m, { numero: e.target.value.trim() })} />
          <div>
            {m.qrUrl && <img src={m.qrUrl} alt={`QR de ${m.nombre}`} style={{ width: 72, height: 72, objectFit: 'contain', display: 'block' }} />}
            <input type="file" accept="image/*" aria-label={`Subir QR de ${m.nombre}`} onChange={e => onQr(m, e)} />
            {m.qrUrl && <button className="btn s y" onClick={() => onCambio(m, { qrUrl: null })}>Quitar QR</button>}
          </div>
          <button className="btn s" onClick={() => onEliminar(m)}>Eliminar</button>
        </>
      )}
    </div>
  );
}

/** Sonidos de aviso: integrados y propios (se guardan en la base). Elegir, probar, agregar, renombrar y eliminar. */
function Sonidos({ valor, onElegir, valorPersonal, onElegirPersonal }) {
  const lista = useCarga('/api/sonidos', /** @type {any[]} */ ([]));
  const [nombre, setNombre] = useState('');
  const [archivo, setArchivo] = useState(/** @type {File|null} */ (null));
  const [error, setError] = useState('');
  const [subiendo, setSubiendo] = useState(false);

  function elegirArchivo(e) {
    const f = e.target.files?.[0] || null;
    setArchivo(null); setError('');
    if (!f) return;
    const err = errorAudio(f);
    if (err) { setError(err); return; }
    setArchivo(f);
    if (!nombre.trim()) setNombre(nombreSonido(f.name));
  }
  async function agregar() {
    if (!archivo) { setError('Elige un archivo de audio'); return; }
    if (!nombre.trim()) { setError('Escribe un nombre para el sonido'); return; }
    setSubiendo(true);
    try {
      const audioUrl = await leerAudio(archivo);
      await api.post('/api/sonidos', { nombre: nombre.trim(), audioUrl });
      exito('Sonido agregado');
      setNombre(''); setArchivo(null); setError('');
      lista.recargar();
    } catch (e) { toastError(e); } finally { setSubiendo(false); }
  }
  async function renombrar(s) {
    const n = prompt('Nombre del sonido', s.nombre)?.trim();
    if (!n || n === s.nombre) return;
    try { await api.put(`/api/sonidos/${s.id}`, { nombre: n }); exito('Sonido renombrado'); } catch (e) { toastError(e); }
    lista.recargar();
  }
  async function eliminar(s) {
    if (!confirm(textoEliminar(`el sonido ${s.nombre}`))) return;
    try {
      await api.del(`/api/sonidos/${s.id}`);
      exito('Sonido eliminado');
      if (valor === `u${s.id}`) onElegir('campana');
      if (valorPersonal === `u${s.id}`) onElegirPersonal('campana');
    } catch (e) { toastError(e); }
    lista.recargar();
  }
  const propios = lista.data;
  return (<>
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h3>Sonido de pedidos nuevos (cocina)</h3>
      <label>Sonido
        <select value={valor || 'campana'} onChange={e => onElegir(e.target.value)}>
          {SONIDOS.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          {propios.map(s => <option key={s.id} value={`u${s.id}`}>{s.nombre}</option>)}
        </select>
      </label>
      <div className="row" style={{ marginTop: '.5rem' }}>
        {SONIDOS.map(s => <button key={s.id} className="btn s y" aria-label={`Probar ${s.nombre}`} onClick={() => beep(s.id)}>🔊 {s.nombre}</button>)}
      </div>
      <h4 style={{ marginTop: '1rem' }}>Agregar sonido</h4>
      <p className="sm">Sube un archivo MP3, WAV u OGG de hasta 8 MB. Se guarda en el sistema.</p>
      <label>Nombre del sonido<input value={nombre} maxLength={60} onChange={e => setNombre(e.target.value)} /></label>
      <input type="file" accept="audio/mpeg,audio/wav,audio/ogg,.mp3,.wav,.ogg" aria-label="Archivo de audio" style={{ margin: '.5rem 0' }} onChange={elegirArchivo} />
      {error && <p role="alert" className="sm" style={{ color: '#c4161c' }}>{error}</p>}
      <button className="btn s" disabled={subiendo} onClick={agregar}>{subiendo ? 'Subiendo…' : 'Agregar sonido'}</button>
      {lista.data.length === 0 && <p className="sm">Aún no has agregado sonidos propios</p>}
      {lista.data.map(s => (
        <div className="fg" key={s.id} style={{ flexWrap: 'wrap' }}>
          <b style={{ minWidth: 140 }}>{s.nombre}</b>
          <button className="btn s y" aria-label={`Probar ${s.nombre}`} onClick={() => beep(`u${s.id}`)}>🔊 Probar</button>
          <button className="btn s y" aria-label={`Usar ${s.nombre}`} disabled={valor === `u${s.id}`} onClick={() => onElegir(`u${s.id}`)}>
            {valor === `u${s.id}` ? 'En uso' : 'Usar'}
          </button>
          <button className="btn s y" aria-label={`Renombrar ${s.nombre}`} onClick={() => renombrar(s)}>Renombrar</button>
          <button className="btn s" aria-label={`Eliminar ${s.nombre}`} onClick={() => eliminar(s)}>Eliminar</button>
        </div>
      ))}
    </div>
    <div className="card" style={{ marginBottom: '1rem' }}>
      <h3>Sonido para ayudantes de cocina y meseras</h3>
      <p className="sm">Suena a los ayudantes cuando llega un pedido nuevo y a las meseras cuando uno de sus pedidos queda listo. Es independiente del sonido de la cocina.</p>
      <label>Sonido para ayudantes de cocina y meseras
        <select value={valorPersonal || 'campana'} onChange={e => onElegirPersonal(e.target.value)}>
          {SONIDOS.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          {propios.map(s => <option key={s.id} value={`u${s.id}`}>{s.nombre}</option>)}
        </select>
      </label>
      <button className="btn s y" style={{ marginTop: '.5rem' }} aria-label="Probar sonido de ayudantes y meseras" onClick={() => beep(valorPersonal || 'campana')}>🔊 Probar</button>
    </div>
  </>);
}

/** Aviso para reiniciar reportes: borra de verdad los pedidos cobrados y cancelados y las compras. */
export function ReiniciarReportes({ onCerrar, onListo }) {
  const [txt, setTxt] = useState('');
  const [res, setRes] = useState(/** @type {any} */ (null));
  async function enviar() {
    try { setRes(await api.post('/api/admin/reiniciar-reportes', { confirmar: 'BORRAR' })); exito('Reportes reiniciados'); onListo?.(); } catch (e) { toastError(e); }
  }
  return (
    <Modal>
      <div className="card" role="dialog" aria-label="Reiniciar reportes">
        <h3>Reiniciar reportes</h3>
        {res ? (
          <>
            <p>✅ Reportes reiniciados. Se borraron {res.pedidos} pedido(s) y {res.compras} compra(s).</p>
            <button className="btn s y" onClick={onCerrar}>Cerrar</button>
          </>
        ) : (
          <>
            <p className="sm">Se borran de verdad los pedidos cobrados y cancelados (con sus facturas) y todas las compras de inventario. Vuelven a
              empezar en cero: ventas por método de pago, historial de ventas, compras de insumos, ventas por plato, por día, facturas e inversión vs. ganancia.</p>
            <p><b>No se puede deshacer.</b> Los pedidos en curso y los que están por cobrar se quedan. El inventario, el menú y los puntos no se tocan.</p>
            <label>Escribe BORRAR para confirmar<input value={txt} onChange={e => setTxt(e.target.value)} /></label>
            <div className="row" style={{ marginTop: '.8rem' }}>
              <button className="btn s y" onClick={onCerrar}>Cancelar</button>
              <button className="btn s" style={PELIGRO} disabled={txt !== 'BORRAR'} onClick={enviar}>Reiniciar reportes</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Pestaña Ajustes (ka original). */
export default function Ajustes() {
  const pub = usePublicConfig();
  const cfg = useCarga('/api/config', /** @type {any} */ (null));
  const [reiniciando, setReiniciando] = useState(false);
  const mp = useCarga('/api/metodos-pago', /** @type {any[]} */ ([]));
  const [f, setF] = useState(/** @type {any} */ (null));
  useEffect(() => { if (cfg.data) setF(cfg.data); }, [cfg.data]);
  if (!f) return <h2>Ajustes</h2>;

  const campo = (k, v) => setF({ ...f, [k]: v });
  const costoDom = ajustesCostoDomicilio(f);
  const refrescar = () => { cfg.recargar(); pub.recargar?.(); };

  async function guardar() {
    try {
      await api.put('/api/config', configBody(f));
      fijarSonido(f.sonido);
      exito('✅ Cambios guardados');
      refrescar();
    } catch (e) { toastError(e); }
  }

  async function imagen(k, valor, aviso) {
    try { await api.put('/api/config', { [k]: valor }); if (aviso) exito(aviso); refrescar(); } catch (e) { toastError(e); }
  }
  async function subir(e, k, max, tipo, aviso) {
    const file = e.target.files?.[0];
    if (!file) return;
    try { await imagen(k, await leerImagen(file, max, tipo, 0.8), aviso); } catch (err) { toastError(err); }
  }

  async function cambiarMetodo(m, cambio) {
    try { await api.put(`/api/metodos-pago/${m.codigo}`, metodoBody(m, cambio)); exito('Método de pago actualizado'); } catch (e) { toastError(e); }
    mp.recargar(); pub.recargar?.();
  }
  async function subirQr(m, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const url = await leerImagen(file, 400, 'image/png', 0.9);
      if (!qrCabe(url)) throw new Error('La imagen del QR es muy pesada');
      await cambiarMetodo(m, { qrUrl: url });
    } catch (err) { toastError(err); }
  }
  async function eliminarMetodo(m) {
    if (!confirm(textoEliminar(`el método de pago ${m.nombre}`))) return;
    try { await api.del(`/api/metodos-pago/${m.codigo}`); exito('Método de pago eliminado'); } catch (e) { toastError(e); }
    mp.recargar(); pub.recargar?.();
  }
  const puntos = !!f.puntosActivos;
  const redes = redesDe(f);
  const colores = f.mesaColores;

  return (
    <>
      <h2>Ajustes</h2>
      <div className="card" style={{ margin: '1rem 0' }}>
        <h3>Nombre y mensajes</h3>
        {TEXTOS.map(([k, l]) => <label key={k}>{l}<input value={f[k] ?? ''} onChange={e => campo(k, e.target.value)} /></label>)}
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Contacto</h3>
        <label>Teléfono y WhatsApp<input value={f.tel ?? ''} onChange={e => campo('tel', e.target.value)} /></label>
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Logo del local</h3>
        <div className="r" style={{ justifyContent: 'flex-start', gap: '1rem', marginTop: '.6rem' }}>
          <img className="lg2" src={logoDe(cfg.data)} alt="Logo actual" />
          <div>
            <input type="file" accept="image/*" aria-label="Subir logo" onChange={e => subir(e, 'logo', 320, 'image/png', 'Logo actualizado')} />
            <button className="btn s y" style={{ marginTop: '.5rem' }} onClick={() => imagen('logo', '')}>Usar el logo original</button>
          </div>
        </div>
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Fondo de pantalla</h3>
        <p className="sm">Se muestra detrás de toda la página. Mejor una imagen horizontal.</p>
        <input type="file" accept="image/*" aria-label="Subir fondo" style={{ margin: '.6rem 0' }} onChange={e => subir(e, 'bg', 1600, 'image/jpeg', 'Fondo actualizado')} />
        <button className="btn s y" onClick={() => imagen('bg', '')}>Quitar fondo</button>
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Horarios</h3>
        <p className="sm">Hora de abrir y cerrar (0-24). Deja vacío para cerrado.</p>
        {f.h.map((x, i) => (
          <div className="fg" key={i}>
            <b style={{ width: '6rem' }}>{diaApi(i)}</b>
            <input type="number" step=".5" aria-label="Abre" value={x?.[0] ?? ''} onChange={e => campo('h', fijarHora(f.h, i, 0, e.target.value))} />
            <input type="number" step=".5" aria-label="Cierra" value={x?.[1] ?? ''} onChange={e => campo('h', fijarHora(f.h, i, 1, e.target.value))} />
          </div>
        ))}
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Métodos de pago</h3>
        {mp.data.map(m => <Metodo key={m.codigo} m={m} onCambio={cambiarMetodo} onQr={subirQr} onEliminar={eliminarMetodo} />)}
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Pedidos por la web</h3>
        <label style={{ margin: 0 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={f.pedidosWebActivos !== false} onChange={e => campo('pedidosWebActivos', e.target.checked)} /> Recibir pedidos por la web
        </label>
        <p className="sm">Si lo apagas, el cliente verá un aviso y no podrá enviar pedidos desde la página. Los pedidos del personal siguen funcionando.</p>
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Redes y ubicación</h3>
        {REDES_CAMPOS.map(([k, l]) => <label key={k}>{l}<input value={redes[k] ?? ''} onChange={e => campo('redes', { ...redes, [k]: e.target.value })} /></label>)}
        <p className="sm">Los enlaces deben empezar por https://. Deja vacío para ocultar uno.</p>
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Domicilios</h3>
        <label style={{ margin: 0 }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={f.domiciliosActivos !== false} onChange={e => campo('domiciliosActivos', e.target.checked)} /> Domicilios activos
        </label>
        <p className="sm">Si lo apagas, los clientes no podrán pedir a domicilio desde la web.</p>
        <label>Domicilio a partir de ($)<input type="number" min={0} value={f.domicilioMinimo ?? ''} onChange={e => campo('domicilioMinimo', e.target.value)} /></label>
        <p className="sm">Pedido mínimo para domicilio. Deja 0 o vacío si no hay mínimo.</p>
        <label>Costo del domicilio ($)<input type="number" min={0} value={f.domicilioCosto ?? 3000} onChange={e => campo('domicilioCosto', e.target.value)} /></label>
        <p className="sm">Deja 0 si el domicilio no tiene costo: no se mostrará ni se cobrará.</p>
        <label>Cómo se aplica<select value={costoDom.modo} onChange={e => campo('domicilioCostoModo', e.target.value)}>
          <option value="informativo">Solo informativo</option>
          <option value="sumar">Sumar al total</option>
        </select></label>
        <p className="sm">{costoDom.modo === 'sumar'
          ? 'El costo se suma al total de los pedidos a domicilio y queda guardado en cada pedido.'
          : 'Los tiques solo avisan el costo; el total del pedido no cambia.'}</p>
        <p className="sm" style={{ marginBottom: 0 }}>Mostrar el costo en:</p>
        {[['preticket', 'Pre-ticket del cliente'], ['mesera', 'Tique de la mesera'], ['tirilla', 'Tirilla (impresa, PDF y WhatsApp)']].map(([k, l]) => (
          <label key={k} style={{ margin: 0 }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={costoDom.tickets[k]}
              onChange={e => campo('domicilioCostoTickets', { ...costoDom.tickets, [k]: e.target.checked })} /> {l}
          </label>
        ))}
        {costoDom.modo === 'sumar' && <p className="sm">Con "Sumar al total", la línea de domicilio aparece siempre en los tiques de los pedidos que ya la llevan, porque el total la incluye.</p>}
      </div>
      <Sonidos valor={f.sonido} onElegir={v => campo('sonido', v)} valorPersonal={f.sonidoPersonal} onElegirPersonal={v => campo('sonidoPersonal', v)} />
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Puntos de fidelidad</h3>
        <p className="sm">El cliente suma puntos por lo que paga y los canjea en caja por descuento. Se identifica con su celular.</p>
        <label style={{ margin: '.4rem 0' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={puntos} onChange={e => campo('puntosActivos', e.target.checked)} /> Activar puntos
        </label>
        {puntos && (
          <>
            <label>Puntos por cada $1.000<input type="number" min={0} max={1000} value={f.puntosPorMil ?? ''} onChange={e => campo('puntosPorMil', e.target.value)} /></label>
            <label>Puntos por canje<input type="number" min={1} value={f.puntosCanje ?? ''} onChange={e => campo('puntosCanje', e.target.value)} /></label>
            <label>Descuento por canje ($)<input type="number" min={0} value={f.descuentoCanje ?? ''} onChange={e => campo('descuentoCanje', e.target.value)} /></label>
            <p className="sm">Ejemplo: con {f.puntosPorMil || 0} punto(s) por $1.000, una compra de $50.000 suma {(Number(f.puntosPorMil) || 0) * 50}.
              Cada {f.puntosCanje || 0} puntos canjeados descuentan ${Number(f.descuentoCanje || 0).toLocaleString('es-CO')}.</p>
          </>
        )}
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Mesas</h3>
        <label>Cantidad de mesas<input type="number" min={1} value={f.mesas ?? ''} onChange={e => campo('mesas', e.target.value)} /></label>
        <p className="sm">Color de cada mesa (se ve en pedidos, tickets y al elegir mesa).</p>
        {Array.from({ length: Math.min(Math.max(1, Number(f.mesas) || 1), 200) }, (_, i) => i + 1).map(n => {
          const propio = !Array.isArray(colores) && colores?.[String(n)];
          return (
            <div className="fg" key={n}>
              <b style={{ minWidth: 80 }}>Mesa {n}</b>
              <input type="color" style={{ width: 56, padding: 0 }} aria-label={`Color de la mesa ${n}`} value={colorMesa(n, colores)}
                onChange={e => campo('mesaColores', { ...(Array.isArray(colores) ? {} : colores), [String(n)]: e.target.value })} />
              {propio && <button className="btn s y" aria-label={`Restablecer color de la mesa ${n}`} onClick={() => {
                const { [String(n)]: _, ...resto } = colores; campo('mesaColores', resto);
              }}>Restablecer</button>}
            </div>
          );
        })}
      </div>
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Reportes</h3>
        <p className="sm">Borra de verdad los pedidos cobrados y cancelados y las compras para empezar los reportes en cero. Los pedidos en curso y por cobrar se quedan.</p>
        <button className="btn s" style={PELIGRO} onClick={() => setReiniciando(true)}>Reiniciar reportes</button>
      </div>
      <div className="svb"><button className="btn" onClick={guardar}>💾 Guardar cambios</button></div>
      {reiniciando && <ReiniciarReportes onCerrar={() => setReiniciando(false)} />}
    </>
  );
}
