import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CATEGORIAS, LLAVE, MARTILLO, pagina, renderizarApp, respuestaJson, sesionDe, simularApi } from './utilidades';

describe('HU-11 · Entradas de inventario y stock bajo', () => {
  it('muestra el stock bajo y al reabastecer registra la entrada con las unidades que faltan', async () => {
    const api = simularApi({
      'GET /productos': pagina([MARTILLO]),
      'GET /categorias': CATEGORIAS,
      'GET /inventario/bajo': pagina([LLAVE]),
      'POST /inventario/entradas': respuestaJson(
        { producto_id: 2, sku: 'PLO-005', nombre: 'Llave de paso 1/2 pulgada', stock: 4, stock_minimo: 4, stock_bajo: false },
        201,
      ),
    });
    renderizarApp('/inventario', sesionDe('ADMIN'));
    const usuario = userEvent.setup();

    const tabla = await screen.findByRole('table', { name: 'Productos con stock bajo' });
    expect(within(tabla).getByText('Llave de paso 1/2 pulgada')).toBeInTheDocument();

    await usuario.click(within(tabla).getByRole('button', { name: 'Reabastecer PLO-005' }));
    const formulario = screen.getByRole('form', { name: 'Registrar entrada' });
    expect(within(formulario).getByLabelText('Unidades que entran')).toHaveValue(3); // mínimo 4 − existencias 1
    await usuario.click(within(formulario).getByRole('button', { name: 'Registrar entrada' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Entrada registrada: 3 unidades de Llave de paso 1/2 pulgada. Existencias: 4.');
    expect(api.de('POST /inventario/entradas')[0].cuerpo).toEqual({ producto_id: 2, cantidad: 3 });
    expect(api.de('GET /inventario/bajo').length).toBeGreaterThanOrEqual(2);
  });

  it('también se puede buscar el producto que entra', async () => {
    const api = simularApi({
      'GET /productos': pagina([MARTILLO]),
      'GET /categorias': CATEGORIAS,
      'GET /inventario/bajo': pagina([]),
      'POST /inventario/entradas': respuestaJson({ ...MARTILLO, producto_id: 1, stock: 30 }, 201),
    });
    renderizarApp('/inventario', sesionDe('ADMIN'));
    const usuario = userEvent.setup();

    expect(await screen.findByText('Todo el catálogo está por encima de su mínimo.')).toBeInTheDocument();
    await usuario.click(await screen.findByRole('button', { name: 'Elegir HMA-001' }));
    await usuario.type(screen.getByLabelText('Unidades que entran'), '20');
    await usuario.click(screen.getByRole('button', { name: 'Registrar entrada' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Existencias: 30');
    expect(api.de('POST /inventario/entradas')[0].cuerpo).toEqual({ producto_id: 1, cantidad: 20 });
  });
});
