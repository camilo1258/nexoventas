import os
from dataclasses import dataclass

# Sin DATABASE_URL, en desarrollo local se usa un archivo SQLite para no depender de Supabase.
BD_LOCAL = "sqlite:///./catalogo-local.db"


@dataclass(frozen=True)
class Config:
    jwt_secret: str
    service_key: str
    database_url: str = BD_LOCAL


def normalizar_url_bd(url: str) -> str:
    """Supabase entrega postgres:// o postgresql://; SQLAlchemy necesita el driver psycopg (v3)."""
    for prefijo in ("postgres://", "postgresql://"):
        if url.startswith(prefijo):
            return "postgresql+psycopg://" + url[len(prefijo):]
    return url


def url_bd_desde_entorno() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if url:
        return normalizar_url_bd(url)
    if os.environ.get("VERCEL"):
        raise RuntimeError("DATABASE_URL es obligatoria en Vercel (Supabase, transaction pooler, puerto 6543)")
    return BD_LOCAL


def cargar_config() -> Config:
    """Lee las variables de entorno y falla al arrancar si falta un secreto."""
    jwt_secret = os.environ.get("JWT_SECRET", "")
    service_key = os.environ.get("SERVICE_KEY", "")
    if len(jwt_secret) < 32 or len(service_key) < 24:
        raise RuntimeError("JWT_SECRET (32+ caracteres) y SERVICE_KEY (24+ caracteres) son obligatorias")
    return Config(jwt_secret=jwt_secret, service_key=service_key, database_url=url_bd_desde_entorno())
