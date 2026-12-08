import express, { type Express } from 'express';
import type { CatalogoGateway } from './catalogo';
import { rutasVentas } from './http/rutas';
import type { VentaRepository } from './repositories/contratos';
import { ErrorDeAplicacion, autenticar, requerirRol, exigirClaveDeServicio, manejarErrores } from './seguridad';
import { VentaService } from './services/VentaService';

export interface Dependencias {
  jwtSecret: string;
  serviceKey: string;
  ventas: VentaRepository;
  catalogo: CatalogoGateway;
  estadoBd: () => 'up' | 'down' | 'memoria';
}

/** Ensambla la app con sus dependencias (las pruebas pasan repositorios en memoria y un catálogo falso). */
export function crearApp(deps: Dependencias): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    const bd = deps.estadoBd();
    res.status(bd === 'down' ? 503 : 200).json({
      status: bd === 'down' ? 'degradado' : 'ok',
      servicio: 'ventas-service',
      bd,
      hora: new Date().toISOString(),
    });
  });

  app.use(exigirClaveDeServicio(deps.serviceKey));
  app.get('/codigos-postales/:cp', autenticar(deps.jwtSecret), requerirRol('ADMIN','VENDEDOR'), async (req, res) => {
    const cp = String(req.params.cp);
    if (!/^\d{5}$/.test(cp)) throw new ErrorDeAplicacion(400, 'CP_INVALIDO', 'Escribe cinco dígitos');
    try {
      const r = await fetch('https://api.zippopotam.us/mx/' + cp, { signal: AbortSignal.timeout(6000) });
      if (r.status === 404) throw new ErrorDeAplicacion(404, 'CP_NO_ENCONTRADO', 'Código postal sin resultados. Captura los datos manualmente.');
      if (!r.ok) throw new Error();
      const {places} = await r.json() as {places:{'place name':string;state:string}[]};
      if (!places?.length) throw new Error();
      res.json({localidad:places[0]['place name'], entidad:places[0].state});
    } catch(e) {
      if (e instanceof ErrorDeAplicacion) throw e;
      throw new ErrorDeAplicacion(503, 'CP_NO_DISPONIBLE', 'La consulta postal no está disponible. Puedes escribir la localidad y la entidad.');
    }
  });
  app.use('/ventas', autenticar(deps.jwtSecret), rutasVentas(new VentaService(deps.ventas, deps.catalogo)));

  app.use((_req, _res, next) => next(new ErrorDeAplicacion(404, 'RUTA_NO_ENCONTRADA', 'La ruta no existe')));
  app.use(manejarErrores);
  return app;
}
