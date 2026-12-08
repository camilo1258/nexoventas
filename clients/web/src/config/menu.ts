import { ROLES, type Rol } from '../auth/tipos';

export interface OpcionMenu {
  ruta: string;
  etiqueta: string;
  descripcion: string;
  roles: readonly Rol[];
}

/** Menú por rol. Sigue la matriz de permisos del anteproyecto y coincide con las reglas del gateway. */
export const MENU: readonly OpcionMenu[] = [
  { ruta: '/', etiqueta: 'Inicio', descripcion: 'Resumen de tu cuenta', roles: ROLES },
  { ruta: '/catalogo', etiqueta: 'Catálogo', descripcion: 'Busca productos y consulta existencias', roles: ROLES },
  {
    ruta: '/productos',
    etiqueta: 'Gestionar productos',
    descripcion: 'Altas, bajas y cambios de productos',
    roles: ['ADMIN'],
  },
  { ruta: '/inventario', etiqueta: 'Inventario', descripcion: 'Entradas de mercancía y stock bajo', roles: ['ADMIN'] },
  { ruta: '/ventas/nueva', etiqueta: 'Registrar venta', descripcion: 'Captura una venta nueva', roles: ['VENDEDOR'] },
  { ruta: '/ventas', etiqueta: 'Ventas', descripcion: 'Consulta y cancela ventas', roles: ['ADMIN', 'CONSULTOR'] },
  { ruta: '/mis-ventas', etiqueta: 'Mis ventas', descripcion: 'Seguimiento de tus ventas', roles: ['VENDEDOR'] },
  { ruta: '/usuarios', etiqueta: 'Usuarios', descripcion: 'Usuarios, roles y accesos', roles: ['ADMIN'] },
  { ruta: '/reportes', etiqueta: 'Reportes', descripcion: 'Reportes de ventas en PDF y Excel', roles: ['ADMIN', 'CONSULTOR'] },
  {
    ruta: '/consultas',
    etiqueta: 'Consultas avanzadas',
    descripcion: 'Ventas por periodo, vendedor, categoría y entidad',
    roles: ['ADMIN', 'CONSULTOR'],
  },
  {
    ruta: '/asistente',
    etiqueta: 'Asistente IA',
    descripcion: 'Pregunta por productos, existencias y ventas cruzadas',
    roles: ['ADMIN', 'VENDEDOR'],
  },
];

export function menuPara(rol: Rol): OpcionMenu[] {
  return MENU.filter((opcion) => opcion.roles.includes(rol));
}
