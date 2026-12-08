import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    jwt_secret: str
    service_key: str


def cargar_config() -> Config:
    """Lee las variables de entorno y falla al arrancar si falta un secreto."""
    jwt_secret = os.environ.get("JWT_SECRET", "")
    service_key = os.environ.get("SERVICE_KEY", "")
    if len(jwt_secret) < 32 or len(service_key) < 24:
        raise RuntimeError("JWT_SECRET (32+ caracteres) y SERVICE_KEY (24+ caracteres) son obligatorias")
    return Config(jwt_secret=jwt_secret, service_key=service_key)
