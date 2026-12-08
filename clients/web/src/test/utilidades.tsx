import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { vi } from 'vitest';
import type { Pagina, Producto } from '../api/tipos';
import { App } from '../App';
import { AuthProvider, CLAVE_SESION } from '../auth/AuthContext';
import { NOMBRE_ROL, type Rol, type Sesion } from '../auth/tipos';

export function sesionDe(rol: Rol): Sesion {
  return {
    token: `token-${rol}`,
    usuario: { id: 'u1', nombre: `Prueba ${NOMBRE_ROL[rol]}`, email: 'prueba@nexoventas.test', rol: { id: 'r1', nombre: rol } },
    expiraEn: Date.now() + 3_600_000,
  };
}

/** Monta la app completa en una ruta, opcionalmente con una sesión ya iniciada. */
export function renderizarApp(ruta = '/', sesion?: Sesion) {
  if (sesion) sessionStorage.setItem(CLAVE_SESION, JSON.stringify(sesion));
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );
}

export function respuestaJson(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
}

type Manejador = (url: URL, init: RequestInit) => Response | Promise<Response>;

/**
 * Simula el API Gateway: cada clave es "MÉTODO /ruta" (sin /api ni la consulta). Las peticiones
 * quedan en `llamadas` para revisar qué mandó la pantalla.
 */
export function simularApi(manejadores: Record<string, Manejador | unknown>) {
  const llamadas: { metodo: string; ruta: string; url: URL; cuerpo: unknown; headers: Record<string, string> }[] = [];
  const fetchFalso = vi.fn(async (entrada: string, init: RequestInit = {}) => {
    const url = new URL(entrada, window.location.origin);
    const metodo = init.method ?? 'GET';
    const ruta = url.pathname.replace(/^\/api/, '');
    llamadas.push({
      metodo,
      ruta,
      url,
      cuerpo: init.body ? JSON.parse(String(init.body)) : undefined,
      headers: (init.headers ?? {}) as Record<string, string>,
    });
    const manejador = manejadores[`${metodo} ${ruta}`];
    if (manejador === undefined) return respuestaJson({ error: { codigo: 'RUTA_NO_ENCONTRADA', mensaje: ruta } }, 404);
    if (typeof manejador === 'function') return (manejador as Manejador)(url, init);
    // Una Response solo se puede leer una vez: se clona para que sirva en cada petición.
    return manejador instanceof Response ? manejador.clone() : respuestaJson(manejador);
  });
  vi.stubGlobal('fetch', fetchFalso);
  return { fetchFalso, llamadas, de: (clave: string) => llamadas.filter((l) => `${l.metodo} ${l.ruta}` === clave) };
}

export function producto(parcial: Partial<Producto> & Pick<Producto, 'id' | 'sku' | 'nombre'>): Producto {
  return {
    descripcion: null,
    categoria: { id: 1, nombre: 'Herramientas manuales' },
    marca: { id: 1, nombre: 'Forja' },
    proveedor: null,
    precio_venta: 100,
    costo: null,
    stock: 10,
    stock_minimo: 3,
    stock_bajo: false,
    activo: true,
    ...parcial,
  };
}

export function pagina<T>(datos: T[], extra: Partial<Pagina<T>> = {}): Pagina<T> {
  return { datos, pagina: 1, por_pagina: 10, total: datos.length, paginas: datos.length ? 1 : 0, ...extra };
}

export const CATEGORIAS = [
  { id: 1, nombre: 'Herramientas manuales', descripcion: null },
  { id: 4, nombre: 'Plomería', descripcion: null },
];

export const MARTILLO = producto({ id: 1, sku: 'HMA-001', nombre: 'Martillo de uña 16 oz', precio_venta: 189, stock: 10 });
export const LLAVE = producto({
  id: 2,
  sku: 'PLO-005',
  nombre: 'Llave de paso 1/2 pulgada',
  categoria: { id: 4, nombre: 'Plomería' },
  precio_venta: 129.5,
  stock: 1,
  stock_minimo: 4,
  stock_bajo: true,
});
