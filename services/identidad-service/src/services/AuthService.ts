import { errores } from '../domain/errores';
import { aUsuarioPublico, normalizarEmail, type UsuarioPublico } from '../domain/usuario';
import type { RolRepository, UsuarioRepository } from '../repositories/contratos';
import type { Hasher } from '../seguridad/hasher';
import { firmarToken } from '../seguridad/jwt';

export interface ResultadoLogin {
  token: string;
  tipo: 'Bearer';
  expiraEn: number;
  usuario: UsuarioPublico;
}

export interface OpcionesAuth {
  jwtSecret: string;
  expiraEnSegundos: number;
}

/** CU1: inicio de sesión y perfil del usuario autenticado. */
export class AuthService {
  private hashFalso?: Promise<string>;

  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly roles: RolRepository,
    private readonly hasher: Hasher,
    private readonly opciones: OpcionesAuth,
  ) {}

  async login(email: string, password: string): Promise<ResultadoLogin> {
    const usuario = await this.usuarios.buscarPorEmail(normalizarEmail(email));
    // Se compara contra un hash aunque el correo no exista, para no revelar por tiempo de respuesta qué correos existen.
    const hash = usuario?.passwordHash ?? (await this.obtenerHashFalso());
    const coincide = await this.hasher.comparar(password, hash);
    if (!usuario || !coincide || !usuario.activo) throw errores.credencialesInvalidas();

    const rol = await this.roles.buscarPorId(usuario.rolId);
    if (!rol) throw errores.credencialesInvalidas();

    const token = firmarToken(
      { sub: usuario.id, rol: rol.nombre, nombre: usuario.nombre },
      this.opciones.jwtSecret,
      this.opciones.expiraEnSegundos,
    );
    return { token, tipo: 'Bearer', expiraEn: this.opciones.expiraEnSegundos, usuario: aUsuarioPublico(usuario, rol) };
  }

  async perfil(usuarioId: string): Promise<UsuarioPublico> {
    const usuario = await this.usuarios.buscarPorId(usuarioId);
    if (!usuario || !usuario.activo) throw errores.noAutenticado('La cuenta ya no está activa');
    const rol = await this.roles.buscarPorId(usuario.rolId);
    if (!rol) throw errores.noAutenticado('La cuenta no tiene un rol válido');
    return aUsuarioPublico(usuario, rol);
  }

  private obtenerHashFalso(): Promise<string> {
    this.hashFalso ??= this.hasher.hash('usuario-inexistente-nexoventas');
    return this.hashFalso;
  }
}
