import { describe, expect, it } from 'vitest';
import { calcularTotales } from '../src/domain/venta';
import { crearEntorno } from './entorno';

describe('HU-12 · Registrar una venta', () => {
  it('PS-01: con stock suficiente la venta queda CONFIRMADA, con el vendedor del JWT y el precio del catálogo', async () => {
    const { vender, catalogo } = crearEntorno();

    const res = await vender([{ producto_id: 1, cantidad: 3 }], { cliente: { nombre: 'Ferretería Juárez', cp: '44100' } });

    expect(res.status).toBe(201);
    expect(res.headers.location).toBe(`/ventas/${res.body.id}`);
    expect(res.body).toMatchObject({
      estado: 'CONFIRMADA',
      vendedor: { id: 'vendedor-1', nombre: 'Víctor Vendedor' },
      cliente: { nombre: 'Ferretería Juárez', cp: '44100' },
      items: [{ producto_id: 1, sku: 'HMA-001', cantidad: 3, precio_unitario: 189, subtotal: 567 }],
      total: 567,
      moneda: 'MXN',
    });
    expect(res.body.folio).toMatch(/^V-\d{8}-[A-Z0-9]{6}$/);
    expect(res.body.confirmado_en).toBeTruthy();
    expect(catalogo.productos.get(1)!.stock).toBe(7);
    expect(catalogo.llamadas[0]).toMatchObject({ ventaRef: res.body.id, usuarioRef: 'vendedor-1' });
  });

  it('los precios incluyen IVA: el total es la suma y el subtotal y el IVA se desglosan', async () => {
    const { vender } = crearEntorno();
    const res = await vender([
      { producto_id: 1, cantidad: 3 },
      { producto_id: 2, cantidad: 1 },
    ]);
    // 3 × 189.00 + 1 × 129.50 = 696.50; 696.50 / 1.16 = 600.43; IVA = 96.07
    expect([res.body.subtotal, res.body.iva, res.body.total]).toEqual([600.43, 96.07, 696.5]);
    expect(calcularTotales([{ precioUnitario: 0.1, cantidad: 3 }]).total).toBe(0.3);
  });

  it('el cliente no puede mandar el precio, el vendedor ni el total', async () => {
    const { comoGateway } = crearEntorno();
    const conPrecio = await comoGateway('post', '/ventas').send({ items: [{ producto_id: 1, cantidad: 1, precio_unitario: 1 }] });
    const conVendedor = await comoGateway('post', '/ventas').send({ items: [{ producto_id: 1, cantidad: 1 }], vendedor: { id: 'otro' } });
    const conTotal = await comoGateway('post', '/ventas').send({ items: [{ producto_id: 1, cantidad: 1 }], total: 1 });

    expect([conPrecio.status, conVendedor.status, conTotal.status]).toEqual([400, 400, 400]);
    expect(conPrecio.body.error.codigo).toBe('DATOS_INVALIDOS');
  });

  it('valida que haya productos y cantidades enteras positivas', async () => {
    const { vender } = crearEntorno();
    const vacia = await vender([]);
    const cero = await vender([{ producto_id: 1, cantidad: 0 }]);
    const decimal = await vender([{ producto_id: 1, cantidad: 1.5 }]);
    expect([vacia.status, cero.status, decimal.status]).toEqual([400, 400, 400]);
  });

  it('las líneas repetidas de un producto se suman en una sola', async () => {
    const { vender } = crearEntorno();
    const res = await vender([
      { producto_id: 1, cantidad: 2 },
      { producto_id: 1, cantidad: 1 },
    ]);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0]).toMatchObject({ producto_id: 1, cantidad: 3 });
  });

  it('HU-06: el Administrador y el Consultor no registran ventas', async () => {
    const { comoGateway } = crearEntorno();
    const admin = await comoGateway('post', '/ventas', 'ADMIN').send({ items: [{ producto_id: 1, cantidad: 1 }] });
    const consultor = await comoGateway('post', '/ventas', 'CONSULTOR').send({ items: [{ producto_id: 1, cantidad: 1 }] });
    expect([admin.status, consultor.status]).toEqual([403, 403]);
  });
});

describe('HU-13 · Impedir ventas mayores a las existencias', () => {
  it('PS-02: sin stock suficiente responde 409, el stock no cambia y la venta queda RECHAZADA', async () => {
    const { vender, catalogo, ventas } = crearEntorno();

    const res = await vender([
      { producto_id: 1, cantidad: 1 },
      { producto_id: 2, cantidad: 5 },
    ]);

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', producto_id: 2, solicitado: 5, disponible: 1 });
    expect(res.body.error.venta.estado).toBe('RECHAZADA');
    expect([catalogo.productos.get(1)!.stock, catalogo.productos.get(2)!.stock]).toEqual([10, 1]);
    const guardada = await ventas.buscarPorId(res.body.error.venta.id);
    expect(guardada).toMatchObject({ estado: 'RECHAZADA', motivoRechazo: { codigo: 'STOCK_INSUFICIENTE', disponible: 1 } });
  });

  it('un producto inexistente responde 404 y la venta queda RECHAZADA', async () => {
    const { vender, ventas } = crearEntorno();
    const res = await vender([{ producto_id: 999, cantidad: 1 }]);

    expect(res.status).toBe(404);
    expect(res.body.error.codigo).toBe('PRODUCTO_NO_ENCONTRADO');
    expect((await ventas.buscarPorId(res.body.error.venta.id))!.estado).toBe('RECHAZADA');
  });
});

describe('Idempotencia y recuperación de la saga', () => {
  it('PS-04: reenviar con la misma Idempotency-Key devuelve la misma venta y descuenta una sola vez', async () => {
    const { vender, catalogo, ventas } = crearEntorno();

    const primera = await vender([{ producto_id: 1, cantidad: 2 }], { clave: 'clave-venta-0001' });
    const reenvio = await vender([{ producto_id: 1, cantidad: 2 }], { clave: 'clave-venta-0001' });

    expect([primera.status, reenvio.status]).toEqual([201, 200]);
    expect(reenvio.body.id).toBe(primera.body.id);
    expect(catalogo.productos.get(1)!.stock).toBe(8);
    expect((await ventas.listar({}, { pagina: 1, porPagina: 10 })).total).toBe(1);
  });

  it('dos envíos simultáneos con la misma clave crean una sola venta', async () => {
    const { vender, catalogo, ventas } = crearEntorno();
    const [a, b] = await Promise.all([
      vender([{ producto_id: 1, cantidad: 2 }], { clave: 'clave-simultanea-01' }),
      vender([{ producto_id: 1, cantidad: 2 }], { clave: 'clave-simultanea-01' }),
    ]);

    expect(a.body.id).toBe(b.body.id);
    expect(catalogo.productos.get(1)!.stock).toBe(8);
    expect((await ventas.listar({}, { pagina: 1, porPagina: 10 })).total).toBe(1);
  });

  it('una venta rechazada se vuelve a responder igual, sin llamar otra vez al catálogo', async () => {
    const { vender, catalogo } = crearEntorno();
    await vender([{ producto_id: 2, cantidad: 5 }], { clave: 'clave-rechazada-1' });
    const reenvio = await vender([{ producto_id: 2, cantidad: 5 }], { clave: 'clave-rechazada-1' });

    expect(reenvio.status).toBe(409);
    expect(reenvio.body.error.codigo).toBe('STOCK_INSUFICIENTE');
    expect(catalogo.llamadas).toHaveLength(1);
  });

  it('otro vendedor no puede reutilizar una clave ajena', async () => {
    const { vender } = crearEntorno();
    await vender([{ producto_id: 1, cantidad: 1 }], { clave: 'clave-de-victor-1' });
    const ajena = await vender([{ producto_id: 1, cantidad: 1 }], { clave: 'clave-de-victor-1', sub: 'vendedor-2' });

    expect(ajena.status).toBe(409);
    expect(ajena.body.error.codigo).toBe('CLAVE_IDEMPOTENCIA_EN_USO');
  });

  it('si el catálogo no responde, la venta queda PENDIENTE (202) y el reintento la confirma', async () => {
    const { vender, catalogo } = crearEntorno();
    catalogo.caido = true;

    const pendiente = await vender([{ producto_id: 15, cantidad: 1 }], { clave: 'clave-sin-red-001' });
    expect(pendiente.status).toBe(202);
    expect(pendiente.body).toMatchObject({ estado: 'PENDIENTE', total: null });

    catalogo.caido = false;
    const reintento = await vender([{ producto_id: 15, cantidad: 1 }], { clave: 'clave-sin-red-001' });
    expect(reintento.status).toBe(200);
    expect(reintento.body).toMatchObject({ id: pendiente.body.id, estado: 'CONFIRMADA', total: 749 });
    expect(catalogo.productos.get(15)!.stock).toBe(11);
  });

  it('una Idempotency-Key con caracteres no permitidos responde 400', async () => {
    const { vender } = crearEntorno();
    const res = await vender([{ producto_id: 1, cantidad: 1 }], { clave: 'corta' });
    expect(res.status).toBe(400);
  });
});

describe('Consulta de ventas', () => {
  it('el Vendedor ve solo las suyas; el Administrador y el Consultor ven todas', async () => {
    const { vender, comoGateway } = crearEntorno();
    const deVictor = await vender([{ producto_id: 1, cantidad: 1 }]);
    await vender([{ producto_id: 1, cantidad: 1 }], { sub: 'vendedor-2' });

    const propias = await comoGateway('get', '/ventas', 'VENDEDOR');
    const admin = await comoGateway('get', '/ventas', 'ADMIN', 'admin-1');
    const consultor = await comoGateway('get', '/ventas?estado=CONFIRMADA', 'CONSULTOR', 'consultor-1');

    expect(propias.body.datos.map((v: { id: string }) => v.id)).toEqual([deVictor.body.id]);
    expect([admin.body.total, consultor.body.total]).toEqual([2, 2]);
    expect(admin.body).toMatchObject({ pagina: 1, por_pagina: 20, paginas: 1 });
  });

  it('un Vendedor no puede abrir la venta de otro (404)', async () => {
    const { vender, comoGateway } = crearEntorno();
    const ajena = await vender([{ producto_id: 1, cantidad: 1 }], { sub: 'vendedor-2' });

    const vendedor = await comoGateway('get', `/ventas/${ajena.body.id}`, 'VENDEDOR');
    const admin = await comoGateway('get', `/ventas/${ajena.body.id}`, 'ADMIN', 'admin-1');

    expect(vendedor.status).toBe(404);
    expect(admin.status).toBe(200);
    expect(admin.body.folio).toBe(ajena.body.folio);
  });
});
