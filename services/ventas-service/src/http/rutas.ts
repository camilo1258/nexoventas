import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import type { Venta } from '../domain/venta';
import { requerirRol } from '../seguridad';
import type { VentaService } from '../services/VentaService';
import { esquemaClaveIdempotencia, esquemaFiltroVentas, esquemaNuevaVenta } from './esquemas';

/** Forma pública de una venta, en snake_case como el resto de la API. */
export function aVentaPublica(venta: Venta) {
  return {
    id: venta.id,
    folio: venta.folio,
    estado: venta.estado,
    vendedor: venta.vendedor,
    cliente: venta.cliente ?? null,
    items: venta.items.map((i) => ({
      producto_id: i.productoId,
      sku: i.sku ?? null,
      nombre: i.nombre ?? null,
      cantidad: i.cantidad,
      precio_unitario: i.precioUnitario ?? null,
      subtotal: i.subtotal ?? null,
    })),
    subtotal: venta.subtotal ?? null,
    iva: venta.iva ?? null,
    total: venta.total ?? null,
    moneda: venta.moneda,
    motivo_rechazo: venta.motivoRechazo
      ? {
          codigo: venta.motivoRechazo.codigo,
          mensaje: venta.motivoRechazo.mensaje,
          producto_id: venta.motivoRechazo.productoId ?? null,
          disponible: venta.motivoRechazo.disponible ?? null,
        }
      : null,
    creado_en: venta.creadoEn,
    confirmado_en: venta.confirmadoEn ?? null,
  };
}

export function rutasVentas(servicio: VentaService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const filtro = esquemaFiltroVentas.parse(req.query);
    const { datos, pagina, porPagina, total, paginas } = await servicio.listar(req.usuario!, {
      estado: filtro.estado,
      pagina: filtro.pagina,
      porPagina: filtro.por_pagina,
    });
    res.json({ datos: datos.map(aVentaPublica), pagina, por_pagina: porPagina, total, paginas });
  });

  router.get('/:id', async (req, res) => {
    res.json(aVentaPublica(await servicio.obtener(req.usuario!, req.params.id)));
  });

  // HU-12: solo el Vendedor registra ventas, así cada venta queda ligada a un vendedor concreto.
  router.post('/', requerirRol('VENDEDOR'), async (req, res) => {
    const encabezado = req.get('idempotency-key');
    const clave = encabezado === undefined ? randomUUID() : esquemaClaveIdempotencia.parse(encabezado);
    const datos = esquemaNuevaVenta.parse(req.body);

    const { venta, http } = await servicio.registrar(
      req.usuario!,
      {
        items: datos.items.map((i) => ({ productoId: i.producto_id, cantidad: i.cantidad })),
        cliente: datos.cliente,
      },
      clave,
    );
    if (http === 201) res.location(`/ventas/${venta.id}`);
    res.status(http).json(aVentaPublica(venta));
  });

  router.post('/:id/cancelar', requerirRol('ADMIN'), async (req, res) => {
    res.json(aVentaPublica(await servicio.cancelar(req.usuario!, String(req.params.id))));
  });

  return router;
}
