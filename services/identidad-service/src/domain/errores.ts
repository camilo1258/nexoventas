/** Error con código HTTP y código de negocio. El manejador de errores lo convierte en JSON. */
export class ErrorDeAplicacion extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ErrorDeAplicacion';
  }
}

export class EmailDuplicadoError extends ErrorDeAplicacion {
  constructor() {
    super(409, 'EMAIL_DUPLICADO', 'Ya existe un usuario con ese correo');
  }
}

export const errores = {
  credencialesInvalidas: () => new ErrorDeAplicacion(401, 'CREDENCIALES_INVALIDAS', 'Correo o contraseña incorrectos'),
  noAutenticado: (mensaje = 'Falta el token de acceso') => new ErrorDeAplicacion(401, 'NO_AUTENTICADO', mensaje),
  claveDeServicioInvalida: () =>
    new ErrorDeAplicacion(401, 'CLAVE_SERVICIO_INVALIDA', 'Llamada directa no permitida: falta la clave interna'),
  sinPermiso: () => new ErrorDeAplicacion(403, 'SIN_PERMISO', 'Tu rol no tiene permiso para esta operación'),
  usuarioNoEncontrado: () => new ErrorDeAplicacion(404, 'USUARIO_NO_ENCONTRADO', 'El usuario no existe'),
  rutaNoEncontrada: () => new ErrorDeAplicacion(404, 'RUTA_NO_ENCONTRADA', 'La ruta no existe'),
  rolInexistente: () => new ErrorDeAplicacion(400, 'ROL_INEXISTENTE', 'El rol indicado no existe'),
  operacionNoPermitida: (mensaje: string) => new ErrorDeAplicacion(409, 'OPERACION_NO_PERMITIDA', mensaje),
};
