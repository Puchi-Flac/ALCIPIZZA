// Lógica pura de la pestaña Ajustes.
import { coloresBody } from '../cliente/mesas.js';
import { REDES_INICIALES } from '../cliente/redes.js';

/**
 * Cambia la hora de abrir (j=0) o cerrar (j=1) del día i (0 = lunes). Vacío = cerrado (hh original).
 * @param {([number, number]|null)[]} h
 * @param {number} i
 * @param {0|1} j
 * @param {string} v
 * @returns {([number, number]|null)[]}
 */
export function fijarHora(h, i, j, v) {
  const r = h.map(x => (x ? [...x] : null));
  if (v === '') { r[i] = null; return r; }
  const x = r[i] || [18, 22];
  x[j] = +v;
  r[i] = /** @type {[number, number]} */ (x);
  return r;
}

/** Cantidad de mesas, mínimo 1. @param {string|number} v */
export const mesasValidas = v => Math.max(1, +v || 1);

/**
 * Cuerpo del PUT /api/metodos-pago/:codigo.
 * @param {{nombre:string, numero:string, activo:boolean}} m
 * @param {Partial<{nombre:string, numero:string, activo:boolean}>} cambio
 */
export const metodoBody = (m, cambio) => ({ nombre: m.nombre, numero: m.numero || '', activo: !!m.activo, ...cambio });

export const MAX_QR = 700000;
/** ¿La imagen del QR cabe en el límite de la API? @param {string} s */
export const qrCabe = s => s.length <= MAX_QR;

const ent = (v, min, max = Infinity) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));

/**
 * Cuerpo del PUT /api/config: sin logo ni fondo, mesas mínimo 1 y ajustes de puntos como enteros.
 * @param {any} f
 */
export function configBody(f) {
  const { logo, bg, ...r } = f;
  const b = { ...r, mesas: mesasValidas(f.mesas) };
  if ('puntosPorMil' in b) b.puntosPorMil = ent(b.puntosPorMil, 0, 1000);
  if ('puntosCanje' in b) b.puntosCanje = ent(b.puntosCanje, 1);
  if ('descuentoCanje' in b) b.descuentoCanje = ent(b.descuentoCanje, 0);
  if ('domicilioMinimo' in b) b.domicilioMinimo = ent(b.domicilioMinimo, 0, 100000000);
  if ('domicilioCosto' in b) b.domicilioCosto = ent(b.domicilioCosto, 0, 100000000);
  if ('domicilioCostoModo' in b && b.domicilioCostoModo !== 'sumar') b.domicilioCostoModo = 'informativo';
  if (b.domicilioCostoTickets) b.domicilioCostoTickets = Object.fromEntries(['preticket', 'mesera', 'tirilla'].map(k => [k, b.domicilioCostoTickets[k] !== false]));
  if ('mesaColores' in b) b.mesaColores = coloresBody(b.mesaColores, b.mesas);
  if (b.redes) b.redes = Object.fromEntries(Object.keys(REDES_INICIALES).map(k => [k, String(b.redes[k] ?? '').trim()]));
  return b;
}

export const MAX_AUDIO = 8 * 1024 * 1024;
const TIPOS_AUDIO = ['audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'application/ogg'];

/**
 * Revisa el archivo de audio antes de subirlo: mp3, wav u ogg y máximo 8 MB. Devuelve el error o ''.
 * @param {{name:string, type:string, size:number}} f
 */
export function errorAudio(f) {
  const ext = /\.(mp3|wav|ogg)$/i.test(f.name);
  if (!TIPOS_AUDIO.includes(f.type) && !ext) return 'Formato no admitido. Usa un archivo MP3, WAV u OGG';
  if (f.size > MAX_AUDIO) return 'El audio pesa más de 8 MB. Elige uno más corto';
  return '';
}

/** Lee un audio como data URL. @param {File} file @returns {Promise<string>} */
export function leerAudio(file) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onerror = () => rej(new Error('No se pudo leer ese audio'));
    r.onload = () => res(String(r.result));
    r.readAsDataURL(file);
  });
}

/** Nombre sugerido para un sonido a partir del archivo. @param {string} nombre */
export const nombreSonido = nombre => nombre.replace(/\.[^.]+$/, '').trim().slice(0, 60);
