import { randomInt } from 'node:crypto';

export const ESTADOS = ['PENDIENTE', 'CONFIRMADA', 'RECHAZADA', 'CANCELADA'] as const;
export type EstadoVenta = (typeof ESTADOS)[number];

export const TASA_IVA = 0.16;

/** Lo que pide el vendedor: solo producto y cantidad. El precio nunca viene del cliente. */
export interface LineaPedida {
  productoId: number;
  cantidad: number;
}

/** Línea confirmada: sku, nombre y precio vienen de catalogo-service y se congelan en la venta. */
export interface ItemVenta extends LineaPedida {
  sku?: string;
  nombre?: string;
  precioUnitario?: number;
  subtotal?: number;
}

export interface Cliente {
  nombre?: string;
  cp?: string;
  ciudad?: string;
  entidad?: string;
}

export interface Vendedor {
  /** sub del JWT: el id del usuario en identidad-service. */
  id: string;
  nombre: string;
}

export interface MotivoRechazo {
  codigo: string;
  mensaje: string;
  productoId?: number;
  solicitado?: number;
  disponible?: number;
}

export interface Venta {
  id: string;
  folio: string;
  claveIdempotencia: string;
  estado: EstadoVenta;
  vendedor: Vendedor;
  cliente?: Cliente;
  items: ItemVenta[];
  subtotal?: number;
  iva?: number;
  total?: number;
  moneda: 'MXN';
  motivoRechazo?: MotivoRechazo;
  creadoEn: Date;
  confirmadoEn?: Date;
  actualizadoEn: Date;
}

/** Suma las líneas repetidas de un producto y las ordena por producto_id, igual que catalogo-service. */
export function consolidarLineas(lineas: LineaPedida[]): LineaPedida[] {
  const cantidades = new Map<number, number>();
  for (const { productoId, cantidad } of lineas) cantidades.set(productoId, (cantidades.get(productoId) ?? 0) + cantidad);
  return [...cantidades.entries()].sort(([a], [b]) => a - b).map(([productoId, cantidad]) => ({ productoId, cantidad }));
}

const centavos = (pesos: number) => Math.round(pesos * 100);

/**
 * Los precios del catálogo son precios al público y ya incluyen IVA, así que el total es la suma
 * de las líneas y el subtotal y el IVA se desglosan hacia atrás. Se calcula en centavos para no
 * arrastrar errores de punto flotante.
 */
export function calcularTotales(lineas: { precioUnitario: number; cantidad: number }[]) {
  const total = lineas.reduce((suma, l) => suma + centavos(l.precioUnitario) * l.cantidad, 0);
  const subtotal = Math.round(total / (1 + TASA_IVA));
  return { subtotal: subtotal / 100, iva: (total - subtotal) / 100, total: total / 100 };
}

export function subtotalDeLinea(precioUnitario: number, cantidad: number): number {
  return (centavos(precioUnitario) * cantidad) / 100;
}

const ALFABETO_FOLIO = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin 0/O ni 1/I para dictarlo sin confusiones

/** Folio legible para el ticket, por ejemplo V-20261125-K7Q2ZP. */
export function generarFolio(fecha = new Date()): string {
  const dia = fecha.toISOString().slice(0, 10).replaceAll('-', '');
  let sufijo = '';
  for (let i = 0; i < 6; i++) sufijo += ALFABETO_FOLIO[randomInt(ALFABETO_FOLIO.length)];
  return `V-${dia}-${sufijo}`;
}
