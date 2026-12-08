import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { CatalogoHttp, CatalogoNoDisponibleError } from '../src/catalogo';

let servidor: Server | undefined;

/** Levanta un catálogo de mentira que responde lo indicado y recuerda la última petición. */
async function catalogoQueResponde(status: number, cuerpo: unknown, retrasoMs = 0) {
  const recibido: { headers?: IncomingHttpHeaders; body?: unknown; url?: string } = {};
  servidor = createServer((req, res) => {
    let datos = '';
    req.on('data', (c) => (datos += c));
    req.on('end', () => {
      Object.assign(recibido, { headers: req.headers, body: JSON.parse(datos || 'null'), url: req.url });
      setTimeout(() => {
        res.writeHead(status, { 'Content-Type': typeof cuerpo === 'string' ? 'text/html' : 'application/json' });
        res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo));
      }, retrasoMs);
    });
  });
  await new Promise<void>((r) => servidor!.listen(0, '127.0.0.1', r));
  const { port } = servidor.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, recibido };
}

afterEach(() => {
  servidor?.closeAllConnections();
  servidor?.close();
  servidor = undefined;
});

const items = [{ productoId: 1, cantidad: 2 }];

describe('CatalogoHttp · llamada a POST /inventario/descuentos', () => {
  it('manda la clave interna y la venta, y traduce la respuesta', async () => {
    const { url, recibido } = await catalogoQueResponde(200, {
      venta_ref: 'v1',
      repetido: false,
      items: [{ producto_id: 1, sku: 'HMA-001', nombre: 'Martillo', cantidad: 2, precio_unitario: 189, stock_restante: 8 }],
    });

    const resultado = await new CatalogoHttp(url, 'clave-interna', 1000).descontar('v1', items, 'vendedor-1');

    expect(recibido.url).toBe('/inventario/descuentos');
    expect(recibido.headers?.['x-service-key']).toBe('clave-interna');
    expect(recibido.body).toEqual({ venta_ref: 'v1', usuario_ref: 'vendedor-1', items: [{ producto_id: 1, cantidad: 2 }] });
    expect(resultado).toEqual({
      tipo: 'ok',
      repetido: false,
      items: [{ productoId: 1, sku: 'HMA-001', nombre: 'Martillo', cantidad: 2, precioUnitario: 189, stockRestante: 8 }],
    });
  });

  it('un 409 STOCK_INSUFICIENTE es un rechazo con lo disponible', async () => {
    const { url } = await catalogoQueResponde(409, {
      error: { codigo: 'STOCK_INSUFICIENTE', mensaje: 'No alcanza', producto_id: 1, solicitado: 2, disponible: 1 },
    });
    const resultado = await new CatalogoHttp(url, 'k', 1000).descontar('v1', items, 'u');
    expect(resultado).toEqual({
      tipo: 'rechazo',
      status: 409,
      codigo: 'STOCK_INSUFICIENTE',
      mensaje: 'No alcanza',
      productoId: 1,
      solicitado: 2,
      disponible: 1,
    });
  });

  it('un 404 PRODUCTO_NO_ENCONTRADO es un rechazo', async () => {
    const { url } = await catalogoQueResponde(404, { error: { codigo: 'PRODUCTO_NO_ENCONTRADO', mensaje: 'No existe', producto_id: 1 } });
    const resultado = await new CatalogoHttp(url, 'k', 1000).descontar('v1', items, 'u');
    expect(resultado).toMatchObject({ tipo: 'rechazo', status: 404, codigo: 'PRODUCTO_NO_ENCONTRADO' });
  });

  it.each([
    ['un 404 de una URL mal configurada', 404, '<html>Not found</html>'],
    ['un 401 por una clave interna distinta', 401, { error: { codigo: 'CLAVE_SERVICIO_INVALIDA', mensaje: 'x' } }],
    ['un 503 con la base caída', 503, { error: { codigo: 'BD_NO_DISPONIBLE', mensaje: 'x' } }],
  ])('%s no rechaza la venta: el catálogo se considera no disponible', async (_caso, status, cuerpo) => {
    const { url } = await catalogoQueResponde(status, cuerpo);
    await expect(new CatalogoHttp(url, 'k', 1000).descontar('v1', items, 'u')).rejects.toBeInstanceOf(CatalogoNoDisponibleError);
  });

  it('si tarda más que el límite, se considera no disponible', async () => {
    const { url } = await catalogoQueResponde(200, { items: [] }, 500);
    await expect(new CatalogoHttp(url, 'k', 100).descontar('v1', items, 'u')).rejects.toBeInstanceOf(CatalogoNoDisponibleError);
  });

  it('si no hay nadie escuchando, se considera no disponible', async () => {
    await expect(new CatalogoHttp('http://127.0.0.1:1', 'k', 1000).descontar('v1', items, 'u')).rejects.toBeInstanceOf(
      CatalogoNoDisponibleError,
    );
  });
});
