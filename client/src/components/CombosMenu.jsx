// Combos para pedir como un plato: lo usan el cliente (web) y la mesera. Al elegir uno se abre PersonalizarCombo.
import Medio from './Medio.jsx';
import { lineasCombo, pesos } from '../cliente/formato.js';
import { comboAgotado } from '../cliente/menu.js';

/** @param {{ combos: any[], platos?: any[], onElegir: (combo:any) => void }} p  `platos`: el menú, para marcar agotado el combo que incluya un agotado */
export default function CombosMenu({ combos, platos = [], onElegir }) {
  if (!combos?.length) return null;
  return (
    <section className="combos" aria-label="Combos">
      <h2 className="ctit">🎁 Combos</h2>
      <div className="grid">
        {combos.map(c => { const ag = comboAgotado(c, platos); return (
          <div className={'card combo' + (ag ? ' agotado' : '')} key={c.id}>
            {c.mediaUrl ? <Medio className="pim pim-combo" src={c.mediaUrl} tipo={c.mediaTipo} alt={c.nombre} /> : <div className="em">🎁</div>}
            <h3>{c.nombre}</h3>
            {ag && <span className="bd of">Agotado</span>}
            {c.descripcion && <p className="sm">{c.descripcion}</p>}
            <ul className="lcombo">{lineasCombo(c.componentes).map(l => <li key={l}>{l}</li>)}</ul>
            <p className="pr">
              {c.ahorro > 0 && <><s>{pesos(c.precioNormal)}</s>{' '}</>}{pesos(c.precio)}
            </p>
            {c.ahorro > 0 && <span className="bd on">Ahorras {pesos(c.ahorro)}</span>}
            {c.fechaLimite && <p className="sm">Hasta el {c.fechaLimite}</p>}
            <button className="btn s" disabled={ag} onClick={() => onElegir(c)}>{ag ? 'Agotado' : 'Personalizar combo'}</button>
          </div>
        ); })}
      </div>
    </section>
  );
}
