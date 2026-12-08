export type Servicio = 'identidad' | 'catalogo' | 'ventas' | 'analitica';

export interface Config {
  port: number;
  jwtSecret: string;
  serviceKey: string;
  servicios: Record<Servicio, string>;
  corsOrigins: string[] | '*';
  limitePorMinuto: number;
  limiteLoginPorMinuto: number;
  proxyTimeoutMs: number;
  healthTimeoutMs: number;
}

function requerida(env: NodeJS.ProcessEnv, nombre: string, minimo = 1): string {
  const valor = env[nombre]?.trim();
  if (!valor || valor.length < minimo) {
    throw new Error(`Falta la variable ${nombre}${minimo > 1 ? ` (mínimo ${minimo} caracteres)` : ''}`);
  }
  return valor;
}

function url(env: NodeJS.ProcessEnv, nombre: string): string {
  const valor = requerida(env, nombre).replace(/\/+$/, '');
  if (!/^https?:\/\//.test(valor)) throw new Error(`${nombre} debe empezar con http:// o https://`);
  return valor;
}

const numero = (valor: string | undefined, porDefecto: number) => (valor ? Number(valor) : porDefecto);

/** Lee la configuración y falla al arrancar si falta un secreto o la URL de un servicio. */
export function cargarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const origenes = env.CORS_ORIGINS?.trim() || 'http://localhost:5173';
  return {
    port: numero(env.PORT, 4000),
    jwtSecret: requerida(env, 'JWT_SECRET', 32),
    serviceKey: requerida(env, 'SERVICE_KEY', 24),
    servicios: {
      identidad: url(env, 'IDENTIDAD_URL'),
      catalogo: url(env, 'CATALOGO_URL'),
      ventas: url(env, 'VENTAS_URL'),
      analitica: url(env, 'ANALITICA_URL'),
    },
    corsOrigins: origenes === '*' ? '*' : origenes.split(',').map((o) => o.trim().replace(/\/+$/, '')),
    limitePorMinuto: numero(env.RATE_LIMIT_POR_MINUTO, 120),
    limiteLoginPorMinuto: numero(env.LOGIN_LIMIT_POR_MINUTO, 10),
    // Render Free tarda cerca de un minuto en despertar un servicio dormido.
    proxyTimeoutMs: numero(env.PROXY_TIMEOUT_MS, 70_000),
    healthTimeoutMs: numero(env.HEALTH_TIMEOUT_MS, 70_000),
  };
}
