import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CATEGORIAS, MARTILLO, pagina, producto, renderizarApp, respuestaJson, sesionDe, simularApi } from './utilidades';

const base = {
  'GET /productos': pagina([MARTILLO]),
  'GET /categorias': CATEGORIAS,
  'GET /marcas': [{ id: 1, nombre: 'Forja' }],
  'GET /proveedores': [{ id: 1, razon_social: 'Distribuidora Ferretera del Norte SA de CV', rfc: 'DFN100315KA1' }],
};

async function abrirFormulario() {
  renderizarApp('/productos', sesionDe('ADMIN'));
  const usuario = userEvent.setup();
  await screen.findByText('Martillo de uña 16 oz');
  await usuario.click(screen.getByRole('button', { name: 'Nuevo producto' }));
  const formulario = screen.getByRole('form', { name: 'Nuevo producto' });
  return { usuario, formulario, f: within(formulario) };
}

describe('HU-08 · Gestionar productos', () => {
  it('el Administrador da de alta un producto y la lista se actualiza', async () => {
    const api = simularApi({
      ...base,
      'POST /productos': (_url: URL, init: RequestInit) =>
        respuestaJson(producto({ id: 7, ...JSON.parse(String(init.body)), categoria: CATEGORIAS[0] }), 201),
    });
    const { usuario, f } = await abrirFormulario();

    await usuario.type(f.getByLabelText('SKU'), 'hma-050');
    await usuario.type(f.getByLabelText('Nombre'), 'Pinza de presión 10 pulgadas');
    await usuario.selectOptions(f.getByLabelText('Categoría'), 'Herramientas manuales');
    await usuario.type(f.getByLabelText(/Precio de venta/), '229.90');
    await usuario.clear(f.getByLabelText('Existencias iniciales'));
    await usuario.type(f.getByLabelText('Existencias iniciales'), '12');
    await usuario.click(f.getByRole('button', { name: 'Dar de alta' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Se dio de alta HMA-050 · Pinza de presión 10 pulgadas');
    expect(api.de('POST /productos')[0].cuerpo).toEqual({
      sku: 'HMA-050',
      nombre: 'Pinza de presión 10 pulgadas',
      descripcion: null,
      categoria_id: 1,
      marca_id: null,
      proveedor_id: null,
      precio_venta: 229.9,
      costo: null,
      stock_minimo: 5,
      stock_inicial: 12,
    });
    expect(api.de('GET /productos').length).toBeGreaterThanOrEqual(2);
  });

  it('un SKU repetido se explica junto al campo', async () => {
    simularApi({
      ...base,
      'POST /productos': respuestaJson(
        { error: { codigo: 'SKU_DUPLICADO', mensaje: 'Ya existe un producto con el SKU HMA-001', campo: 'sku' } },
        409,
      ),
    });
    const { usuario, f } = await abrirFormulario();

    await usuario.type(f.getByLabelText('SKU'), 'HMA-001');
    await usuario.type(f.getByLabelText('Nombre'), 'Otro martillo');
    await usuario.selectOptions(f.getByLabelText('Categoría'), 'Herramientas manuales');
    await usuario.type(f.getByLabelText(/Precio de venta/), '100');
    await usuario.click(f.getByRole('button', { name: 'Dar de alta' }));

    expect(await f.findByText('Ya existe un producto con el SKU HMA-001')).toBeInTheDocument();
    expect(f.getByLabelText('SKU')).toHaveAttribute('aria-invalid', 'true');
  });

  it('no envía un precio negativo', async () => {
    const api = simularApi(base);
    const { usuario, f } = await abrirFormulario();

    await usuario.type(f.getByLabelText('SKU'), 'HMA-051');
    await usuario.type(f.getByLabelText('Nombre'), 'Cincel');
    await usuario.selectOptions(f.getByLabelText('Categoría'), 'Herramientas manuales');
    await usuario.type(f.getByLabelText(/Precio de venta/), '-5');
    await usuario.click(f.getByRole('button', { name: 'Dar de alta' }));

    expect(f.getByText('El precio no puede ser negativo')).toBeInTheDocument();
    expect(api.de('POST /productos')).toHaveLength(0);
  });

  it('dar de baja pide confirmación y usa la baja lógica del servicio', async () => {
    const api = simularApi({ ...base, 'DELETE /productos/1': { ...MARTILLO, activo: false } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    renderizarApp('/productos', sesionDe('ADMIN'));
    await screen.findByText('Martillo de uña 16 oz');

    await userEvent.setup().click(screen.getByRole('button', { name: 'Dar de baja HMA-001' }));

    expect(window.confirm).toHaveBeenCalled();
    expect(await screen.findByRole('status')).toHaveTextContent('HMA-001 quedó dado de baja');
    expect(api.de('DELETE /productos/1')).toHaveLength(1);
  });

  it('pide los productos incluyendo los dados de baja', async () => {
    const api = simularApi(base);
    renderizarApp('/productos', sesionDe('ADMIN'));
    await screen.findByText('Martillo de uña 16 oz');
    expect(api.de('GET /productos')[0].url.searchParams.get('incluir_inactivos')).toBe('true');
  });
});
