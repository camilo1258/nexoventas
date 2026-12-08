"""Preparación y arranque local. Desde la raíz: py iniciar.py preparar / py iniciar.py"""
import argparse
import os
from pathlib import Path
import secrets
import shutil
import socket
import subprocess
import sys
import time
import venv

RAIZ = Path(__file__).resolve().parent
SERV = RAIZ / "services"
WIN = os.name == "nt"
PYTHON = RAIZ / ".venv" / ("Scripts/python.exe" if WIN else "bin/python")
NODE = ["identidad-service", "ventas-service", "api-gateway"]
WEB = RAIZ / "clients/web"


def variables():
    carpetas = list(SERV.glob("*-service")) + [SERV / "api-gateway", WEB]
    valores = {}
    for carpeta in carpetas:
        archivo = carpeta / ".env"
        if archivo.exists():
            for linea in archivo.read_text(encoding="utf-8-sig").splitlines():
                k, _, v = linea.partition("=")
                if k in ("JWT_SECRET", "SERVICE_KEY") and v:
                    if k in valores and valores[k] != v:
                        raise SystemExit(f"Los valores de {k} deben coincidir entre los servicios.")
                    valores[k] = v
    for k in ("JWT_SECRET", "SERVICE_KEY"):
        valores.setdefault(k, secrets.token_urlsafe(36))
    valores.update(ADMIN_PASSWORD=secrets.token_urlsafe(15), DEMO_PASSWORD=secrets.token_urlsafe(15), VITE_API_URL="/api")
    for carpeta in carpetas:
        archivo = carpeta / ".env"
        if archivo.exists():
            continue
        lineas = []
        for linea in (carpeta / ".env.example").read_text().splitlines():
            k = linea.partition("=")[0]
            lineas.append(f"{k}={valores[k]}" if k in valores else linea)
        archivo.write_text("\n".join(lineas)+"\n", encoding="utf-8")


def preparar(npm):
    variables()
    if not PYTHON.exists():
        venv.create(RAIZ / ".venv", with_pip=True)
    subprocess.run([PYTHON, "-m", "pip", "install", "-r", SERV/"catalogo-service/requirements-dev.txt",
                    "-r", SERV/"analitica-service/requirements-dev.txt"], check=True)
    for carpeta in [*(SERV/n for n in NODE), WEB]:
        subprocess.run([npm, "ci", "--include=dev"], cwd=carpeta, check=True)
        subprocess.run([npm, "run", "build"], cwd=carpeta, check=True)
    print("Listo. Configura las conexiones en los .env y ejecuta el arranque.")


def iniciar(npm):
    if not PYTHON.exists():
        raise SystemExit("Primero ejecuta: py iniciar.py preparar")
    for puerto in (4000, 4001, 4002, 8001, 8002, 5173):
        with socket.socket() as prueba:
            if prueba.connect_ex(("127.0.0.1", puerto)) == 0:
                raise SystemExit(f"El puerto {puerto} está ocupado. Cierra la terminal anterior de ese servicio.")
    subprocess.run([PYTHON, "-m", "scripts.seed"], cwd=SERV/"catalogo-service", check=True)
    trabajos = [(SERV/n, ["node", "--env-file=.env", "dist/server.js"]) for n in NODE]
    for nombre, puerto in [("catalogo",8001),("analitica",8002)]:
        trabajos.append((SERV/(nombre+"-service"), [PYTHON,"-m","uvicorn","api.index:app","--env-file",".env","--port",str(puerto)]))
    trabajos.append((WEB, ["node","node_modules/vite/bin/vite.js","--host","0.0.0.0","--strictPort"]))
    procesos = []
    try:
        for carpeta, args in trabajos:
            procesos.append((carpeta,subprocess.Popen(args,cwd=carpeta)))
        print("PC: http://localhost:5173 | Celular: abre la dirección Network de Vite | Ctrl+C para cerrar.", flush=True)
        while True:
            for carpeta, proceso in procesos:
                if proceso.poll() is not None:
                    raise SystemExit(f"Se cerró {carpeta.name}. Revisa su mensaje de arriba.")
            time.sleep(1)
    except KeyboardInterrupt:
        pass
    finally:
        for _, proceso in procesos:
            if proceso.poll() is None:
                proceso.terminate()
        for _, proceso in procesos:
            proceso.wait()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("accion", nargs="?", default="iniciar", choices=["preparar","iniciar"])
    accion = parser.parse_args().accion
    npm = shutil.which("npm.cmd" if WIN else "npm")
    if not npm:
        raise SystemExit("Instala Node.js con npm y vuelve a abrir la terminal.")
    (preparar if accion == "preparar" else iniciar)(npm)
