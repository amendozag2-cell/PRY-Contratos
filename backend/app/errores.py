"""Mensajes de error claros y en español para el usuario.

- Datos inválidos (422): dice qué campo está mal y por qué, en lugar del mensaje técnico en inglés de Pydantic.
- Errores HTTP genéricos de FastAPI ("Not Found", "Not authenticated"...): se traducen.
- Errores inesperados (500): el detalle técnico queda en la terminal del backend (para el desarrollador) y al
  usuario se le devuelve un mensaje entendible, sin datos internos. La respuesta pasa por CORS, así el
  navegador la muestra en lugar de "No se pudo conectar con el servidor".
"""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("app.errores")

MENSAJE_ERROR_INTERNO = (
    "Ocurrió un error interno en el servidor y la acción no se completó. Inténtalo de nuevo en unos minutos; "
    "si el problema continúa, comunícate con el administrador del sistema."
)

# Nombre que ve el usuario para cada campo de la API
NOMBRES_CAMPO = {
    "correo": "correo",
    "clave": "contraseña",
    "username": "correo",
    "password": "contraseña",
    "nombres": "nombres",
    "apellidos": "apellidos",
    "rol": "tipo de cuenta",
    "nombre_empresa": "nombre de la empresa",
    "ruc_empresa": "RUC",
    "archivo": "archivo",
    "certificado": "certificado (.p12)",
    "motivo": "motivo de la firma",
    "tipo_contrato": "tipo de contrato",
    "rol_parte": "papel en el contrato",
    "contexto_usuario": "lo que acordaste con la otra parte",
    "texto_acordado": "texto acordado",
    "estado": "respuesta de la otra parte",
    "tono": "tono del correo",
    "destinatario": "destinatario",
    "fecha_limite": "fecha",
    "cumplido": "cumplido",
    "titulo": "título",
    "referencia": "referencia",
    "tipo_fuente": "tipo de fuente",
    "ids_clausula": "cláusulas",
    "valor": "valor del parámetro",
}


def _campo(loc: tuple) -> str:
    """Nombre legible del campo (el último elemento de texto de la ubicación del error)."""
    partes = [p for p in loc if isinstance(p, str) and p not in ("body", "query", "path", "form", "header")]
    if not partes:
        return ""
    return NOMBRES_CAMPO.get(partes[-1], partes[-1].replace("_", " "))


def _mensaje(error: dict) -> str:
    """Traduce un error de validación de Pydantic a una frase en español."""
    campo = _campo(tuple(error.get("loc", ())))
    tipo = error.get("type", "")
    ctx = error.get("ctx") or {}
    de = f"«{campo}»" if campo else "El dato enviado"

    if tipo == "missing":
        if campo == "archivo":
            return "Selecciona un archivo"
        return f"Falta completar {de}" if campo else "Faltan datos obligatorios"
    if tipo == "string_too_short":
        minimo = ctx.get("min_length")
        return f"{de} debe tener al menos {minimo} caracteres" if minimo and minimo > 1 else f"Completa {de}"
    if tipo == "string_too_long":
        return f"{de} no puede tener más de {ctx.get('max_length')} caracteres"
    if tipo in ("int_parsing", "int_type", "float_parsing", "decimal_parsing"):
        return f"{de} debe ser un número"
    if tipo in ("greater_than", "greater_than_equal"):
        return f"{de} debe ser mayor o igual a {ctx.get('ge', ctx.get('gt'))}"
    if tipo in ("less_than", "less_than_equal"):
        return f"{de} debe ser menor o igual a {ctx.get('le', ctx.get('lt'))}"
    if tipo in ("date_parsing", "date_from_datetime_parsing", "date_type"):
        return f"{de} no es una fecha válida"
    if tipo in ("bool_parsing", "bool_type"):
        return f"{de} debe ser sí o no"
    if tipo in ("literal_error", "enum"):
        return f"{de} tiene un valor no permitido"
    if tipo in ("json_invalid", "model_attributes_type", "dict_type"):
        return "Los datos enviados no tienen el formato correcto"
    if tipo == "value_error":
        texto = str(error.get("msg", "")).removeprefix("Value error, ")
        if "email" in texto.lower():  # mensaje en inglés de la validación de correo de Pydantic       
            return "El correo no es válido. Revisa que tenga el formato nombre@dominio.com"
        return texto or f"{de} no es válido"
    return f"{de} no es válido"


async def _validacion(_: Request, exc: RequestValidationError) -> JSONResponse:
    mensajes = list(dict.fromkeys(_mensaje(e) for e in exc.errors()))  # sin repetidos, en orden
    return JSONResponse(
        status_code=422,
        content={"detail": ". ".join(mensajes) + "." if mensajes else "Los datos enviados no son válidos."},
    )


TRADUCCIONES_HTTP = {
    "Not Found": "No se encontró lo que buscas. Puede que la dirección esté mal o que el registro se haya eliminado",
    "Not authenticated": "Tu sesión no está iniciada o expiró. Vuelve a iniciar sesión",
    "Method Not Allowed": "La acción solicitada no está permitida",
    "Forbidden": "No tienes permiso para realizar esta acción",
    "Unauthorized": "Tu sesión no está iniciada o expiró. Vuelve a iniciar sesión",
}


async def _http(_: Request, exc: StarletteHTTPException) -> JSONResponse:
    detalle = TRADUCCIONES_HTTP.get(exc.detail, exc.detail) if isinstance(exc.detail, str) else exc.detail
    return JSONResponse(status_code=exc.status_code, content={"detail": detalle}, headers=getattr(exc, "headers", None))


class CapturarErroresInternos:
    """Middleware ASGI: convierte una excepción no controlada en una respuesta 500 con mensaje claro."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        respuesta_iniciada = False

        async def enviar(mensaje: Message) -> None:
            nonlocal respuesta_iniciada
            if mensaje["type"] == "http.response.start":
                respuesta_iniciada = True
            await send(mensaje)

        try:
            await self.app(scope, receive, enviar)
        except Exception:
            logger.exception("Error no controlado en %s %s", scope.get("method"), scope.get("path"))
            if respuesta_iniciada:  # ya se enviaron datos: no se puede cambiar la respuesta
                raise
            await JSONResponse(status_code=500, content={"detail": MENSAJE_ERROR_INTERNO})(scope, receive, send)


def registrar_manejadores(app: FastAPI) -> None:
    """Registrar ANTES de CORSMiddleware, para que CORS envuelva también las respuestas de error."""
    app.add_exception_handler(RequestValidationError, _validacion)
    app.add_exception_handler(StarletteHTTPException, _http)
    app.add_middleware(CapturarErroresInternos)