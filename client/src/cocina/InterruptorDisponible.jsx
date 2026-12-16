// Interruptor "Disponible / Agotado" de un plato o bebida en Comidas: se cambia sin abrir el formulario.
import { estaDisponible } from '../cliente/menu.js';

/** @param {{ plato:any, onCambiar:(p:any)=>void }} p */
export default function InterruptorDisponible({ plato, onCambiar }) {
  const on = estaDisponible(plato);
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={`Disponible ${plato.nombre}`}
      className={'interruptor' + (on ? ' on' : '')} title={on ? 'Toca si se acabó por hoy' : 'Toca cuando vuelva a haber'}
      onClick={() => onCambiar(plato)}>
      <span className="interruptor-b" aria-hidden="true" />{on ? 'Disponible' : 'Agotado'}
    </button>
  );
}
