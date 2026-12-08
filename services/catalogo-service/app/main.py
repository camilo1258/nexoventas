"""catalogo-service: productos, categorías e inventario (CU2) sobre PostgreSQL en Supabase.

Sprint 2: CRUD de productos (HU-08), búsqueda paginada (HU-10), entradas y stock bajo (HU-11)
y el descuento atómico de stock que usa la saga de ventas-service (HU-12 y HU-13).
"""

import logging
from datetime import datetime, timezone

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, OperationalError

from .config import Config, cargar_config
from .db import crear_fabrica_sesiones, crear_motor
from .rutas import rutas_internas, rutas_inventario, rutas_productos, rutas_referencias
from .seguridad import instalar_seguridad, respuesta_error

SERVICIO = "catalogo-service"
log = logging.getLogger(SERVICIO)


def crear_app(config: Config | None = None) -> FastAPI:
    config = config or cargar_config()
    app = FastAPI(
        title="NexoVentas · catalogo-service",
        version="0.2.0",
        description="Productos e inventario. Todas las rutas, salvo /health, exigen X-Service-Key.",
    )
    app.state.config = config
    app.state.motor = crear_motor(config.database_url)
    app.state.sesiones = crear_fabrica_sesiones(app.state.motor)
    instalar_seguridad(app, config.service_key)

    @app.exception_handler(OperationalError)
    async def bd_no_disponible(_request: Request, error: OperationalError):
        log.error("No se pudo usar la base de datos: %s", error.orig)
        return respuesta_error(503, "BD_NO_DISPONIBLE", "La base de datos del catálogo no está disponible. Intenta de nuevo.")

    @app.exception_handler(DBAPIError)
    async def error_de_bd(_request: Request, error: DBAPIError):
        log.exception("Error de base de datos", exc_info=error)
        return respuesta_error(500, "ERROR_INTERNO", "Ocurrió un error inesperado")

    @app.get("/health", tags=["salud"])
    def health():
        try:
            with app.state.motor.connect() as conexion:
                conexion.execute(text("SELECT 1"))
            bd = "up"
        except Exception as error:  # noqa: BLE001 - la salud informa, no falla
            log.warning("Salud: la base no responde: %s", error)
            bd = "down"
        cuerpo = {
            "status": "ok" if bd == "up" else "degradado",
            "servicio": SERVICIO,
            "bd": bd,
            "motor": app.state.motor.dialect.name,
            "hora": datetime.now(timezone.utc).isoformat(),
        }
        return JSONResponse(cuerpo, status_code=200 if bd == "up" else 503)

    app.include_router(rutas_productos)
    app.include_router(rutas_referencias)
    app.include_router(rutas_inventario)
    app.include_router(rutas_internas)
    return app
