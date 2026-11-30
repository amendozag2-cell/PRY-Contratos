"""Validación estricta de correos electrónicos.

No basta con que tenga una «@»: se revisa la sintaxis completa (RFC 5321/5322, con la librería
email-validator), que el dominio tenga una extensión válida, los errores de escritura más comunes
en los proveedores conocidos (gmial.com, hotmial.com, gmail.con...) y, si está activado, que el
dominio exista y reciba correos (consulta DNS de registros MX).
"""

import difflib

from email_validator import EmailNotValidError, EmailUndeliverableError, validate_email

# Dominios correctos de los proveedores más usados en Ecuador
DOMINIOS_CONOCIDOS = {
    "gmail.com", "googlemail.com", "hotmail.com", "hotmail.es", "outlook.com", "outlook.es", "live.com",
    "live.com.mx", "msn.com", "yahoo.com", "yahoo.es", "ymail.com", "icloud.com", "me.com", "proton.me",
    "protonmail.com", "aol.com", "mail.com", "gmx.com", "zoho.com", "yandex.com",
}
# Nombre del proveedor -> dominio sugerido
PROVEEDORES = {
    "gmail": "gmail.com", "hotmail": "hotmail.com", "outlook": "outlook.com", "yahoo": "yahoo.com",
    "icloud": "icloud.com", "live": "live.com",
}
# Proveedores que solo usan un dominio (gmail.com): cualquier otra extensión es un error
PROVEEDORES_DOMINIO_UNICO = {"gmail", "icloud"}
# Extensiones que son errores típicos al escribir ".com"
EXTENSIONES_ERRADAS = {"con", "co", "cm", "cmo", "ocm", "om", "vom", "xom", "cpm", "coom", "comm", "comn", "clm"}
# Nombres que se parecen a un proveedor pero son servicios reales distintos
NOMBRES_VALIDOS = {"mail", "gmx", "aol", "msn", "me", "proton", "protonmail", "zoho", "yandex", "ymail", "googlemail"}

TIEMPO_DNS_SEGUNDOS = 5


def _traducir(error: EmailNotValidError) -> str:
    """Convierte el mensaje en inglés de email-validator en una frase clara en español."""
    texto = str(error).lower()
    if isinstance(error, EmailUndeliverableError) or "does not exist" in texto or "does not accept email" in texto \
            or "does not send email" in texto:
        return "El dominio del correo no existe o no recibe correos. Revisa lo que va después de la @"
    if "character" in texto or "not allowed" in texto or "space" in texto:
        return "El correo tiene espacios o caracteres no permitidos (como tildes, ñ, comas o paréntesis)"
    if "after the @" in texto and "should have a period" in texto:
        return "Al dominio le falta la extensión, por ejemplo .com o .ec"
    if "after the @" in texto or "domain" in texto:
        return "El dominio del correo (lo que va después de la @) no es válido"
    if "before the @" in texto:
        return "Falta el nombre antes de la @"
    if "@-sign" in texto:
        return "El correo debe tener exactamente una @, por ejemplo nombre@dominio.com"
    if "period" in texto or "dot" in texto:
        return "El correo no puede empezar ni terminar en punto, ni tener dos puntos seguidos"
    if "too long" in texto:
        return "El correo es demasiado largo"
    return "El correo no es válido. Revisa que tenga el formato nombre@dominio.com"


def sugerir_dominio(dominio: str) -> str | None:
    """Si el dominio parece un proveedor conocido mal escrito, devuelve el dominio correcto."""
    if dominio in DOMINIOS_CONOCIDOS:
        return None
    partes = dominio.split(".")
    nombre = partes[0]
    if nombre in PROVEEDORES:
        # gmail.co, gmail.com.ec -> gmail.com; hotmail.con -> hotmail.com (pero hotmail.cl es válido)
        if nombre in PROVEEDORES_DOMINIO_UNICO or partes[-1] in EXTENSIONES_ERRADAS:
            return PROVEEDORES[nombre]
        return None
    if nombre in NOMBRES_VALIDOS or len(partes) != 2:
        return None
    parecido = difflib.get_close_matches(nombre, PROVEEDORES, n=1, cutoff=0.75)  # gmial, hotmial, outlok
    return PROVEEDORES[parecido[0]] if parecido else None


def validar_correo(correo: str, *, verificar_dominio: bool = False) -> str:
    """Devuelve el correo normalizado (en minúsculas) o lanza ValueError con un mensaje en español."""
    correo = (correo or "").strip().lower()
    if not correo:
        raise ValueError("Escribe tu correo electrónico")
    try:
        resultado = validate_email(
            correo, check_deliverability=False, allow_smtputf8=False, allow_quoted_local=False,
            allow_domain_literal=False, allow_display_name=False,
        )
    except EmailNotValidError as error:
        raise ValueError(_traducir(error)) from None

    local, dominio = resultado.local_part, resultado.domain
    extension = dominio.rsplit(".", 1)[-1]
    if not extension.isalpha() or len(extension) < 2:
        raise ValueError(f"La extensión «.{extension}» del dominio no es válida (por ejemplo .com, .ec, .es)")
    sugerencia = sugerir_dominio(dominio)
    if sugerencia:
        raise ValueError(f"El dominio «{dominio}» parece mal escrito. ¿Quisiste decir {local}@{sugerencia}?")

    if verificar_dominio:
        try:
            validate_email(correo, check_deliverability=True, timeout=TIEMPO_DNS_SEGUNDOS)
        except EmailNotValidError as error:
            raise ValueError(_traducir(error)) from None
    return f"{local}@{dominio}"