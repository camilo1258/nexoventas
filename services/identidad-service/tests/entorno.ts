import request from 'supertest';
import { crearApp } from '../src/app';
import type { RolNombre } from '../src/domain/roles';
import type { Repositorios } from '../src/repositories/contratos';
import { RolRepositoryEnMemoria, UsuarioRepositoryEnMemoria } from '../src/repositories/memoria';
import { BcryptHasher } from '../src/seguridad/hasher';
import { asegurarUsuario, sembrarRolesBase } from '../src/semilla';

export const CLAVE = 'clave-interna-de-pruebas-0123456789';
export const SECRETO = 'secreto-jwt-de-pruebas-nexoventas-0123456789';
export const PASSWORD = 'Secreta123';

/** App de identidad con repositorios en memoria y tres usuarios, uno por rol. */
export async function crearEntorno() {
  const repositorios: Repositorios = { usuarios: new UsuarioRepositoryEnMemoria(), roles: new RolRepositoryEnMemoria() };
  const hasher = new BcryptHasher(4);
  await sembrarRolesBase(repositorios);

  const crear = (nombre: string, email: string, rol: RolNombre) =>
    asegurarUsuario(repositorios, hasher, { nombre, email, password: PASSWORD, rol });
  const admin = await crear('Ana Admin', 'admin@nexoventas.test', 'ADMIN');
  const vendedor = await crear('Víctor Vendedor', 'vendedor@nexoventas.test', 'VENDEDOR');
  const consultor = await crear('Carla Consultora', 'consultor@nexoventas.test', 'CONSULTOR');

  const app = crearApp({
    repositorios,
    hasher,
    jwtSecret: SECRETO,
    jwtExpiraEnSegundos: 3600,
    serviceKey: CLAVE,
    estadoBd: () => 'memoria',
  });

  const login = (email: string, password = PASSWORD) =>
    request(app).post('/auth/login').set('X-Service-Key', CLAVE).send({ email, password });

  const tokenDe = async (email: string, password = PASSWORD) => {
    const res = await login(email, password);
    if (res.status !== 200) throw new Error(`Login falló para ${email}: ${res.status}`);
    return res.body.token as string;
  };

  const rolId = async (nombre: RolNombre) => (await repositorios.roles.buscarPorNombre(nombre))!.id;

  /** Petición como la que envía el gateway: con clave interna y JWT. */
  const comoGateway = (token: string) => ({
    get: (url: string) => request(app).get(url).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token}`),
    post: (url: string) => request(app).post(url).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token}`),
    patch: (url: string) => request(app).patch(url).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token}`),
    put: (url: string) => request(app).put(url).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token}`),
    delete: (url: string) => request(app).delete(url).set('X-Service-Key', CLAVE).set('Authorization', `Bearer ${token}`),
  });

  return { app, repositorios, admin, vendedor, consultor, login, tokenDe, rolId, comoGateway };
}
