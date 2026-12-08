import {expect, it, vi} from 'vitest';
import {crearEntorno} from './entorno';
import {VentaService} from '../src/services/VentaService';
import {iniciarReconciliacion} from '../src/services/reconciliar';

it('recupera la venta pendiente después de que regresa el catálogo', async () => {
  const {catalogo, ventas, vender} = crearEntorno();
  catalogo.caido = true;
  const respuesta = await vender([{producto_id:1,cantidad:2}]);
  expect(respuesta.status).toBe(202);
  catalogo.caido = false;
  vi.useFakeTimers();
  const detener = iniciarReconciliacion(ventas, new VentaService(ventas, catalogo));
  try {
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await ventas.buscarPorId(respuesta.body.id))?.estado).toBe('CONFIRMADA');
    expect(catalogo.productos.get(1)?.stock).toBe(8);
  } finally {
    detener();
    vi.useRealTimers();
  }
});
