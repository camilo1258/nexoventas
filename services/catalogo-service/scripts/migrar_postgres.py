"""Copia el catálogo SQLite a un PostgreSQL vacío, conservando identificadores."""
from datetime import datetime, timezone
from pathlib import Path
import sqlite3
import sys

from dotenv import dotenv_values
from sqlalchemy import DateTime, func, select, text
from sqlalchemy.engine import make_url

from app.config import normalizar_url_bd
from app.db import crear_motor
from app.modelos import Base

RAIZ = Path(__file__).resolve().parent.parent


def copiar(origen, destino):
    tablas = list(Base.metadata.sorted_tables)
    with origen.connect() as lectura, destino.begin() as escritura:
        if destino.dialect.name == "postgresql":
            nombres = ", ".join('"' + t.name + '"' for t in tablas)
            escritura.execute(text("LOCK TABLE " + nombres + " IN ACCESS EXCLUSIVE MODE"))
        for tabla in tablas:
            if escritura.scalar(select(func.count()).select_from(tabla)):
                raise ValueError("PostgreSQL ya contiene datos en " + tabla.name +
                                 ". Se detuvo el traslado para conservarlos. Comparte este mensaje.")
        conteos = {}
        for tabla in tablas:
            filas = [dict(f) for f in lectura.execute(select(tabla)).mappings()]
            for fila in filas:
                for columna in tabla.columns:
                    valor = fila.get(columna.name)
                    if isinstance(columna.type, DateTime) and isinstance(valor, datetime) and valor.tzinfo is None:
                        fila[columna.name] = valor.replace(tzinfo=timezone.utc)
            for inicio in range(0, len(filas), 500):
                escritura.execute(tabla.insert(), filas[inicio:inicio + 500])
            total = escritura.scalar(select(func.count()).select_from(tabla))
            if total != len(filas):
                raise ValueError("No coincide el total de " + tabla.name)
            conteos[tabla.name] = total
        if destino.dialect.name == "postgresql":
            for tabla in tablas:
                if "id" not in tabla.c:
                    continue
                secuencia = escritura.scalar(text("SELECT pg_get_serial_sequence(:tabla, 'id')"),
                                              {"tabla": tabla.name})
                if secuencia:
                    maximo = escritura.scalar(select(func.max(tabla.c.id)))
                    escritura.execute(text("SELECT setval(CAST(:secuencia AS regclass), :valor, :usada)"),
                                      {"secuencia": secuencia, "valor": maximo or 1, "usada": maximo is not None})
        return conteos


def main():
    archivo = RAIZ / "catalogo-local.db"
    if not archivo.is_file():
        raise ValueError("No se encontró services/catalogo-service/catalogo-local.db")
    url = normalizar_url_bd((dotenv_values(RAIZ / ".env").get("DATABASE_URL") or "").strip())
    if not url or make_url(url).get_backend_name() != "postgresql":
        raise ValueError("Configura DATABASE_URL con la conexión PostgreSQL en catalogo-service/.env")
    respaldo = archivo.with_name("catalogo-respaldo-" + datetime.now().strftime("%Y%m%d-%H%M%S-%f") + ".db")
    with sqlite3.connect(archivo.as_uri() + "?mode=ro", uri=True) as local:
        with sqlite3.connect(respaldo) as copia:
            local.backup(copia)
    origen = crear_motor("sqlite:///" + respaldo.as_posix())
    destino = crear_motor(url)
    try:
        Base.metadata.create_all(destino)
        conteos = copiar(origen, destino)
        for tabla, cantidad in conteos.items():
            print(f"{tabla}: {cantidad}")
        print("Traslado completado. Se conservaron IDs, existencias y movimientos.")
        print("Respaldo local:", respaldo.name)
    finally:
        origen.dispose()
        destino.dispose()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # No imprimir la URL ni parámetros de conexión, que pueden contener credenciales.
        if isinstance(error, ValueError):
            print(str(error))
        else:
            print("No se completó el traslado. Tipo de error:", type(error).__name__)
            print("Revisa la conexión, la contraseña y el acceso de red a PostgreSQL.")
        sys.exit(1)
