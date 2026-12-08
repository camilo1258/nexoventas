import { z } from 'zod';

const vacioComoIndefinido = (valor: unknown) => (valor === '' ? undefined : valor);
const sinBarraFinal = (valor: unknown) => (typeof valor === 'string' ? valor.trim().replace(/\/+$/, '') : valor);

const esquema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().int().positive().default(4002),
    MONGODB_URI: z.preprocess(vacioComoIndefinido, z.string().optional()),
    MONGODB_DB: z.string().default('ventas_db'),
    JWT_SECRET: z.string().min(32, 'debe tener al menos 32 caracteres'),
    SERVICE_KEY: z.string().min(24, 'debe tener al menos 24 caracteres'),
    // URL pública de catalogo-service en Vercel (Render Free no tiene red privada).
    CATALOGO_URL: z.preprocess(sinBarraFinal, z.url().default('http://localhost:8001')),
    // Vercel puede tardar unos segundos en despertar la función; después de esto la venta queda PENDIENTE.
    CATALOGO_TIMEOUT_MS: z.coerce.number().int().positive().default(20_000),
  })
  .refine((c) => c.NODE_ENV !== 'production' || Boolean(c.MONGODB_URI), {
    message: 'MONGODB_URI es obligatoria en producción',
    path: ['MONGODB_URI'],
  })
  .refine((c) => c.NODE_ENV !== 'production' || !/localhost|127\.0\.0\.1/.test(c.CATALOGO_URL), {
    message: 'CATALOGO_URL debe ser la URL pública de catalogo-service en producción',
    path: ['CATALOGO_URL'],
  });

export type Config = z.infer<typeof esquema>;

/** Lee y valida las variables de entorno. Falla al arrancar si falta algo importante. */
export function cargarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const resultado = esquema.safeParse(env);
  if (!resultado.success) {
    const detalle = resultado.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida de ventas-service. ${detalle}`);
  }
  return resultado.data;
}
