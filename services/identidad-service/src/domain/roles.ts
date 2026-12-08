/** Los tres roles son fijos: el sistema no permite crear ni borrar roles. */
export const ROLES = ['ADMIN', 'VENDEDOR', 'CONSULTOR'] as const;

export type RolNombre = (typeof ROLES)[number];

export interface Rol {
  id: string;
  nombre: RolNombre;
  descripcion: string;
  permisos: string[];
}

export function esRol(valor: unknown): valor is RolNombre {
  return typeof valor === 'string' && (ROLES as readonly string[]).includes(valor);
}

/** Catálogo base de roles. Los permisos documentan la matriz de la sección 1 del anteproyecto. */
export const ROLES_BASE: ReadonlyArray<Omit<Rol, 'id'>> = [
  {
    nombre: 'ADMIN',
    descripcion: 'Administra usuarios, catálogo, inventario y ventas',
    permisos: [
      'usuarios:gestionar',
      'productos:gestionar',
      'productos:consultar',
      'inventario:entradas',
      'ventas:consultar_todas',
      'ventas:cancelar',
      'reportes:generar',
      'consultas:avanzadas',
      'asistente:usar',
      'asistente:reabastecimiento',
    ],
  },
  {
    nombre: 'VENDEDOR',
    descripcion: 'Registra ventas y consulta el catálogo y sus propias ventas',
    permisos: ['productos:consultar', 'ventas:registrar', 'ventas:consultar_propias', 'asistente:usar'],
  },
  {
    nombre: 'CONSULTOR',
    descripcion: 'Consulta ventas, genera reportes y hace consultas avanzadas',
    permisos: ['productos:consultar', 'ventas:consultar_todas', 'reportes:generar', 'consultas:avanzadas'],
  },
];
