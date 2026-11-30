import re
from decimal import Decimal, InvalidOperation

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.constantes import PAR_CHUNK_SOLAPAMIENTO, PAR_CHUNK_TAMANIO, PAR_LLM_MODELO
from app.models import ESTADO_ACTIVO, Parametro


def obtener_parametro(db: Session, codigo: str, por_defecto: str | None = None) -> str | None:
    valor = db.scalar(
        select(Parametro.valor).where(Parametro.codigo == codigo, Parametro.estado == ESTADO_ACTIVO)
    )
    return valor if valor is not None else por_defecto


def obtener_entero(db: Session, codigo: str, por_defecto: int) -> int:
    try:
        return int(obtener_parametro(db, codigo))
    except (TypeError, ValueError):
        return por_defecto


def obtener_decimal(db: Session, codigo: str, por_defecto: float) -> float:
    try:
        return float(obtener_parametro(db, codigo))
    except (TypeError, ValueError):
        return por_defecto


# ------------------------------------------------------------ edición (administración)
class ParametroInvalido(ValueError):
    """El valor no cumple el tipo o el rango del parámetro. El mensaje se muestra al administrador."""


VERDADERO = {"true", "1", "si", "sí"}
FALSO = {"false", "0", "no"}
# Nombres de modelo de OpenAI: letras minúsculas, números, puntos y guiones (por ejemplo gpt-5.4-mini)
PATRON_MODELO = re.compile(r"[a-z0-9][a-z0-9.\-]{1,59}")


def _numero(texto: str) -> str:
    """Formato legible de un límite: 5 en lugar de 5.0000."""
    valor = Decimal(texto).normalize()
    return format(valor, "f")


def normalizar_valor(db: Session, parametro: Parametro, entrada: str) -> str:
    """Valida el valor escrito por el administrador según el tipo y el rango, y lo devuelve normalizado."""
    texto = entrada.strip()
    if not texto:
        raise ParametroInvalido("Escribe un valor")

    if parametro.tipo_dato in ("ENTERO", "DECIMAL"):
        try:
            numero = Decimal(texto.replace(",", "."))
        except InvalidOperation:
            raise ParametroInvalido("El valor debe ser un número")
        if not numero.is_finite():
            raise ParametroInvalido("El valor debe ser un número")
        if parametro.tipo_dato == "ENTERO":
            if numero != numero.to_integral_value():
                raise ParametroInvalido("El valor debe ser un número entero, sin decimales")
            numero = numero.to_integral_value()
        minimo, maximo = parametro.valor_minimo, parametro.valor_maximo
        if minimo is not None and numero < minimo or maximo is not None and numero > maximo:
            if minimo is not None and maximo is not None:
                raise ParametroInvalido(f"El valor debe estar entre {_numero(minimo)} y {_numero(maximo)}")
            if minimo is not None:
                raise ParametroInvalido(f"El valor debe ser mayor o igual a {_numero(minimo)}")
            raise ParametroInvalido(f"El valor debe ser menor o igual a {_numero(maximo)}")
        valor = str(int(numero)) if parametro.tipo_dato == "ENTERO" else format(numero.normalize(), "f")
    elif parametro.tipo_dato == "BOOLEANO":
        if texto.lower() in VERDADERO:
            valor = "true"
        elif texto.lower() in FALSO:
            valor = "false"
        else:
            raise ParametroInvalido("El valor debe ser sí o no")
    else:
        valor = texto
        if len(valor) > 255:
            raise ParametroInvalido("El valor no puede tener más de 255 caracteres")
        if parametro.codigo == PAR_LLM_MODELO:
            valor = valor.lower()
            if not PATRON_MODELO.fullmatch(valor):
                raise ParametroInvalido(
                    "El nombre del modelo solo admite letras minúsculas, números, puntos y guiones (ej.: gpt-5.4-mini)"
                )

    # Reglas entre parámetros: el solapamiento debe ser menor que el tamaño del fragmento
    if parametro.codigo == PAR_CHUNK_SOLAPAMIENTO:
        tamanio = obtener_entero(db, PAR_CHUNK_TAMANIO, 1000)
        if int(valor) >= tamanio:
            raise ParametroInvalido(f"El solapamiento debe ser menor que el tamaño del fragmento ({tamanio})")
    if parametro.codigo == PAR_CHUNK_TAMANIO:
        solapamiento = obtener_entero(db, PAR_CHUNK_SOLAPAMIENTO, 150)
        if int(valor) <= solapamiento:
            raise ParametroInvalido(f"El tamaño debe ser mayor que el solapamiento actual ({solapamiento})")

    return valor