import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CLAVE_SESION } from '../auth/AuthContext';
import { CATEGORIAS, pagina, renderizarApp, respuestaJson, simularApi } from './utilidades';

async function llenarYEnviar(email: string, password: string) {
  const usuario = userEvent.setup();
  await usuario.type(screen.getByLabelText('Correo'), email);
  await usuario.type(screen.getByLabelText('Contraseña'), password);
  await usuario.click(screen.getByRole('button', { name: 'Entrar' }));
}

describe('HU-03 y HU-07 · Inicio de sesión en el cliente web', () => {
  it('PC-01: con credenciales inválidas muestra el error y no cambia de pantalla', async () => {
    const fetchFalso = vi.fn().mockResolvedValue(
      respuestaJson({ error: { codigo: 'CREDENCIALES_INVALIDAS', mensaje: 'Correo o contraseña incorrectos' } }, 401),
    );
    vi.stubGlobal('fetch', fetchFalso);
    renderizarApp('/login');

    await llenarYEnviar('admin@nexoventas.test', 'equivocada');

    expect(await screen.findByRole('alert')).toHaveTextContent('Correo o contraseña incorrectos');
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Menú principal' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Contraseña')).toHaveValue('');
    expect(sessionStorage.getItem(CLAVE_SESION)).toBeNull();
    expect(fetchFalso).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/auth\/login$/),
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'admin@nexoventas.test', password: 'equivocada' }) }),
    );
  });

  it('con credenciales correctas guarda la sesión y muestra el menú del rol', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        respuestaJson({
          token: 'jwt-de-prueba',
          tipo: 'Bearer',
          expiraEn: 3600,
          usuario: { id: 'u2', nombre: 'Víctor Vendedor', email: 'vendedor@nexoventas.test', rol: { id: 'r2', nombre: 'VENDEDOR' } },
        }),
      ),
    );
    renderizarApp('/login');

    await llenarYEnviar('vendedor@nexoventas.test', 'Secreta123');

    const menu = await screen.findByRole('navigation', { name: 'Menú principal' });
    expect(within(menu).getByRole('link', { name: 'Registrar venta' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Hola, Víctor' })).toBeInTheDocument();
    expect(JSON.parse(sessionStorage.getItem(CLAVE_SESION)!).token).toBe('jwt-de-prueba');
  });

  it('si el gateway no responde, avisa que no hay conexión', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    renderizarApp('/login');

    await llenarYEnviar('admin@nexoventas.test', 'Secreta123');

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar con el servidor');
  });

  it('sin sesión, una ruta interna redirige al login', () => {
    renderizarApp('/usuarios');
    expect(screen.getByRole('heading', { name: 'Iniciar sesión' })).toBeInTheDocument();
  });

  const loginComo = (rol: 'ADMIN' | 'VENDEDOR') =>
    respuestaJson({
      token: `jwt-${rol}`,
      tipo: 'Bearer',
      expiraEn: 3600,
      usuario: { id: 'u9', nombre: 'Ana Prueba', email: 'ana@nexoventas.test', rol: { id: 'r9', nombre: rol } },
    });

  it('después del login regresa a la pantalla que se pidió si el rol puede usarla', async () => {
    simularApi({ 'POST /auth/login': loginComo('VENDEDOR'), 'GET /productos': pagina([]), 'GET /categorias': CATEGORIAS });
    renderizarApp('/ventas/nueva');

    await llenarYEnviar('ana@nexoventas.test', 'Secreta123');

    expect(await screen.findByRole('heading', { name: 'Registrar venta' })).toBeInTheDocument();
  });

  it('si entra otra persona sin permiso para esa pantalla, la manda al inicio y no a "sin permiso"', async () => {
    simularApi({ 'POST /auth/login': loginComo('ADMIN') });
    renderizarApp('/ventas/nueva');

    await llenarYEnviar('ana@nexoventas.test', 'Secreta123');

    expect(await screen.findByRole('heading', { name: 'Hola, Ana' })).toBeInTheDocument();
  });
});
