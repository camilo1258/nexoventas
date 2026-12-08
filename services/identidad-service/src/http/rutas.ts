import { Router } from 'express';
import type { AuthService } from '../services/AuthService';
import type { UsuarioService } from '../services/UsuarioService';
import {
  esquemaAsignarRol,
  esquemaEdicionUsuario,
  esquemaFiltroUsuarios,
  esquemaLogin,
  esquemaNuevoUsuario,
} from './esquemas';
import { autenticar } from './middleware';

/** /auth: el login es la única ruta que no pide JWT (sí pide la clave interna). */
export function rutasAuth(auth: AuthService, jwtSecret: string): Router {
  const router = Router();

  router.post('/login', async (req, res) => {
    const { email, password } = esquemaLogin.parse(req.body);
    res.json(await auth.login(email, password));
  });

  router.get('/me', autenticar(jwtSecret), async (req, res) => {
    res.json(await auth.perfil(req.usuario!.sub));
  });

  return router;
}

/** /usuarios: solo ADMIN (el filtro de rol se aplica en app.ts). */
export function rutasUsuarios(servicio: UsuarioService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { activo } = esquemaFiltroUsuarios.parse(req.query);
    res.json(await servicio.listar({ activo: activo === undefined ? undefined : activo === 'true' }));
  });

  router.get('/:id', async (req, res) => {
    res.json(await servicio.obtener(req.params.id));
  });

  router.post('/', async (req, res) => {
    res.status(201).json(await servicio.crear(esquemaNuevoUsuario.parse(req.body)));
  });

  router.patch('/:id', async (req, res) => {
    res.json(await servicio.editar(req.params.id, esquemaEdicionUsuario.parse(req.body), req.usuario!.sub));
  });

  router.delete('/:id', async (req, res) => {
    res.json(await servicio.desactivar(req.params.id, req.usuario!.sub));
  });

  router.put('/:id/rol', async (req, res) => {
    const { rolId } = esquemaAsignarRol.parse(req.body);
    res.json(await servicio.asignarRol(req.params.id, rolId, req.usuario!.sub));
  });

  return router;
}

export function rutasRoles(servicio: UsuarioService): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json(await servicio.listarRoles());
  });
  return router;
}
