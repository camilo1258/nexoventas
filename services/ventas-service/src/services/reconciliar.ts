import type { VentaRepository } from '../repositories/contratos';
import type { VentaService } from './VentaService';

/** Retoma las ventas pendientes aun cuando el vendedor haya cerrado su navegador. */
export function iniciarReconciliacion(ventas: VentaRepository, servicio: VentaService) {
  let enCurso = false;
  const timer = setInterval(async () => {
    if (enCurso) return;
    enCurso = true;
    try {
      let pagina = 1;
      const pendientes = [];
      // Recopila antes de cambiar estados para no saltar filas entre páginas.
      while (true) {
        const lote = await ventas.listar({ estado: 'PENDIENTE' }, { pagina, porPagina: 100 });
        pendientes.push(...lote.datos);
        if (pagina * 100 >= lote.total) break;
        pagina++;
      }
      for (const venta of pendientes) {
        try { await servicio.completar(venta, 200); }
        catch (error) { console.warn('Reconciliación', venta.folio, (error as Error).message); }
      }
    } catch (error) {
      console.warn('No se pudo consultar la cola de ventas', (error as Error).message);
    } finally {
      enCurso = false;
    }
  }, 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
