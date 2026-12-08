import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import cors from 'cors';
import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { createProxyMiddleware } from 'http-proxy-middleware';
import type { Config, Servicio } from './config';
import { verificarToken, type Claims } from './jwt';
import { resolverRegla, rolPermitido, type Regla } from './reglas';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      regla?: Regla;
      usuario?: Claims;
    }
  }
}

function responderError(res: Response | ServerResponse, status: number, codigo: string, mensaje: string): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify({ error: { codigo, mensaje } }));
}

/** Asigna un identificador a cada petición para seguirla en los logs de todos los servicios. */
const idDePeticion: RequestHandler = (req, res, next) => {
  const id = req.get('x-request-id')?.slice(0, 100) || randomUUID();
  req.headers['x-request-id'] = id;
  res.setHeader('X-Request-Id', id);
  next();
};

/** Valida el JWT y el rol contra la tabla de reglas antes de reenviar la petición. */
function autorizar(jwtSecret: string): RequestHandler {
  return (req, res, next) => {
    const resolucion = resolverRegla(req.method, req.path);
    if (resolucion.tipo === 'no-encontrada') return responderError(res, 404, 'RUTA_NO_ENCONTRADA', 'La ruta no existe');
    if (resolucion.tipo === 'metodo-no-permitido') {
      return responderError(res, 405, 'METODO_NO_PERMITIDO', 'El método no está permitido en esta ruta');
    }

    const { regla } = resolucion;
    req.regla = regla;
    if (regla.acceso === 'PUBLICO') return next();

    const [esquema, token] = (req.get('authorization') ?? '').split(' ');
    if (esquema !== 'Bearer' || !token) return responderError(res, 401, 'NO_AUTENTICADO', 'Falta el token de acceso');
    try {
      req.usuario = verificarToken(token, jwtSecret);
    } catch {
      return responderError(res, 401, 'NO_AUTENTICADO', 'El token no es válido o ya expiró');
    }
    if (!rolPermitido(regla.acceso, req.usuario.rol)) {
      return responderError(res, 403, 'SIN_PERMISO', 'Tu rol no tiene permiso para esta operación');
    }
    next();
  };
}

function limitador(porMinuto: number, mensaje: string): RequestHandler {
  return rateLimit({
    windowMs: 60_000,
    limit: porMinuto,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => responderError(res, 429, 'DEMASIADAS_PETICIONES', mensaje),
  });
}

async function revisarSalud(base: string, timeoutMs: number) {
  const inicio = Date.now();
  try {
    const respuesta = await fetch(`${base}/health`, { signal: AbortSignal.timeout(timeoutMs) });
    const cuerpo = (await respuesta.json().catch(() => ({}))) as Record<string, unknown>;
    return { estado: respuesta.ok ? 'up' : 'down', http: respuesta.status, ms: Date.now() - inicio, detalle: cuerpo };
  } catch (error) {
    return { estado: 'down', ms: Date.now() - inicio, detalle: (error as Error).message };
  }
}

export function crearApp(config: Config): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // Render pone un proxy delante; así req.ip es la IP real del cliente
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      allowedHeaders: ['Authorization', 'Content-Type', 'Idempotency-Key', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
      maxAge: 600,
    }),
  );
  app.use(idDePeticion);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', servicio: 'api-gateway', hora: new Date().toISOString() });
  });

  // HU-02: revisa en paralelo el /health de los cinco servicios (despierta a los que duermen).
  app.get('/health/all', async (_req, res) => {
    const nombres = Object.keys(config.servicios) as Servicio[];
    const resultados = await Promise.all(nombres.map((n) => revisarSalud(config.servicios[n], config.healthTimeoutMs)));
    const servicios = Object.fromEntries(nombres.map((n, i) => [n, resultados[i]]));
    const todosArriba = resultados.every((r) => r.estado === 'up');
    res.status(todosArriba ? 200 : 503).json({
      status: todosArriba ? 'ok' : 'degradado',
      gateway: 'up',
      servicios,
    });
  });

  const proxy = createProxyMiddleware<Request, Response>({
    router: (req) => config.servicios[req.regla!.servicio],
    changeOrigin: true,
    xfwd: true,
    proxyTimeout: config.proxyTimeoutMs,
    timeout: config.proxyTimeoutMs,
    on: {
      proxyReq: (proxyReq, req) => {
        // Solo el gateway conoce la clave interna; se sobrescribe cualquier valor que mande el cliente.
        proxyReq.setHeader('X-Service-Key', config.serviceKey);
        proxyReq.setHeader('X-Request-Id', String(req.headers['x-request-id']));
      },
      error: (error, req, res) => {
        const codigo = (error as NodeJS.ErrnoException).code ?? '';
        const agotado = ['ETIMEDOUT', 'ECONNRESET', 'ESOCKETTIMEDOUT'].includes(codigo);
        const servicio = (req as Request).regla?.servicio ?? 'desconocido';
        console.error(`[gateway] error al llamar a ${servicio}: ${codigo || error.message}`);
        if ('setHeader' in res) {
          responderError(
            res as ServerResponse<IncomingMessage>,
            agotado ? 504 : 502,
            agotado ? 'SERVICIO_SIN_RESPUESTA' : 'SERVICIO_NO_DISPONIBLE',
            `El servicio de ${servicio} no respondió. Intenta de nuevo en un momento.`,
          );
        } else {
          res.destroy();
        }
      },
    },
  });

  app.post('/api/auth/login', limitador(config.limiteLoginPorMinuto, 'Demasiados intentos de inicio de sesión. Espera un minuto.'));
  app.use('/api', limitador(config.limitePorMinuto, 'Demasiadas peticiones. Espera un minuto.'), autorizar(config.jwtSecret), proxy);

  app.use((_req, res) => responderError(res, 404, 'RUTA_NO_ENCONTRADA', 'La ruta no existe'));
  return app;
}
