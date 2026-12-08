import { z } from 'zod';

const vacioComoIndefinido = (valor: unknown) => (valor === '' ? undefined : valor);

const esquema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().int().positive().default(4001),
    MONGODB_URI: z.preprocess(vacioComoIndefinido, z.string().optional()),
    MONGODB_DB: z.string().default('identidad_db'),
    JWT_SECRET: z.string().min(32, 'debe tener al menos 32 caracteres'),
    JWT_EXPIRES_IN_SECONDS: z.coerce.number().int().positive().default(3600),
    SERVICE_KEY: z.string().min(24, 'debe tener al menos 24 caracteres'),
    BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
    ADMIN_NOMBRE: z.string().default('Administrador'),
    ADMIN_EMAIL: z.preprocess(vacioComoIndefinido, z.string().optional()),
    ADMIN_PASSWORD: z.preprocess(vacioComoIndefinido, z.string().min(8).optional()),
    DEMO_PASSWORD: z.preprocess(vacioComoIndefinido, z.string().min(8).optional()),
  })
  .refine((c) => c.NODE_ENV !== 'production' || Boolean(c.MONGODB_URI), {
    message: 'MONGODB_URI es obligatoria en producción',
    path: ['MONGODB_URI'],
  });

export type Config = z.infer<typeof esquema>;

/** Lee y valida las variables de entorno. Falla al arrancar si falta algo importante. */
export function cargarConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const resultado = esquema.safeParse(env);
  if (!resultado.success) {
    const detalle = resultado.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Configuración inválida de identidad-service. ${detalle}`);
  }
  return resultado.data;
}
