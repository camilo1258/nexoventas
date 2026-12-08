import { z } from 'zod';
import { ESTADOS } from '../domain/venta';

const textoOpcional = (max: number) => z.string().trim().min(1).max(max).optional();

/**
 * Cuerpo de POST /ventas. Es estricto: si el cliente manda precio, vendedor o total, se rechaza
 * con 400, porque el precio sale del catálogo y el vendedor del JWT.
 */
export const esquemaNuevaVenta = z.strictObject({
  items: z
    .array(
      z.strictObject({
        producto_id: z.number().int().positive(),
        cantidad: z.number().int().min(1).max(999),
      }),
    )
    .min(1, 'La venta necesita al menos un producto')
    .max(50),
  cliente: z
    .strictObject({
      nombre: textoOpcional(120),
      cp: z.string().regex(/^\d{5}$/, 'El código postal tiene 5 dígitos').optional(),
      ciudad: textoOpcional(80),
      entidad: textoOpcional(80),
    })
    .optional(),
});

/** Encabezado Idempotency-Key: el cliente lo genera una vez por venta y lo repite en cada reintento. */
export const esquemaClaveIdempotencia = z
  .string()
  .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Idempotency-Key debe tener de 8 a 100 letras, números, guiones o guiones bajos');

export const esquemaFiltroVentas = z.object({
  estado: z.enum(ESTADOS).optional(),
  pagina: z.coerce.number().int().min(1).default(1),
  por_pagina: z.coerce.number().int().min(1).max(100).default(20),
});
