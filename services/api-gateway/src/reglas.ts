import type { Servicio } from './config';

export const ROLES = ['ADMIN', 'VENDEDOR', 'CONSULTOR'] as const;
export type Rol = (typeof ROLES)[number];

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** PUBLICO: sin token. AUTENTICADO: cualquier rol. Lista: solo esos roles. */
export type Acceso = 'PUBLICO' | 'AUTENTICADO' | readonly Rol[];

export interface Regla {
  servicio: Servicio;
  metodos: readonly Metodo[];
  ruta: RegExp;
  acceso: Acceso;
}

const ESCRITURA: readonly Metodo[] = ['POST', 'PUT', 'PATCH', 'DELETE'];
const TODOS: readonly Metodo[] = ['GET', ...ESCRITURA];

/**
 * Tabla de enrutamiento y permisos. Sigue la matriz de roles del anteproyecto (sección 1).
 * Las rutas internas entre servicios (POST /inventario/descuentos y /inventario/devoluciones) no aparecen aquí,
 * así que el gateway responde 404 si un cliente intenta llamarlas.
 * Se evalúan en orden y gana la primera que coincide en ruta y método.
 */
export const REGLAS: readonly Regla[] = [
  // identidad-service · CU1 y CU3
  { servicio: 'identidad', metodos: ['POST'], ruta: /^\/auth\/login\/?$/, acceso: 'PUBLICO' },
  { servicio: 'identidad', metodos: ['GET'], ruta: /^\/auth\/me\/?$/, acceso: 'AUTENTICADO' },
  { servicio: 'identidad', metodos: TODOS, ruta: /^\/usuarios(\/.*)?$/, acceso: ['ADMIN'] },
  { servicio: 'identidad', metodos: ['GET'], ruta: /^\/roles\/?$/, acceso: ['ADMIN'] },

  // catalogo-service · CU2
  { servicio: 'catalogo', metodos: ['GET'], ruta: /^\/(productos|categorias|marcas)(\/.*)?$/, acceso: 'AUTENTICADO' },
  { servicio: 'catalogo', metodos: ESCRITURA, ruta: /^\/productos(\/.*)?$/, acceso: ['ADMIN'] },
  { servicio: 'catalogo', metodos: ['GET'], ruta: /^\/proveedores\/?$/, acceso: ['ADMIN'] },
  { servicio: 'catalogo', metodos: ['GET'], ruta: /^\/inventario\/movimientos\/?$/, acceso: ['ADMIN'] },
  { servicio: 'catalogo', metodos: ['GET'], ruta: /^\/inventario(\/.*)?$/, acceso: 'AUTENTICADO' },
  { servicio: 'catalogo', metodos: ['POST'], ruta: /^\/inventario\/entradas\/?$/, acceso: ['ADMIN'] },

  // ventas-service · CU4 (el servicio filtra para que el Vendedor vea solo sus ventas)
  { servicio: 'ventas', metodos: ['GET'], ruta: /^\/ventas(\/.*)?$/, acceso: 'AUTENTICADO' },
  { servicio: 'ventas', metodos: ['POST'], ruta: /^\/ventas\/?$/, acceso: ['VENDEDOR'] },
  { servicio: 'ventas', metodos: ['POST'], ruta: /^\/ventas\/[^/]+\/cancelar\/?$/, acceso: ['ADMIN'] },
  { servicio: 'ventas', metodos: ['GET'], ruta: /^\/codigos-postales\/[^/]+\/?$/, acceso: ['ADMIN', 'VENDEDOR'] },

  // analitica-service · CU5 y agente de IA
  { servicio: 'analitica', metodos: ['GET', 'POST'], ruta: /^\/(reportes|consultas)(\/.*)?$/, acceso: ['ADMIN', 'CONSULTOR'] },
  { servicio: 'analitica', metodos: ['POST'], ruta: /^\/asistente\/reabastecimiento\/?$/, acceso: ['ADMIN'] },
  { servicio: 'analitica', metodos: ['POST'], ruta: /^\/asistente(\/.*)?$/, acceso: ['ADMIN', 'VENDEDOR'] },
];

/** Rutas que solo usa ventas-service para la saga; para un cliente no existen. */
export const RUTAS_INTERNAS: readonly RegExp[] = [/^\/inventario\/(descuentos|devoluciones)(\/.*)?$/];

export type Resolucion = { tipo: 'ok'; regla: Regla } | { tipo: 'metodo-no-permitido' } | { tipo: 'no-encontrada' };

export function resolverRegla(metodo: string, ruta: string, reglas: readonly Regla[] = REGLAS): Resolucion {
  if (RUTAS_INTERNAS.some((interna) => interna.test(ruta))) return { tipo: 'no-encontrada' };
  const porRuta = reglas.filter((r) => r.ruta.test(ruta));
  if (porRuta.length === 0) return { tipo: 'no-encontrada' };
  const regla = porRuta.find((r) => (r.metodos as readonly string[]).includes(metodo));
  return regla ? { tipo: 'ok', regla } : { tipo: 'metodo-no-permitido' };
}

export function rolPermitido(acceso: Acceso, rol: Rol): boolean {
  if (acceso === 'PUBLICO' || acceso === 'AUTENTICADO') return true;
  return acceso.includes(rol);
}
