"""Seguridad compartida por todos los endpoints: clave interna, JWT y roles."""

import hmac
from dataclasses import dataclass

import jwt
from fastapi import Depends, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.exceptions import HTTPException as StarletteHTTPException

ROLES = ("ADMIN", "VENDEDOR", "CONSULTOR")
JWT_ISSUER = "nexoventas-identidad"
JWT_AUDIENCE = "nexoventas"
RUTAS_PUBLICAS = {"/health", "/docs", "/openapi.json", "/redoc"}


class ErrorDeAplicacion(Exception):
    """Error esperado del negocio. Los campos extra (por ejemplo disponible) viajan dentro de "error"."""

    def __init__(self, status: int, codigo: str, mensaje: str, **extra):
        super().__init__(mensaje)
        self.status = status
        self.codigo = codigo
        self.mensaje = mensaje
        self.extra = extra


def respuesta_error(status: int, codigo: str, mensaje: str, **extra) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"codigo": codigo, "mensaje": mensaje, **extra}})


@dataclass(frozen=True)
class Usuario:
    id: str
    rol: str
    nombre: str


_bearer = HTTPBearer(auto_error=False)


def usuario_actual(
    request: Request, credenciales: HTTPAuthorizationCredentials | None = Depends(_bearer)
) -> Usuario:
    """Vuelve a verificar el JWT que reenvía el gateway (defensa en profundidad)."""
    if credenciales is None:
        raise ErrorDeAplicacion(401, "NO_AUTENTICADO", "Falta el token de acceso")
    try:
        claims = jwt.decode(
            credenciales.credentials,
            request.app.state.config.jwt_secret,
            algorithms=["HS256"],
            audience=JWT_AUDIENCE,
            issuer=JWT_ISSUER,
            options={"require": ["exp", "sub"]},
        )
    except jwt.PyJWTError:
        raise ErrorDeAplicacion(401, "NO_AUTENTICADO", "El token no es válido o ya expiró") from None
    if claims.get("rol") not in ROLES:
        raise ErrorDeAplicacion(401, "NO_AUTENTICADO", "El token no trae un rol válido")
    return Usuario(id=claims["sub"], rol=claims["rol"], nombre=str(claims.get("nombre", "")))


def requerir_roles(*roles: str):
    def dependencia(usuario: Usuario = Depends(usuario_actual)) -> Usuario:
        if usuario.rol not in roles:
            raise ErrorDeAplicacion(403, "SIN_PERMISO", "Tu rol no tiene permiso para esta operación")
        return usuario

    return dependencia


def pendiente(sprint: int):
    raise ErrorDeAplicacion(501, "PENDIENTE", f"Esta operación se implementa en el Sprint {sprint}")


def instalar_seguridad(app: FastAPI, service_key: str) -> None:
    """Exige X-Service-Key en todo menos /health y la documentación, y unifica el formato de errores."""
    esperada = service_key.encode()

    @app.middleware("http")
    async def exigir_clave_de_servicio(request: Request, call_next):
        if request.url.path in RUTAS_PUBLICAS:
            return await call_next(request)
        recibida = request.headers.get("x-service-key", "").encode()
        if not hmac.compare_digest(recibida, esperada):
            return respuesta_error(401, "CLAVE_SERVICIO_INVALIDA", "Llamada directa no permitida")
        return await call_next(request)

    @app.exception_handler(ErrorDeAplicacion)
    async def manejar_error_de_aplicacion(_request: Request, error: ErrorDeAplicacion):
        return respuesta_error(error.status, error.codigo, error.mensaje, **error.extra)

    @app.exception_handler(RequestValidationError)
    async def manejar_validacion(_request: Request, error: RequestValidationError):
        detalles = [{"campo": ".".join(str(p) for p in e["loc"][1:]), "mensaje": e["msg"]} for e in error.errors()]
        return respuesta_error(400, "DATOS_INVALIDOS", "Revisa los datos enviados", detalles=detalles)

    @app.exception_handler(StarletteHTTPException)
    async def manejar_http(_request: Request, error: StarletteHTTPException):
        if error.status_code == 404:
            return respuesta_error(404, "RUTA_NO_ENCONTRADA", "La ruta no existe")
        if error.status_code == 405:
            return respuesta_error(405, "METODO_NO_PERMITIDO", "El método no está permitido en esta ruta")
        return respuesta_error(error.status_code, "ERROR_HTTP", str(error.detail))
