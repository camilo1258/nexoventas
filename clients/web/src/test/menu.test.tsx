import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { CLAVE_SESION } from '../auth/AuthContext';
import { renderizarApp, sesionDe } from './utilidades';

const opcionesDelMenu = () =>
  within(screen.getByRole('navigation', { name: 'Menú principal' }))
    .getAllByRole('link')
    .map((enlace) => enlace.textContent);

describe('HU-07 · Menú según el rol', () => {
  it('PC-02: el Consultor no ve la opción de crear productos ni las de otros roles', () => {
    renderizarApp('/', sesionDe('CONSULTOR'));

    expect(opcionesDelMenu()).toEqual(['Inicio', 'Catálogo', 'Ventas', 'Reportes', 'Consultas avanzadas']);
    expect(screen.queryByRole('link', { name: 'Gestionar productos' })).not.toBeInTheDocument();
  });

  it('el Vendedor ve registrar venta, sus ventas y el asistente', () => {
    renderizarApp('/', sesionDe('VENDEDOR'));
    expect(opcionesDelMenu()).toEqual(['Inicio', 'Catálogo', 'Registrar venta', 'Mis ventas', 'Asistente IA']);
  });

  it('el Administrador ve la gestión completa, pero no registra ventas', () => {
    renderizarApp('/', sesionDe('ADMIN'));
    expect(opcionesDelMenu()).toEqual([
      'Inicio',
      'Catálogo',
      'Gestionar productos',
      'Inventario',
      'Ventas',
      'Usuarios',
      'Reportes',
      'Consultas avanzadas',
      'Asistente IA',
    ]);
  });

  it('si un Consultor escribe la dirección de Usuarios, ve "Sin permiso"', () => {
    renderizarApp('/usuarios', sesionDe('CONSULTOR'));
    expect(screen.getByRole('heading', { name: 'Sin permiso' })).toBeInTheDocument();
  });

  it('cerrar sesión borra la sesión y vuelve al login', async () => {
    renderizarApp('/', sesionDe('ADMIN'));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(sessionStorage.getItem(CLAVE_SESION)).toBeNull();
  });

  it('una sesión vencida se descarta al abrir la app', () => {
    renderizarApp('/', { ...sesionDe('ADMIN'), expiraEn: Date.now() - 1000 });
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
  });
});
