import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PreTicket, { formVacio } from './PreTicket.jsx';
import { DestinoMesa, IconoMesa } from './IconoMesa.jsx';
import { ConfigContext, CONFIG_INICIAL } from './ConfigContext.jsx';
import CobroModal from '../personal/CobroModal.jsx';
import QrPagos from '../personal/QrPagos.jsx';
import { Ticket } from '../personal/Ticket.jsx';
import { PALETA_MESAS } from '../cliente/mesas.js';
import { mockApi } from '../test/helpers.jsx';

const item = (precio = 8000) => ({ emoji: '🍔', nombre: 'Hamburguesa', variante: 'Sencilla', precio, sin: [], extrasNombres: [], salsas: [], nota: '' });
const PAGOS = [{ codigo: 'ef', nombre: 'Efectivo', numero: '', activo: true, qrUrl: null }];

function pre(props = {}, form = {}) {
  const onEnviar = vi.fn();
  render(<PreTicket items={[item()]} onQuitar={() => {}} form={{ ...formVacio('Domicilio', 'ef'), ...form }} onForm={() => {}}
    pagos={PAGOS} mesas={4} onEnviar={onEnviar} {...props} />);
  return { onEnviar };
}

describe('PreTicket · pedidos por la web', () => {
  it('con los pedidos web apagados muestra el aviso y no hay botón de enviar', () => {
    pre({ pedidosActivos: false });
    expect(screen.getByRole('alert')).toHaveTextContent('Por ahora no recibimos pedidos por la web');
    expect(screen.queryByRole('button', { name: 'Enviar pedido' })).not.toBeInTheDocument();
  });

  it('con los pedidos web activos (por defecto) muestra el botón', () => {
    pre();
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
  });
});

describe('PreTicket · domicilio mínimo', () => {
  it('muestra "Domicilios a partir de" y bloquea el envío si el subtotal es menor', () => {
    pre({ domicilioMinimo: 15000 });
    expect(screen.getAllByText(/Domicilios a partir de \$\s?15\.000/).length).toBeGreaterThan(0);
    expect(screen.getByRole('alert')).toHaveTextContent(/Te faltan \$\s?7\.000/);
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeDisabled();
  });

  it('usa el subtotal de la cotización (antes de descuentos) para decidir', () => {
    pre({ domicilioMinimo: 15000, cotizacion: { subtotal: 16000, descuentoPromo: 4000, promocion: null, total: 12000 } });
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('con el subtotal igual al mínimo se puede enviar', () => {
    pre({ domicilioMinimo: 8000 });
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
  });

  it('0 significa sin mínimo y no muestra el texto', () => {
    pre({ domicilioMinimo: 0 });
    expect(screen.queryByText(/Domicilios a partir de/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
  });

  it('no aplica cuando el destino es una mesa', () => {
    pre({ domicilioMinimo: 15000 }, { destino: 'En el local', mesa: '2' });
    expect(screen.queryByText(/Domicilios a partir de/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Enviar pedido' })).toBeEnabled();
  });
});

describe('Ícono de mesa', () => {
  it('usa el color de la paleta por defecto y el elegido por cocina', () => {
    const { rerender } = render(<IconoMesa n={2} />);
    expect(screen.getByRole('img', { name: 'Mesa 2' })).toHaveAttribute('data-color', PALETA_MESAS[1]);
    rerender(<ConfigContext.Provider value={{ ...CONFIG_CTX, config: { ...CONFIG_INICIAL, mesaColores: { 2: '#123456' } } }}><IconoMesa n={2} /></ConfigContext.Provider>);
    expect(screen.getByRole('img', { name: 'Mesa 2' })).toHaveAttribute('data-color', '#123456');
  });

  it('DestinoMesa pone el ícono solo si el destino es una mesa', () => {
    const { container, rerender } = render(<p><DestinoMesa destino="Mesa 3" /></p>);
    expect(container.querySelector('.mesa-ico')).toBeTruthy();
    expect(container.querySelector('p')).toHaveTextContent('Mesa 3');
    rerender(<p><DestinoMesa destino="Domicilio" /></p>);
    expect(container.querySelector('.mesa-ico')).toBeNull();
  });
});

const CONFIG_CTX = { config: CONFIG_INICIAL, pagos: [], abierto: null, suscripcionActiva: true, promociones: [], puntos: { activo: false, porMil: 1, puntosCanje: 100, descuentoCanje: 1000 }, cargado: true, recargar: async () => {} };

describe('Ticket de la mesera · domicilio mínimo (solo aviso)', () => {
  const datos = d => ({ destino: d, cliente: '', direccion: '', telefono: '', celular: '' });
  const montar = (destino, min = 15000, precio = 8000) => {
    const onEnviar = vi.fn();
    render(<Ticket cart={[{ ...item(precio), id: 1 }]} datos={datos(destino)} mesas={3} edit={0} domicilioMinimo={min}
      onDatos={() => {}} onQuitar={() => {}} onEnviar={onEnviar} onCancelarEdicion={() => {}} />);
    return { onEnviar };
  };

  it('avisa pero deja enviar', async () => {
    const { onEnviar } = montar('Domicilio');
    expect(screen.getAllByText(/Domicilios a partir de \$\s?15\.000/).length).toBeGreaterThan(0);
    expect(screen.getByRole('alert')).toHaveTextContent(/no llega al mínimo/);
    await userEvent.click(screen.getByRole('button', { name: 'Enviar pedido' }));
    expect(onEnviar).toHaveBeenCalled();
  });

  it('sin aviso si alcanza el mínimo', () => {
    montar('Domicilio', 15000, 20000);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('en una mesa muestra el ícono y no el mínimo', () => {
    montar('Mesa 2');
    expect(document.querySelector('.mesa-ico')).toBeTruthy();
    expect(screen.queryByText(/Domicilios a partir de/)).not.toBeInTheDocument();
  });
});

describe('QrPagos (mesera)', () => {
  it('lista todos los QR activos con nombre y número', () => {
    render(<QrPagos pagos={[
      { codigo: 'nq', nombre: 'Nequi', numero: '3001112222', activo: true, qrUrl: 'data:image/png;base64,AA' },
      { codigo: 'dp', nombre: 'Daviplata', numero: '3002223333', activo: true, qrUrl: 'data:image/png;base64,BB' },
      { codigo: 'ef', nombre: 'Efectivo', numero: '', activo: true, qrUrl: null },
      { codigo: 'bc', nombre: 'Bancolombia', numero: '1', activo: false, qrUrl: 'data:image/png;base64,CC' },
    ]} />);
    expect(screen.getByAltText('QR de pago Nequi')).toHaveAttribute('src', 'data:image/png;base64,AA');
    expect(screen.getByAltText('QR de pago Daviplata')).toBeInTheDocument();
    expect(screen.queryByAltText('QR de pago Efectivo')).not.toBeInTheDocument();
    expect(screen.queryByAltText('QR de pago Bancolombia')).not.toBeInTheDocument();
    expect(screen.getByText('3001112222')).toBeInTheDocument();
  });

  it('sin QR muestra un mensaje', () => {
    render(<QrPagos pagos={[{ codigo: 'ef', nombre: 'Efectivo', numero: '', activo: true, qrUrl: null }]} />);
    expect(screen.getByText(/Aún no hay códigos QR de pago/)).toBeInTheDocument();
  });
});

describe('CobroModal · QR', () => {
  const pagos = [
    { codigo: 'ef', nombre: 'Efectivo' },
    { codigo: 'nq', nombre: 'Nequi', numero: '3001112222', qrUrl: 'data:image/png;base64,AA' },
  ];
  const montar = () => {
    const f = mockApi({ 'GET /api/auth/csrf': { csrfToken: 't' }, 'POST /api/pedidos/8/pago': { id: 8, total: 28000 } });
    const onCerrar = vi.fn();
    render(<CobroModal o={{ id: 8, total: 28000 }} pagos={pagos} puntos={{ activo: false, puntosCanje: 100, descuentoCanje: 1000 }} onCerrar={onCerrar} />);
    return { f, onCerrar, u: userEvent.setup() };
  };
  const modal = () => within(screen.getByRole('dialog'));
  const pagoLlamado = f => f.mock.calls.find(([u, o]) => u === '/api/pedidos/8/pago' && o?.method === 'POST');

  it('un método con QR muestra el QR grande antes de cobrar', async () => {
    const { f, u } = montar();
    await u.click(modal().getByRole('button', { name: 'Nequi' }));
    expect(modal().getByAltText('QR de pago Nequi')).toHaveAttribute('src', 'data:image/png;base64,AA');
    expect(modal().getByText('3001112222')).toBeInTheDocument();
    expect(modal().getByText(/Total a cobrar: \$\s?28\.000/)).toBeInTheDocument();
    expect(pagoLlamado(f)).toBeFalsy();
  });

  it('"Confirmar pago recibido" cobra con ese método', async () => {
    const { f, u, onCerrar } = montar();
    await u.click(modal().getByRole('button', { name: 'Nequi' }));
    await u.click(modal().getByRole('button', { name: 'Confirmar pago recibido' }));
    await waitFor(() => expect(pagoLlamado(f)).toBeTruthy());
    expect(JSON.parse(pagoLlamado(f)[1].body)).toEqual({ pagos: [{ metodo: 'nq', monto: 28000 }] });
    await waitFor(() => expect(onCerrar).toHaveBeenCalled());
  });

  it('"Volver" regresa a los métodos sin cobrar', async () => {
    const { f, u } = montar();
    await u.click(modal().getByRole('button', { name: 'Nequi' }));
    await u.click(modal().getByRole('button', { name: 'Volver' }));
    expect(modal().getByRole('button', { name: 'Efectivo' })).toBeInTheDocument();
    expect(pagoLlamado(f)).toBeFalsy();
  });

  it('un método sin QR cobra de inmediato', async () => {
    const { f, u } = montar();
    await u.click(modal().getByRole('button', { name: 'Efectivo' }));
    await waitFor(() => expect(pagoLlamado(f)).toBeTruthy());
  });
});

describe('Costo de domicilio · pre-ticket y tique de la mesera', () => {
  it('informativo: la nota aparece en el pre-ticket del cliente solo si el tique está activado', () => {
    pre({ config: {} });
    expect(screen.getByText(/El domicilio tiene un costo de \$\s?3\.000/)).toBeInTheDocument();
  });

  it('el pre-ticket del cliente no la muestra si se apagó o el destino no es domicilio', () => {
    const { unmount } = render(<PreTicket items={[item()]} onQuitar={() => {}} form={formVacio('Domicilio', 'ef')} onForm={() => {}}
      pagos={PAGOS} mesas={4} onEnviar={() => {}} config={{ domicilioCostoTickets: { preticket: false } }} />);
    expect(screen.queryByText(/costo de/)).not.toBeInTheDocument();
    unmount();
    pre({ config: {} }, { destino: 'Recoger en local' });
    expect(screen.queryByText(/El domicilio tiene un costo/)).not.toBeInTheDocument();
  });

  it('sumar: muestra la línea Domicilio de la cotización y el total que trae el servidor', () => {
    pre({ config: { domicilioCostoModo: 'sumar' }, cotizacion: { subtotal: 8000, descuentoPromo: 0, costoDomicilio: 3000, promocion: null, total: 11000 } });
    expect(screen.getByText('Domicilio', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getAllByText(/\$\s?3\.000/).length).toBeGreaterThan(0);
    expect(screen.getByText(/\$\s?11\.000/)).toBeInTheDocument();
  });

  const datos = { destino: 'Domicilio', cliente: '', direccion: '', telefono: '' };
  const renderTicket = config => render(<Ticket cart={[{ ...item(), cantidad: 1, precio: 8000 }]} datos={datos} mesas={4} edit={0} config={config}
    onDatos={() => {}} onQuitar={() => {}} onEnviar={() => {}} onCancelarEdicion={() => {}} />);

  it('mesera · informativo: nota y total sin cambio; apagada, no hay nota', () => {
    const { unmount } = renderTicket({});
    expect(screen.getByText(/El domicilio tiene un costo de \$\s?3\.000/)).toBeInTheDocument();
    unmount();
    renderTicket({ domicilioCostoTickets: { mesera: false } });
    expect(screen.queryByText(/El domicilio tiene un costo/)).not.toBeInTheDocument();
  });

  it('mesera · sumar: línea Domicilio y total con el costo', () => {
    renderTicket({ domicilioCostoModo: 'sumar' });
    expect(screen.getByText('Domicilio', { selector: 'span' })).toBeInTheDocument();
    expect(screen.getByText('Total').nextSibling).toHaveTextContent(/\$\s?11\.000/);
  });
});
