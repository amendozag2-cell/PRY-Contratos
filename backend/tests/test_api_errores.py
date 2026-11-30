"""Mensajes de error claros y en español (datos inválidos, rutas inexistentes y errores internos)."""

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app.errores import MENSAJE_ERROR_INTERNO, registrar_manejadores

from .conftest import CLAVE


def test_datos_invalidos_dicen_que_campo_esta_mal(cliente):
    r = cliente.post("/auth/registro", json={
        "correo": "no-es-correo", "nombres": "Ana", "apellidos": "Pérez", "clave": "corta"})
    assert r.status_code == 422
    detalle = r.json()["detail"]
    assert isinstance(detalle, str)
    assert "El correo debe tener exactamente una @" in detalle
    assert "«contraseña» debe tener al menos 8 caracteres" in detalle


def test_campo_faltante_y_validacion_propia(cliente):
    r = cliente.post("/auth/registro", json={"correo": "ana@prueba.ec", "nombres": "Ana", "clave": CLAVE})
    assert r.json()["detail"] == "Falta completar «apellidos»."

    r = cliente.post("/auth/registro", json={
        "correo": "pyme@prueba.ec", "nombres": "Ana", "apellidos": "Pérez", "clave": CLAVE,
        "rol": "PYME", "nombre_empresa": "ACME", "ruc_empresa": "123"})
    assert r.json()["detail"] == "El RUC debe tener 13 dígitos."


def test_ruta_inexistente_en_espanol(cliente):
    r = cliente.get("/no-existe")
    assert r.status_code == 404
    assert r.json()["detail"].startswith("No se encontró")


def test_error_interno_con_mensaje_claro_y_cors():
    app = FastAPI()
    registrar_manejadores(app)
    app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"], allow_methods=["*"], allow_headers=["*"])

    @app.get("/falla")
    def falla():
        raise RuntimeError("detalle técnico que el usuario no debe ver")

    r = TestClient(app, raise_server_exceptions=False).get("/falla", headers={"Origin": "http://localhost:5173"})
    assert r.status_code == 500
    assert r.json()["detail"] == MENSAJE_ERROR_INTERNO
    assert "detalle técnico" not in r.text
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"

