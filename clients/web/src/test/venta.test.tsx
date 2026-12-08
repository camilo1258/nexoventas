import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Venta } from '../api/tipos';
import { CATEGORIAS, LLAVE, MARTILLO, pagina, renderizarApp, respuestaJson, sesionDe, simularApi } from './utilidades';

const CONFIRMADA: Venta = {
  id: 'v1',
  folio: 'V-20261125-K7Q2ZP',
  estado: 'CONFIRMADA',
  vendedor: { id: 'u1', nombre: 'Prueba Vendedor' },
  cliente: null,
  items: [{ producto_id: 1, sku: 'HMA-001', nombre: 'Martillo de uña 16 oz', cantidad: 3, precio_unitario: 189, subtotal: 567 }],
  subtotal: 488.79,
  iva: 78.21,
  total: 567,
  moneda: 'MXN',
  creado_en: '2026-11-25T18:00:00Z',
  confirmado_en: '2026-11-25T18:00:01Z',
};

async function armarVenta(productoSku: string, cantidad: number) {
  const usuario = userEvent.setup();
  await usuario.click(await screen.findByRole('button', { name: `Agregar ${productoSku}` }));
  const venta = screen.getByRole('form', { name: 'Venta' });
  const campoCantidad = within(venta).getByRole('spinbutton');
  await usuario.clear(campoCantidad);
  await usuario.type(campoCantidad, String(cantidad));
  return { usuario, venta };
}

describe('HU-12 y HU-13 · Registrar venta en el cliente web', () => {
  it('registra la venta sin mandar precios y muestra el folio y los totales del servidor', async () => {
    const api = simularApi({
      'GET /productos': pagina([MARTILLO, LLAVE]),
      'GET /categorias': CATEGORIAS,
      'POST /ventas': respuestaJson(CONFIRMADA, 201),
    });
    renderizarApp('/ventas/nueva', sesionDe('VENDEDOR'));

    const { usuario, venta } = await armarVenta('HMA-001', 3);
    expect(within(venta).getByText(/567\.00/)).toBeInTheDocument(); // total estimado
    await usuario.click(within(venta).getByRole('button', { name: 'Registrar venta' }));

    const ticket = await screen.findByLabelText('Venta confirmada');
    expect(ticket).toHaveTextContent('V-20261125-K7Q2ZP');
    expect(ticket).toHaveTextContent('$78.21');
    const enviada = api.de('POST /ventas')[0];
    expect(enviada.cuerpo).toEqual({ items: [{ producto_id: 1, cantidad: 3 }] });
    expect(enviada.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
  });

  it('PC-03: una venta que recibe 409 avisa que no hay stock suficiente y actualiza las existencias', async () => {
    const api = simularApi({
      'GET /productos': pagina([MARTILLO, { ...LLAVE, stock: 5, stock_bajo: false }]),
      'GET /categorias': CATEGORIAS,
      'POST /ventas': respuestaJson(
        {
          error: {
            codigo: 'STOCK_INSUFICIENTE',
            mensaje: 'No hay existencias suficientes',
            producto_id: 2,
            solicitado: 4,
            disponible: 1,
            venta: { id: 'v2', folio: 'V-20261125-AAAAAA', estado: 'RECHAZADA' },
          },
        },
        409,
      ),
    });
    renderizarApp('/ventas/nueva', sesionDe('VENDEDOR'));

    const { usuario, venta } = await armarVenta('PLO-005', 4);
    const consultasAntes = api.de('GET /productos').length;
    await usuario.click(within(venta).getByRole('button', { name: 'Registrar venta' }));

    expect(await within(venta).findByRole('alert')).toHaveTextContent(
      'No hay stock suficiente de Llave de paso 1/2 pulgada: quedan 1.',
    );
    expect(within(venta).getByText('Solo quedan 1')).toBeInTheDocument();
    expect(within(venta).getByText(/existencias 1/)).toBeInTheDocument();
    expect(api.de('GET /productos').length).toBeGreaterThan(consultasAntes); // vuelve a pedir existencias
    expect(within(venta).getByRole('button', { name: 'Registrar venta' })).toBeEnabled();
  });

  it('sin conexión ofrece reintentar con la misma clave de idempotencia', async () => {
    let intentos = 0;
    const api = simularApi({
      'GET /productos': pagina([MARTILLO]),
      'GET /categorias': CATEGORIAS,
      'POST /ventas': () => {
        intentos += 1;
        if (intentos === 1) throw new TypeError('Failed to fetch');
        return respuestaJson(CONFIRMADA, 200);
      },
    });
    renderizarApp('/ventas/nueva', sesionDe('VENDEDOR'));

    const { usuario, venta } = await armarVenta('HMA-001', 3);
    await usuario.click(within(venta).getByRole('button', { name: 'Registrar venta' }));
    expect(await within(venta).findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');

    await usuario.click(within(venta).getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByLabelText('Venta confirmada')).toBeInTheDocument();
    const [primero, segundo] = api.de('POST /ventas');
    expect(segundo.headers['Idempotency-Key']).toBe(primero.headers['Idempotency-Key']);
  });

  it('una venta pendiente (202) se reintenta con la misma clave', async () => {
    let intentos = 0;
    const api = simularApi({
      'GET /productos': pagina([MARTILLO]),
      'GET /categorias': CATEGORIAS,
      'POST /ventas': () => {
        intentos += 1;
        return intentos === 1
          ? respuestaJson({ ...CONFIRMADA, estado: 'PENDIENTE', total: null, subtotal: null, iva: null }, 202)
          : respuestaJson(CONFIRMADA, 200);
      },
    });
    renderizarApp('/ventas/nueva', sesionDe('VENDEDOR'));

    const { usuario, venta } = await armarVenta('HMA-001', 3);
    await usuario.click(within(venta).getByRole('button', { name: 'Registrar venta' }));
    expect(await within(venta).findByText(/La venta quedó pendiente/)).toBeInTheDocument();
    expect(within(venta).getByRole('button', { name: 'Quitar Martillo de uña 16 oz' })).toBeDisabled();

    await usuario.click(within(venta).getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByLabelText('Venta confirmada')).toBeInTheDocument();
    const [primero, segundo] = api.de('POST /ventas');
    expect(segundo.headers['Idempotency-Key']).toBe(primero.headers['Idempotency-Key']);
  });
});
