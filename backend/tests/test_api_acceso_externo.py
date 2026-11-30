"""Inicio de sesión con Google y validación estricta de correos."""

import re
import uuid
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa

from app.config import settings
from app.services import identidad_externa
from app.services.identidad_externa import ErrorIdentidad, Identidad, verificar_token
from app.validacion_correo import sugerir_dominio, validar_correo

from .conftest import iniciar_sesion, registrar


# ------------------------------------------------------------ correos
@pytest.mark.parametrize("correo, sugerido", [
    ("ana@gmial.com", "ana@gmail.com"),
    ("ana@gmail.con", "ana@gmail.com"),
    ("ana@hotmial.com", "ana@hotmail.com"),
    ("ana@outlok.com", "ana@outlook.com"),
    ("ana@yaho.com", "ana@yahoo.com"),
])
def test_dominios_mal_escritos_se_rechazan_con_sugerencia(correo, sugerido):
    with pytest.raises(ValueError) as error:
        validar_correo(correo)
    assert f"¿Quisiste decir {sugerido}?" in str(error.value)


@pytest.mark.parametrize("correo", [
    "ana.perez@gmail.com", "ANA@Hotmail.es", "jperez@unemi.edu.ec", "contacto@empresa.com.ec", "ana@outlook.cl",
    "ana@mail.com", "ana+facturas@gmail.com",
])
def test_correos_validos(correo):
    assert validar_correo(correo) == correo.lower()


@pytest.mark.parametrize("correo, mensaje", [
    ("anagmail.com", "@"),
    ("@gmail.com", "antes de la @"),
    ("ana@gmail", "extensión"),
    ("ana..perez@gmail.com", "punto"),
    ("ana perez@gmail.com", "caracteres no permitidos"),
    ("ana@empresa.c0m", "extensión|dominio"),
])
def test_correos_invalidos_explican_el_error(correo, mensaje):
    with pytest.raises(ValueError) as error:
        validar_correo(correo)
    assert re.search(mensaje, str(error.value))


def test_sugerencia_no_marca_dominios_reales():
    for dominio in ("hotmail.es", "outlook.es", "mail.com", "gmx.com", "unemi.edu.ec", "empresa.com"):
        assert sugerir_dominio(dominio) is None


def test_registro_rechaza_correo_mal_escrito(cliente):
    r = cliente.post("/auth/registro", json={
        "correo": "ana@gmial.com", "nombres": "Ana", "apellidos": "Pérez", "clave": "ClaveSegura123"})
    assert r.status_code == 422
    assert "¿Quisiste decir ana@gmail.com?" in r.json()["detail"]


# ------------------------------------------------ verificación del ID token
@pytest.fixture
def clave_proveedor(monkeypatch):
    """Simula las claves públicas (JWKS) de Google con una clave RSA local."""
    privada = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    class ClienteFalso:
        def get_signing_key_from_jwt(self, _token):
            return type("Clave", (), {"key": privada.public_key()})()

    monkeypatch.setattr(identidad_externa, "_cliente_jwks", lambda _url: ClienteFalso())
    return privada


def _token(privada, **datos) -> str:
    ahora = datetime.now(timezone.utc)
    base = {"iat": ahora, "exp": ahora + timedelta(minutes=5), "sub": "123"}
    return jwt.encode({**base, **datos}, privada, algorithm="RS256")


def test_token_de_google_valido(clave_proveedor):
    token = _token(clave_proveedor, iss="https://accounts.google.com", aud=settings.google_client_id,
                   email="Ana@Gmail.com", email_verified=True, given_name="Ana", family_name="Pérez")
    identidad = verificar_token("GOOGLE", token)
    assert identidad.correo == "ana@gmail.com" and identidad.correo_verificado
    assert (identidad.nombres, identidad.apellidos) == ("Ana", "Pérez")


def test_token_de_otra_aplicacion_o_vencido_se_rechaza(clave_proveedor):
    otra = _token(clave_proveedor, iss="accounts.google.com", aud="otra-app", email="ana@gmail.com")
    with pytest.raises(ErrorIdentidad, match="no corresponde a esta aplicación"):
        verificar_token("GOOGLE", otra)
    vencido = _token(clave_proveedor, iss="accounts.google.com", aud=settings.google_client_id,
                     email="ana@gmail.com", exp=datetime.now(timezone.utc) - timedelta(hours=1))
    with pytest.raises(ErrorIdentidad, match="expiró"):
        verificar_token("GOOGLE", vencido)


def test_token_firmado_por_otra_clave_se_rechaza(clave_proveedor):
    intrusa = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    token = _token(intrusa, iss="accounts.google.com", aud=settings.google_client_id, email="ana@gmail.com")
    with pytest.raises(ErrorIdentidad):
        verificar_token("GOOGLE", token)


def test_correo_no_verificado_por_google_se_rechaza(clave_proveedor):
    token = _token(clave_proveedor, iss="https://accounts.google.com", aud=settings.google_client_id,
                   email="ana@gmail.com", email_verified=False, given_name="Ana")
    with pytest.raises(ErrorIdentidad, match="no ha verificado el correo"):
        verificar_token("GOOGLE", token)


def test_token_de_otro_emisor_se_rechaza(clave_proveedor):
    token = _token(clave_proveedor, iss="https://otro-proveedor.com", aud=settings.google_client_id,
                   email="ana@gmail.com", email_verified=True)
    with pytest.raises(ErrorIdentidad, match="no fue emitido por Google"):
        verificar_token("GOOGLE", token)


# ----------------------------------------------------------------- flujo
@pytest.fixture
def identidad(monkeypatch):
    """Reemplaza la verificación real por una identidad fija (el token llega como su «sujeto»)."""
    datos: dict[str, Identidad] = {}

    def falso(proveedor, token):
        if token not in datos:
            raise ErrorIdentidad("No se pudo verificar la cuenta de Google. Vuelve a intentarlo")
        return datos[token]

    monkeypatch.setattr("app.routers.autenticacion.verificar_token", falso)
    return datos


def _token_falso() -> str:
    return "tok_" + uuid.uuid4().hex


def test_proveedores_configurados(cliente):
    r = cliente.get("/auth/proveedores").json()
    assert r == {"google_client_id": settings.google_client_id}


def test_solo_se_acepta_google(cliente):
    r = cliente.post("/auth/externo", json={"proveedor": "MICROSOFT", "token": "x" * 40})
    assert r.status_code == 422


def test_registro_e_inicio_con_google(cliente, identidad):
    token = _token_falso()
    correo = f"nuevo_{uuid.uuid4().hex[:6]}@gmail.com"
    identidad[token] = Identidad("GOOGLE", f"sub-{token}", correo, True, "Carla", "Mora")

    r = cliente.post("/auth/externo", json={"proveedor": "GOOGLE", "token": token})
    assert r.status_code == 200, r.text
    primera = r.json()
    assert primera["estado"] == "REGISTRO" and primera["correo"] == correo and primera["access_token"] is None

    r = cliente.post("/auth/externo/registro", json={
        "token_registro": primera["token_registro"], "rol": "PYME", "nombre_empresa": "Mora Diseño"})
    assert r.status_code == 201, r.text
    perfil = cliente.get("/auth/perfil", headers={"Authorization": f"Bearer {r.json()['access_token']}"}).json()
    assert perfil["correo"] == correo and perfil["rol"] == "PYME" and perfil["nombres"] == "Carla"

    # La segunda vez entra directo
    r = cliente.post("/auth/externo", json={"proveedor": "GOOGLE", "token": token})
    assert r.json()["estado"] == "SESION" and r.json()["access_token"]

    # El token de registro no sirve dos veces
    r = cliente.post("/auth/externo/registro", json={"token_registro": primera["token_registro"], "rol": "FREELANCER"})
    assert r.status_code == 409


def test_cuenta_con_contrasena_se_vincula_solo_con_google_verificado(cliente, identidad):
    correo = f"existente_{uuid.uuid4().hex[:6]}@gmail.com"
    registrar(cliente, correo)

    sin_verificar = _token_falso()
    identidad[sin_verificar] = Identidad("GOOGLE", "sub-sin-verificar", correo, False, "Ana", "Pérez")
    assert cliente.post("/auth/externo", json={"proveedor": "GOOGLE", "token": sin_verificar}).status_code == 409

    google = _token_falso()
    identidad[google] = Identidad("GOOGLE", "sub-verificado", correo, True, "Ana", "Pérez")
    r = cliente.post("/auth/externo", json={"proveedor": "GOOGLE", "token": google})
    assert r.status_code == 200 and r.json()["estado"] == "SESION"
    iniciar_sesion(cliente, correo)  # la contraseña sigue funcionando


def test_token_invalido_y_registro_manipulado(cliente, identidad):
    r = cliente.post("/auth/externo", json={"proveedor": "GOOGLE", "token": "x" * 40})
    assert r.status_code == 401
    assert "No se pudo verificar" in r.json()["detail"]

    falso = jwt.encode({"typ": "registro_externo", "proveedor": "GOOGLE", "sujeto": "s", "correo": "x@gmail.com",
                        "nombres": "X", "apellidos": "Y"}, "otra-clave-secreta-de-al-menos-32-bytes!!", algorithm="HS256")
    r = cliente.post("/auth/externo/registro", json={"token_registro": falso, "rol": "FREELANCER"})
    assert r.status_code == 401