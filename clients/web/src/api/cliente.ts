import { Capacitor } from '@capacitor/core';
import type { RespuestaLogin } from '../auth/tipos';
import type {
  Categoria,
  DatosProducto,
  Existencias,
  NuevaVenta,
  Pagina,
  Producto,
  Proveedor,
  Referencia,
  Venta,
} from './tipos';

export const esAndroid = Capacitor.getPlatform() === 'android';
const BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api').replace(/\/+$/, '');

/** Error que devuelve el gateway con la forma { error: { codigo, mensaje, ...detalles } }. */
export class ErrorApi extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensaje: string,
    /** El objeto "error" completo: trae campos como disponible, producto_id o detalles por campo. */
    readonly datos: Record<string, unknown> = {},
  ) {
    super(mensaje);
    this.name = 'ErrorApi';
  }

  /** Errores de validación por campo (400 DATOS_INVALIDOS) o el campo de un 409, como SKU duplicado. */
  porCampo(): Record<string, string> {
    const resultado: Record<string, string> = {};
    const detalles = this.datos.detalles as { campo: string; mensaje: string }[] | undefined;
    for (const d of detalles ?? []) resultado[d.campo] = d.mensaje;
    if (typeof this.datos.campo === 'string') resultado[this.datos.campo] = this.message;
    return resultado;
  }
}

export interface OpcionesPeticion {
  metodo?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  cuerpo?: unknown;
  token?: string | null;
  signal?: AbortSignal;
  encabezados?: Record<string, string>;
}

/** Respuesta completa: algunas pantallas necesitan el código HTTP (por ejemplo 202 = venta pendiente). */
export interface Respuesta<T> {
  status: number;
  datos: T;
}

/** Única puerta de salida del cliente web: todas las llamadas van al API Gateway. */
export async function pedirCompleto<T>(
  ruta: string,
  { metodo = 'GET', cuerpo, token, signal, encabezados }: OpcionesPeticion = {},
): Promise<Respuesta<T>> {
  const headers: Record<string, string> = { Accept: 'application/json', ...encabezados };
  if (cuerpo !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let respuesta: Response;
  try {
    respuesta = await fetch(`${esAndroid ? (localStorage.getItem("nexoventas.gateway") || BASE) : BASE}${ruta}`, {
      method: metodo,
      headers,
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') throw error;
    throw new ErrorApi(0, 'SIN_CONEXION', 'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.');
  }

  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    const error = (datos?.error ?? {}) as Record<string, unknown>;
    throw new ErrorApi(
      respuesta.status,
      typeof error.codigo === 'string' ? error.codigo : 'ERROR',
      typeof error.mensaje === 'string' ? error.mensaje : `El servidor respondió con el error ${respuesta.status}`,
      error,
    );
  }
  return { status: respuesta.status, datos: datos as T };
}

export async function pedir<T>(ruta: string, opciones: OpcionesPeticion = {}): Promise<T> {
  return (await pedirCompleto<T>(ruta, opciones)).datos;
}

export const api = {
  login: (email: string, password: string) =>
    pedir<RespuestaLogin>('/auth/login', { metodo: 'POST', cuerpo: { email, password } }),
};

export type Pedidor = <T>(ruta: string, opciones?: OpcionesPeticion) => Promise<Respuesta<T>>;

export interface FiltroProductos {
  q?: string;
  categoria_id?: number;
  pagina?: number;
  por_pagina?: number;
  incluir_inactivos?: boolean;
}

function consulta(parametros: object): string {
  const busqueda = new URLSearchParams();
  for (const [clave, valor] of Object.entries(parametros)) {
    if (valor !== undefined && valor !== null && valor !== '' && valor !== false) busqueda.set(clave, String(valor));
  }
  const texto = busqueda.toString();
  return texto ? `?${texto}` : '';
}

/** Operaciones del Sprint 2, ya con el token de la sesión (ver useApi). */
export function crearApi(pedidor: Pedidor) {
  const leer = async <T>(ruta: string, signal?: AbortSignal) => (await pedidor<T>(ruta, { signal })).datos;
  return {
    peticion: pedidor,
    productos: {
      buscar: (filtro: FiltroProductos, signal?: AbortSignal) => leer<Pagina<Producto>>(`/productos${consulta(filtro)}`, signal),
      crear: async (datos: DatosProducto) => (await pedidor<Producto>('/productos', { metodo: 'POST', cuerpo: datos })).datos,
      editar: async (id: number, cambios: Partial<DatosProducto> & { activo?: boolean }) =>
        (await pedidor<Producto>(`/productos/${id}`, { metodo: 'PATCH', cuerpo: cambios })).datos,
      darDeBaja: async (id: number) => (await pedidor<Producto>(`/productos/${id}`, { metodo: 'DELETE' })).datos,
    },
    categorias: (signal?: AbortSignal) => leer<Categoria[]>('/categorias', signal),
    marcas: (signal?: AbortSignal) => leer<Referencia[]>('/marcas', signal),
    proveedores: (signal?: AbortSignal) => leer<Proveedor[]>('/proveedores', signal),
    inventario: {
      bajo: (pagina = 1, signal?: AbortSignal) => leer<Pagina<Producto>>(`/inventario/bajo${consulta({ pagina })}`, signal),
      registrarEntrada: async (productoId: number, cantidad: number) =>
        (
          await pedidor<Existencias>('/inventario/entradas', {
            metodo: 'POST',
            cuerpo: { producto_id: productoId, cantidad },
          })
        ).datos,
    },
    ventas: {
      /** La misma clave en cada reintento evita registrar dos veces la misma venta. */
      registrar: (venta: NuevaVenta, claveIdempotencia: string) =>
        pedidor<Venta>('/ventas', { metodo: 'POST', cuerpo: venta, encabezados: { 'Idempotency-Key': claveIdempotencia } }),
    },
  };
}

export type ApiNexo = ReturnType<typeof crearApi>;
