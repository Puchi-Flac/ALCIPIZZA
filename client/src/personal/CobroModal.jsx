// Cobro del pedido: método de pago (uno o varios, con el monto de cada uno) y, si los puntos están activos, canje en caja. Lo usan mesera y cocina.
import { useState } from 'react';
import { api } from '../api.js';
import { useAlertas } from '../components/Alertas.jsx';
import { celularValido, normalizarCelular } from '../cliente/carrito.js';
import { Modal } from './componentes.jsx';
import { pesos } from './formato.js';

const ERRORES = {
  PUNTOS_INACTIVOS: 'El programa de puntos está apagado',
  PUNTOS_INVALIDOS: 'La cantidad de puntos a canjear no es válida',
  PUNTOS_INSUFICIENTES: 'El cliente no tiene puntos suficientes',
  PUNTOS_EXCEDEN: 'El descuento por puntos supera el total del pedido',
};

/** Canjes posibles: sin pasar del saldo ni del total. @param {number} saldo @param {number} total @param {{puntosCanje:number, descuentoCanje:number}} p */
export function maxCanjes(saldo, total, p) {
  const porSaldo = Math.floor(saldo / Math.max(1, p.puntosCanje));
  const porTotal = p.descuentoCanje > 0 ? Math.floor(total / p.descuentoCanje) : porSaldo;
  return Math.max(0, Math.min(porSaldo, porTotal));
}

/**
 * Pagos a enviar y cuánto falta o sobra. Con un solo método el monto es el total; con varios se leen los montos escritos.
 * @param {number} total @param {string[]} codigos @param {Record<string,string>} montos
 * @returns {{ pagos:{metodo:string, monto:number}[], suma:number, diferencia:number, ok:boolean }}
 */
export function resumenPagos(total, codigos, montos) {
  if (codigos.length === 1) return { pagos: [{ metodo: codigos[0], monto: total }], suma: total, diferencia: 0, ok: total > 0 };
  const pagos = codigos.map(c => ({ metodo: c, monto: Number(String(montos[c] || '').replace(/\D/g, '')) || 0 }));
  const suma = pagos.reduce((a, p) => a + p.monto, 0);
  return { pagos, suma, diferencia: suma - total, ok: codigos.length > 1 && suma === total && pagos.every(p => p.monto > 0) };
}

/**
 * @param {{ o:any, pagos:{codigo:string, nombre:string, numero?:string, qrUrl?:string|null}[], puntos?:{activo:boolean, puntosCanje:number, descuentoCanje:number},
 *   onCobrado?:(pedido:any)=>void, onCerrar:()=>void }} p
 */
export default function CobroModal({ o, pagos, puntos, onCobrado, onCerrar }) {
  const alertas = useAlertas();
  const activo = !!puntos?.activo;
  const [celular, setCelular] = useState(o.celular || '');
  const [saldo, setSaldo] = useState(/** @type {number|null} */ (null));
  const [canjes, setCanjes] = useState(0);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [hecho, setHecho] = useState(/** @type {any} */ (null));
  const [conQr, setConQr] = useState(/** @type {any} */ (null));
  const [mixto, setMixto] = useState(false);
  const [elegidos, setElegidos] = useState(/** @type {string[]} */ ([]));
  const [montos, setMontos] = useState(/** @type {Record<string,string>} */ ({}));

  const tieneCelular = celular.trim() !== '';
  const max = saldo === null ? 0 : maxCanjes(saldo, o.total - (Number(o.costoDomicilio) || 0), puntos);
  const descuento = canjes * (puntos?.descuentoCanje || 0);

  const cambiarCelular = v => { setCelular(v); setSaldo(null); setCanjes(0); setError(''); };

  async function verPuntos() {
    if (!celularValido(celular)) return setError('Escribe un celular válido (10 dígitos que empiezan por 3)');
    setError('');
    try {
      const r = await api.get(`/api/public/puntos/${normalizarCelular(celular)}`);
      setSaldo(Number(r?.saldo) || 0);
      setCanjes(0);
    } catch (e) { setError(e.message || 'No se pudo consultar el saldo'); }
  }

  const aCobrar = o.total - descuento;
  const mix = resumenPagos(aCobrar, elegidos, montos);
  const alternarMetodo = codigo => setElegidos(l => (l.includes(codigo) ? l.filter(c => c !== codigo) : [...l, codigo]));

  async function pagar(lista) {
    if (enviando) return;
    /** @type {Record<string, any>} */
    const body = { pagos: lista };
    if (activo && tieneCelular) {
      if (!celularValido(celular)) return setError('Escribe un celular válido (10 dígitos que empiezan por 3)');
      body.celular = normalizarCelular(celular);
      if (canjes > 0) body.canjearPuntos = canjes * puntos.puntosCanje;
    }
    setEnviando(true); setError('');
    try {
      const p = await api.post(`/api/pedidos/${o.id}/pago`, body);
      alertas.exito(`Pedido #${o.id} cobrado`);
      onCobrado?.(p);
      if (p?.descuentoPuntos > 0) setHecho(p); else onCerrar();
    } catch (e) {
      setError(ERRORES[e.data?.code] || e.message || 'No se pudo confirmar el pago');
    } finally { setEnviando(false); }
  }

  // Método con QR: primero se muestra grande para que el cliente pague y luego se confirma.
  const elegir = x => (x.qrUrl ? setConQr(x) : pagar([{ metodo: x.codigo, monto: aCobrar }]));

  if (conQr && !hecho) {
    return (
      <Modal etiqueta={'QR de pago ' + conQr.nombre}>
        <div className="card" style={{ maxWidth: 420, width: '92%', maxHeight: '92vh', overflow: 'auto', textAlign: 'center' }}>
          <h2>{conQr.nombre}</h2>
          {conQr.numero && <p style={{ fontSize: '1.2rem' }}><b>{conQr.numero}</b></p>}
          <img src={conQr.qrUrl} alt={`QR de pago ${conQr.nombre}`} style={{ width: '100%', maxWidth: 320, display: 'block', margin: '.6rem auto' }} />
          <p><b>Total a cobrar: {pesos(aCobrar)}</b></p>
          {error && <p role="alert" className="sm" style={{ color: 'var(--rd, #c0392b)', margin: '.4rem 0' }}>{error}</p>}
          <div className="row" style={{ marginTop: '.8rem', justifyContent: 'center' }}>
            <button className="btn" disabled={enviando} onClick={() => pagar([{ metodo: conQr.codigo, monto: aCobrar }])}>Confirmar pago recibido</button>
            <button className="btn y" disabled={enviando} onClick={() => { setConQr(null); setError(''); }}>Volver</button>
          </div>
        </div>
      </Modal>
    );
  }

  if (hecho) {
    return (
      <Modal etiqueta={'Cobrar pedido #' + o.id}>
        <div className="card" style={{ maxWidth: 360, width: '92%' }}>
          <h2>Pedido #{o.id}</h2>
          <p className="sm" style={{ margin: '.5rem 0' }}>Descuento por puntos: -{pesos(hecho.descuentoPuntos)}</p>
          <p><b>Total cobrado: {pesos(hecho.total)}</b></p>
          <button className="btn y" style={{ marginTop: '1rem' }} onClick={onCerrar}>Listo</button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal etiqueta={'Cobrar pedido #' + o.id}>
      <div className="card" style={{ maxWidth: 360, width: '92%' }}>
        <h2>Pedido #{o.id}</h2>
        <p className="sm" style={{ margin: '.5rem 0' }}>Total {pesos(o.total)} · ¿Cómo pagó?</p>
        {activo && (
          <>
            <label>Celular<input type="tel" inputMode="numeric" maxLength={13} value={celular} placeholder="Para puntos (opcional)"
              onChange={e => cambiarCelular(e.target.value)} /></label>
            <button className="btn s" style={{ margin: '.4rem 0' }} disabled={!tieneCelular} onClick={verPuntos}>Ver puntos</button>
            {saldo !== null && (
              <>
                <p className="sm">Saldo: {saldo} puntos</p>
                {max > 0
                  ? (
                    <label>Canjes a aplicar
                      <select value={canjes} onChange={e => setCanjes(Number(e.target.value))}>
                        {[...Array(max + 1)].map((_, i) => <option key={i} value={i}>{i}</option>)}
                      </select>
                    </label>
                  )
                  : <p className="sm">No hay canjes disponibles.</p>}
                {canjes > 0 && (
                  <>
                    <p className="sm">Descuento por puntos: -{pesos(descuento)}</p>
                    <p><b>Total a cobrar: {pesos(o.total - descuento)}</b></p>
                  </>
                )}
              </>
            )}
          </>
        )}
        {error && <p role="alert" className="sm" style={{ color: 'var(--rd, #c0392b)', margin: '.4rem 0' }}>{error}</p>}
        {!mixto && (
          <>
            <div className="row">
              {pagos.map(x => <button key={x.codigo} className="btn y" disabled={enviando} onClick={() => elegir(x)}>{x.nombre}</button>)}
            </div>
            {pagos.length > 1 && <button className="btn s" style={{ marginTop: '.6rem' }} onClick={() => { setMixto(true); setError(''); }}>Pago mixto (varios métodos)</button>}
          </>
        )}
        {mixto && (
          <div className="mixto">
            <p className="sm">Elige los métodos con los que pagó el cliente.</p>
            <div className="row">
              {pagos.map(x => (
                <button key={x.codigo} className={'chip' + (elegidos.includes(x.codigo) ? ' on' : '')} aria-pressed={elegidos.includes(x.codigo)}
                  onClick={() => alternarMetodo(x.codigo)}>{x.nombre}</button>
              ))}
            </div>
            {elegidos.length > 1 && elegidos.map(c => {
              const nombre = pagos.find(x => x.codigo === c)?.nombre || c;
              return (
                <label key={c}>Monto {nombre}
                  <input inputMode="numeric" value={montos[c] || ''} placeholder="$0"
                    onChange={e => setMontos(m => ({ ...m, [c]: e.target.value.replace(/\D/g, '') }))} />
                </label>
              );
            })}
            {elegidos.length === 1 && <p className="sm">Monto: <b>{pesos(aCobrar)}</b> (el total)</p>}
            {elegidos.length > 1 && (
              <p className={'resta ' + (mix.diferencia === 0 ? 'ok' : 'mal')} role="status">
                {mix.diferencia === 0 ? 'Cuadra: ' + pesos(mix.suma) : mix.diferencia < 0 ? 'Faltan ' + pesos(-mix.diferencia) : 'Sobran ' + pesos(mix.diferencia)}
              </p>
            )}
            {elegidos.some(c => pagos.find(x => x.codigo === c)?.qrUrl) && (
              <div className="qrs">
                {elegidos.map(c => pagos.find(x => x.codigo === c)).filter(x => x?.qrUrl).map(x => (
                  <div key={x.codigo}>
                    <b>{x.nombre}</b>
                    {x.numero && <div>{x.numero}</div>}
                    <img src={x.qrUrl} alt={`QR de pago ${x.nombre}`} />
                  </div>
                ))}
              </div>
            )}
            <div className="row">
              <button className="btn" disabled={enviando || !mix.ok} onClick={() => pagar(mix.pagos)}>Confirmar pago</button>
              <button className="btn y" disabled={enviando} onClick={() => { setMixto(false); setElegidos([]); setMontos({}); setError(''); }}>Un solo método</button>
            </div>
          </div>
        )}
        <button className="btn s" style={{ marginTop: '1rem' }} onClick={onCerrar}>Cancelar</button>
      </div>
    </Modal>
  );
}
