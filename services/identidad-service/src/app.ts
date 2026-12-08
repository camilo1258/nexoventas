import express, { type Express } from 'express';
import { errores } from './domain/errores';
import { autenticar, exigirClaveDeServicio, manejarErrores, registrarPeticiones, requerirRol } from './http/middleware';
import { rutasAuth, rutasRoles, rutasUsuarios } from './http/rutas';
import type { Repositorios } from './repositories/contratos';
import type { Hasher } from './seguridad/hasher';
import { AuthService } from './services/AuthService';
import { UsuarioService } from './services/UsuarioService';

export interface Dependencias {
  repositorios: Repositorios;
  hasher: Hasher;
  jwtSecret: string;
  jwtExpiraEnSegundos: number;
  serviceKey: string;
  estadoBd: () => 'up' | 'down' | 'memoria';
  registrar?: boolean;
}

/** Construye la app sin abrir puertos ni conexiones, para poder probarla con Supertest. */
export function crearApp(d: Dependencias): Express {
  const auth = new AuthService(d.repositorios.usuarios, d.repositorios.roles, d.hasher, {
    jwtSecret: d.jwtSecret,
    expiraEnSegundos: d.jwtExpiraEnSegundos,
  });
  const usuarios = new UsuarioService(d.repositorios.usuarios, d.repositorios.roles, d.hasher);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  if (d.registrar) app.use(registrarPeticiones('identidad'));
  app.use(express.json({ limit: '100kb' }));

  // Público: lo usan el health check de Render y GET /health/all del gateway.
  app.get('/health', (_req, res) => {
    const bd = d.estadoBd();
    res.status(bd === 'down' ? 503 : 200).json({
      status: bd === 'down' ? 'degradado' : 'ok',
      servicio: 'identidad-service',
      bd,
      hora: new Date().toISOString(),
    });
  });

  app.use(exigirClaveDeServicio(d.serviceKey));
  app.use('/auth', rutasAuth(auth, d.jwtSecret));
  app.use('/usuarios', autenticar(d.jwtSecret), requerirRol('ADMIN'), rutasUsuarios(usuarios));
  app.use('/roles', autenticar(d.jwtSecret), requerirRol('ADMIN'), rutasRoles(usuarios));

  app.use((_req, _res, next) => next(errores.rutaNoEncontrada()));
  app.use(manejarErrores);
  return app;
}
