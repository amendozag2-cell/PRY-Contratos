"""Inicio de sesión con Google (OpenID Connect).

El navegador obtiene un «ID token» (JWT firmado por Google) y lo envía al backend. Aquí se verifica:
firma con las claves públicas de Google (JWKS), audiencia (nuestro client ID), emisor y vigencia.
Solo se aceptan cuentas cuyo correo Google haya verificado; recién entonces se confía en el correo
y el nombre que trae.

La cuenta de Google se vincula al usuario por su identificador estable («sub»), no por el correo.
Si ya existía una cuenta con contraseña y el mismo correo, se vincula automáticamente.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from functools import lru_cache

import jwt
from jwt import PyJWKClient
from jwt.exceptions import PyJWKClientConnectionError

from app.config import settings
from app.validacion_correo import validar_correo

GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs"
GOOGLE_EMISORES = {"accounts.google.com", "https://accounts.google.com"}

NOMBRE_PROVEEDOR = {"GOOGLE": "Google"}
TIPO_TOKEN_REGISTRO = "registro_externo"


class ErrorIdentidad(Exception):
    """La identidad externa no se pudo verificar (mensaje apto para el usuario)."""


@dataclass(frozen=True)
class Identidad:
    proveedor: str
    sujeto: str
    correo: str
    correo_verificado: bool
    nombres: str
    apellidos: str


@lru_cache(maxsize=4)
def _cliente_jwks(url: str) -> PyJWKClient:
    # Guarda en memoria las claves públicas del proveedor (se renuevan solas cuando rotan)
    return PyJWKClient(url, cache_keys=True, lifespan=3600, timeout=10)


def _separar_nombre(completo: str) -> tuple[str, str]:
    partes = completo.split()
    if len(partes) >= 4:
        return " ".join(partes[:2]), " ".join(partes[2:])
    if len(partes) >= 2:
        return partes[0], " ".join(partes[1:])
    return completo, ""


def _decodificar(token: str, url_jwks: str, audiencia: str) -> dict:
    clave = _cliente_jwks(url_jwks).get_signing_key_from_jwt(token)
    return jwt.decode(
        token, clave.key, algorithms=["RS256"], audience=audiencia, leeway=60,
        options={"require": ["exp", "iat", "iss", "aud", "sub"]},
    )


def verificar_token(proveedor: str, token: str) -> Identidad:
    """Verifica el ID token de Google y devuelve la identidad de la persona."""
    if proveedor not in NOMBRE_PROVEEDOR:
        raise ErrorIdentidad("Proveedor de identidad no admitido")
    try:
        if not settings.google_client_id:
            raise ErrorIdentidad("El inicio de sesión con Google no está configurado en el servidor")
        datos = _decodificar(token, GOOGLE_JWKS, settings.google_client_id)
        if datos["iss"] not in GOOGLE_EMISORES:
            raise ErrorIdentidad("El token no fue emitido por Google")
        sujeto = datos["sub"]
        correo = datos.get("email") or ""
        verificado = datos.get("email_verified") in (True, "true")
        nombres = datos.get("given_name") or ""
        apellidos = datos.get("family_name") or ""
        if not nombres:
            nombres, apellidos = _separar_nombre(datos.get("name") or "")
    except ErrorIdentidad:
        raise
    except PyJWKClientConnectionError:
        raise ErrorIdentidad("No se pudo contactar a Google para verificar la cuenta. Inténtalo en unos minutos") from None
    except jwt.ExpiredSignatureError:
        raise ErrorIdentidad("La sesión de Google expiró. Vuelve a pulsar el botón de Google") from None
    except jwt.InvalidAudienceError:
        raise ErrorIdentidad("El token de Google no corresponde a esta aplicación") from None
    except jwt.PyJWTError:
        raise ErrorIdentidad("No se pudo verificar la cuenta de Google. Vuelve a intentarlo") from None

    if not verificado:
        raise ErrorIdentidad("Google no ha verificado el correo de esta cuenta. Verifícalo en Google e inténtalo de nuevo")
    try:
        correo = validar_correo(correo)
    except ValueError:
        raise ErrorIdentidad("Tu cuenta de Google no tiene un correo electrónico válido") from None
    return Identidad(proveedor, sujeto, correo, verificado, nombres.strip()[:80], apellidos.strip()[:80])


def crear_token_registro(identidad: Identidad) -> str:
    """Token corto que permite terminar el registro (elegir tipo de cuenta) sin volver a verificar."""
    expira = datetime.now(timezone.utc) + timedelta(minutes=settings.minutos_registro_externo)
    datos = {
        "typ": TIPO_TOKEN_REGISTRO, "exp": expira,
        "proveedor": identidad.proveedor, "sujeto": identidad.sujeto, "correo": identidad.correo,
        "nombres": identidad.nombres, "apellidos": identidad.apellidos,
    }
    return jwt.encode(datos, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def leer_token_registro(token: str) -> Identidad:
    try:
        datos = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except jwt.ExpiredSignatureError:
        raise ErrorIdentidad("Pasó demasiado tiempo. Vuelve a pulsar el botón de Google") from None
    except jwt.PyJWTError:
        raise ErrorIdentidad("El registro no es válido. Vuelve a empezar") from None
    if datos.get("typ") != TIPO_TOKEN_REGISTRO or datos.get("proveedor") not in NOMBRE_PROVEEDOR:
        raise ErrorIdentidad("El registro no es válido. Vuelve a empezar")
    return Identidad(datos["proveedor"], datos["sujeto"], datos["correo"], False, datos["nombres"], datos["apellidos"])