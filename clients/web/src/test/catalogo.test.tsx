import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CATEGORIAS, LLAVE, MARTILLO, pagina, renderizarApp, respuestaJson, sesionDe, simularApi } from './utilidades';

describe('HU-10 · Catálogo con búsqueda paginada', () => {
  it('muestra precio y existencias, y marca el stock bajo', async () => {
    simularApi({ 'GET /productos': pagina([LLAVE, MARTILLO]), 'GET /categorias': CATEGORIAS });
    renderizarApp('/catalogo', sesionDe('VENDEDOR'));

    const fila = (await screen.findByText('Llave de paso 1/2 pulgada')).closest('tr')!;
    expect(within(fila).getByText('PLO-005')).toBeInTheDocument();
    expect(within(fila).getByText(/129\.50/)).toBeInTheDocument();
    expect(within(fila).getByText('Stock bajo')).toBeInTheDocument();
    const martillo = screen.getByText('Martillo de uña 16 oz').closest('tr')!;
    expect(within(martillo).getByText(/189\.00/)).toBeInTheDocument();
    expect(within(martillo).getByText('10')).toBeInTheDocument();
  });

  it('busca por nombre y por categoría', async () => {
    const api = simularApi({ 'GET /productos': pagina([MARTILLO]), 'GET /categorias': CATEGORIAS });
    renderizarApp('/catalogo', sesionDe('CONSULTOR'));
    const usuario = userEvent.setup();
    await screen.findByText('Martillo de uña 16 oz');

    await usuario.type(screen.getByRole('searchbox', { name: 'Buscar producto' }), 'martillo');
    await usuario.click(screen.getByRole('button', { name: 'Buscar' }));
    await usuario.selectOptions(await screen.findByRole('combobox', { name: 'Categoría' }), 'Plomería');

    const consultas = api.de('GET /productos').map((l) => Object.fromEntries(l.url.searchParams));
    expect(consultas).toContainEqual({ q: 'martillo', pagina: '1', por_pagina: '10' });
    expect(consultas.at(-1)).toEqual({ q: 'martillo', categoria_id: '4', pagina: '1', por_pagina: '10' });
  });

  it('la búsqueda es paginada', async () => {
    const api = simularApi({
      'GET /productos': (url: URL) =>
        respuestaJson(pagina([url.searchParams.get('pagina') === '2' ? LLAVE : MARTILLO], { total: 2, paginas: 2, pagina: Number(url.searchParams.get('pagina')) })),
      'GET /categorias': CATEGORIAS,
    });
    renderizarApp('/catalogo', sesionDe('VENDEDOR'));
    await screen.findByText('Martillo de uña 16 oz');
    expect(screen.getByText(/Página 1 de 2/)).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Siguiente' }));

    expect(await screen.findByText('Llave de paso 1/2 pulgada')).toBeInTheDocument();
    expect(api.de('GET /productos').at(-1)!.url.searchParams.get('pagina')).toBe('2');
  });

  it('manda el token de la sesión y, si el gateway responde 401, vuelve al login', async () => {
    const api = simularApi({
      'GET /productos': respuestaJson({ error: { codigo: 'NO_AUTENTICADO', mensaje: 'El token expiró' } }, 401),
      'GET /categorias': CATEGORIAS,
    });
    renderizarApp('/catalogo', sesionDe('VENDEDOR'));

    expect(await screen.findByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(api.de('GET /productos')[0].headers.Authorization).toBe('Bearer token-VENDEDOR');
  });
});
