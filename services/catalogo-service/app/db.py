"""Conexión a PostgreSQL (Supabase) o, en desarrollo y pruebas, a SQLite."""

from collections.abc import Iterator

from fastapi import Request
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import NullPool, StaticPool


def _translate(texto: str | None, de: str, a: str) -> str | None:
    """Equivalente de translate() de PostgreSQL para SQLite."""
    return None if texto is None else texto.translate(str.maketrans(de, a))


def crear_motor(url: str) -> Engine:
    if url.startswith("sqlite"):
        opciones: dict = {"connect_args": {"check_same_thread": False}}
        if url in ("sqlite://", "sqlite+pysqlite://") or ":memory:" in url:
            # Una sola conexión compartida para que la base en memoria sobreviva entre peticiones.
            opciones["poolclass"] = StaticPool
        motor = create_engine(url, **opciones)

        @event.listens_for(motor, "connect")
        def _preparar_conexion(conexion_dbapi, _registro):
            conexion_dbapi.execute("PRAGMA foreign_keys=ON")
            # SQLite no trae translate(); se registra para que la búsqueda sin acentos funcione igual que en PostgreSQL.
            conexion_dbapi.create_function("translate", 3, _translate, deterministic=True)

        return motor

    # Supabase en modo transacción (PgBouncer, puerto 6543) no admite prepared statements.
    # NullPool: cada invocación de Vercel es efímera y PgBouncer ya agrupa las conexiones.
    return create_engine(
        url,
        poolclass=NullPool,
        connect_args={"prepare_threshold": None, "connect_timeout": 10},
    )


def crear_fabrica_sesiones(motor: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=motor, expire_on_commit=False)


def obtener_sesion(request: Request) -> Iterator[Session]:
    """Dependencia de FastAPI: una sesión por petición, cerrada al terminar."""
    sesion: Session = request.app.state.sesiones()
    try:
        yield sesion
    finally:
        sesion.close()
