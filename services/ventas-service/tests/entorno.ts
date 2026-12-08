import jwt from 'jsonwebtoken';
import request from 'supertest';
import { crearApp } from '../src/app';
import { CatalogoNoDisponibleError, type CatalogoGateway, type ResultadoDescuento } from '../src/catalogo';
import { consolidarLineas, type LineaPedida } from '../src/domain/venta';
import { VentaRepositoryEnMemoria } from '../src/repositories/memoria';
import type { Rol } from '../src/seguridad';

export const SECRETO = 'secreto-jwt-de-pruebas-nexoventas-0123456789';
export const CLAVE = 'clave-interna-de-pruebas-0123456789';

export const token = (rol: Rol, sub = 'vendedor-1', nombre = 'Víctor Vendedor') =>
  jwt.sign({ rol, nombre }, SECRETO, {
    subject: sub,
    expiresIn: 3600,
    issuer: 'nexoventas-identidad',
    audience: 'nexoventas',
  });

interface ProductoFalso {
  sku: string;
  nombre: string;
  precio: number;
  stock: number;
}

/**
 * Imita a catalogo-service: descuenta todo o nada, rechaza con 409 o 404 y no descuenta dos veces
 * la misma venta. Con `caido` simula que no responde.
 */
export class CatalogoFalso implements CatalogoGateway {
  caido = false;
  readonly llamadas: { ventaRef: string; items: LineaPedida[]; usuarioRef: string }[] = [];
  private readonly descontadas = new Map<string, Extract<ResultadoDescuento, { tipo: 'ok' }>>();

  constructor(readonly productos: Map<number, ProductoFalso>) {}

  private devueltas = new Set<string>();
  async devolver(ref: string, items: LineaPedida[]) {
    if (!this.devueltas.has(ref)) {
      for (const i of items) this.productos.get(i.productoId)!.stock += i.cantidad;
      this.devueltas.add(ref);
    }
  }

  async descontar(ventaRef: string, items: LineaPedida[], usuarioRef: string): Promise<ResultadoDescuento> {
    this.llamadas.push({ ventaRef, items, usuarioRef });
    if (this.caido) throw new CatalogoNoDisponibleError('catalogo-service no respondió: timeout');

    const previa = this.descontadas.get(ventaRef);
    if (previa) return { ...previa, repetido: true };

    const lineas = consolidarLineas(items);
    for (const { productoId, cantidad } of lineas) {
      const producto = this.productos.get(productoId);
      if (!producto) {
        return { tipo: 'rechazo', status: 404, codigo: 'PRODUCTO_NO_ENCONTRADO', mensaje: `El producto ${productoId} no existe`, productoId };
      }
      if (producto.stock < cantidad) {
        return {
          tipo: 'rechazo',
          status: 409,
          codigo: 'STOCK_INSUFICIENTE',
          mensaje: `No hay existencias suficientes de ${producto.nombre}`,
          productoId,
          solicitado: cantidad,
          disponible: producto.stock,
        };
      }
    }
    const resultado = {
      tipo: 'ok' as const,
      repetido: false,
      items: lineas.map(({ productoId, cantidad }) => {
        const producto = this.productos.get(productoId)!;
        producto.stock -= cantidad;
        return { productoId, sku: producto.sku, nombre: producto.nombre, cantidad, precioUnitario: producto.precio, stockRestante: producto.stock };
      }),
    };
    this.descontadas.set(ventaRef, resultado);
    return resultado;
  }
}

export function crearEntorno() {
  const ventas = new VentaRepositoryEnMemoria();
  const catalogo = new CatalogoFalso(
    new Map([
      [1, { sku: 'HMA-001', nombre: 'Martillo de uña 16 oz', precio: 189, stock: 10 }],
      [2, { sku: 'PLO-005', nombre: 'Llave de paso 1/2 pulgada', precio: 129.5, stock: 1 }],
      [15, { sku: 'AUD-015', nombre: 'Audífonos BT-200', precio: 749, stock: 12 }],
    ]),
  );
  const app = crearApp({ jwtSecret: SECRETO, serviceKey: CLAVE, ventas, catalogo, estadoBd: () => 'memoria' });

  const comoGateway = (metodo: 'get' | 'post', ruta: string, rol: Rol = 'VENDEDOR', sub?: string) =>
    request(app)[metodo](ruta).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token(rol, sub)}`);

  const vender = (items: { producto_id: number; cantidad: number }[], opciones: { clave?: string; sub?: string; cliente?: object } = {}) => {
    const peticion = comoGateway('post', '/ventas', 'VENDEDOR', opciones.sub);
    if (opciones.clave) peticion.set('Idempotency-Key', opciones.clave);
    return peticion.send({ items, ...(opciones.cliente ? { cliente: opciones.cliente } : {}) });
  };

  return { app, ventas, catalogo, comoGateway, vender };
}
