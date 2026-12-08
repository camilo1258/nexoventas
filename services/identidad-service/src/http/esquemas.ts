import { z } from 'zod';

const email = z.string().trim().toLowerCase().max(254).email('Correo no válido');
// bcrypt solo usa los primeros 72 bytes, así que se limita el largo.
const password = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(72);
const nombre = z.string().trim().min(2, 'El nombre debe tener al menos 2 caracteres').max(120);
const rolId = z.string().trim().min(1, 'Indica el rol');

export const esquemaLogin = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});

export const esquemaNuevoUsuario = z.object({ nombre, email, password, rolId }).strict();

export const esquemaEdicionUsuario = z
  .object({
    nombre: nombre.optional(),
    email: email.optional(),
    password: password.optional(),
    activo: z.boolean().optional(),
  })
  .strict()
  .refine((datos) => Object.values(datos).some((v) => v !== undefined), 'Envía al menos un campo para editar');

export const esquemaAsignarRol = z.object({ rolId }).strict();

export const esquemaFiltroUsuarios = z.object({
  activo: z.enum(['true', 'false']).optional(),
});
