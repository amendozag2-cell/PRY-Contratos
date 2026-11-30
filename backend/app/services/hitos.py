"""Fechas clave del contrato (hitos): pagos, entregas, vencimientos, renovaciones y otras obligaciones.

1. El LLM lee todas las cláusulas y devuelve los hitos con la cláusula de origen. Solo pone
   fecha cuando el contrato la indica de forma exacta; los plazos relativos ("30 días después de
   la entrega") quedan sin fecha y el usuario la completa.
2. El usuario corrige fechas y marca hitos como cumplidos.
3. Los hitos pendientes que vencen dentro de DIAS_ALERTA_HITO días se avisan en el panel, y se
   pueden exportar a un calendario (.ics) para Google Calendar u Outlook.
"""

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone

from fastapi import Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.constantes import ACC_ACTUALIZACION_HITO, ACC_EXTRACCION_HITOS, CAT_TIPO_HITO, PAR_DIAS_ALERTA_HITO, PAR_LLM_MODELO
from app.models import ESTADO_ACTIVO, CatalogoDetalle, Clausula, Contrato, Hito, Usuario
from app.services.auditoria import registrar_evento
from app.services.catalogos import listar_detalles
from app.services.llm import HitosExtraidos, generar_estructurado
from app.services.parametros import obtener_entero, obtener_parametro

MAX_CARACTERES_CONTRATO = 30000
MAX_HITOS = 40

INSTRUCCIONES_HITOS = """Eres un asistente que ayuda a freelancers y PYMEs de Ecuador a no olvidar las fechas importantes de sus contratos. Lee las cláusulas y extrae cada fecha u obligación con plazo.

Tipos:
- PAGO: pagos, anticipos, cuotas, facturación.
- ENTREGA: entregas de productos, informes o avances.
- VENCIMIENTO: fin de la vigencia del contrato o de una garantía.
- RENOVACION: renovación automática o plazo para avisar que no se renueva.
- OBLIGACION: otras obligaciones con plazo (reuniones, avisos, preavisos de terminación).

Reglas:
1. "clausula" es el número entre corchetes de la cláusula de donde sale el hito.
2. "fecha" solo si el contrato indica una fecha exacta (día, mes y año), en formato AAAA-MM-DD. Si el plazo es relativo ("30 días después de la entrega", "cada mes"), pon null y explica el plazo en la descripción.
3. "descripcion": quién debe hacer qué, en una oración breve en español sencillo (máximo 200 caracteres). Incluye montos si los hay.
4. No inventes fechas ni obligaciones que no estén en el contrato. Si no hay ninguna, devuelve la lista vacía.
5. Máximo {maximo} hitos."""


@dataclass
class HitoDetalle:
    hito: Hito
    tipo: CatalogoDetalle
    clausula: Clausula


def _fecha(valor: str | None) -> date | None:
    try:
        return date.fromisoformat(valor.strip()) if valor else None
    except ValueError:
        return None


def _mensaje(contrato: Contrato, clausulas: list[Clausula]) -> str:
    partes = [f"Fecha de hoy: {date.today().isoformat()}", f"Contrato: {contrato.nombre_archivo}", "", "CLÁUSULAS:"]
    total = 0
    for c in clausulas:
        texto = f"[{c.numero_orden}] {c.titulo or ''}\n{c.contenido}".strip()
        total += len(texto)
        if total > MAX_CARACTERES_CONTRATO:
            break
        partes.append(texto)
    return "\n\n".join(partes)


def listar_hitos(db: Session, contrato: Contrato) -> list[HitoDetalle]:
    return [
        HitoDetalle(h, t, c) for h, t, c in db.execute(
            select(Hito, CatalogoDetalle, Clausula)
            .join(Clausula, Clausula.id_clausula == Hito.id_clausula)
            .join(CatalogoDetalle, CatalogoDetalle.id_catalogo_detalle == Hito.id_tipo_hito)
            .where(Clausula.id_contrato == contrato.id_contrato, Hito.estado == ESTADO_ACTIVO)
            .order_by(Hito.fecha_limite.asc().nulls_last(), Clausula.numero_orden, Hito.id_hito)
        ).all()
    ]


def extraer_hitos(db: Session, request: Request, usuario: Usuario, contrato: Contrato) -> list[HitoDetalle]:
    """Extrae los hitos con el LLM. Reemplaza los anteriores (se inactivan)."""
    clausulas = list(db.scalars(
        select(Clausula)
        .where(Clausula.id_contrato == contrato.id_contrato, Clausula.estado == ESTADO_ACTIVO)
        .order_by(Clausula.numero_orden)
    ))
    if not clausulas:
        raise ValueError("El contrato no tiene cláusulas")

    modelo = obtener_parametro(db, PAR_LLM_MODELO, "gpt-5.4-mini")
    respuesta = generar_estructurado(
        modelo, INSTRUCCIONES_HITOS.format(maximo=MAX_HITOS), _mensaje(contrato, clausulas), HitosExtraidos
    )
    tipos = {d.codigo: d.id_catalogo_detalle for d in listar_detalles(db, CAT_TIPO_HITO)}
    por_numero = {c.numero_orden: c for c in clausulas}

    ahora = datetime.now(timezone.utc)
    anteriores = [d.hito for d in listar_hitos(db, contrato)]
    for hito in anteriores:
        hito.estado = "I"
        hito.usuario_modificacion = usuario.id_usuario
        hito.fecha_modificacion = ahora

    nuevos = 0
    for extraido in respuesta.hitos[:MAX_HITOS]:
        clausula = por_numero.get(extraido.clausula)
        descripcion = extraido.descripcion.strip()[:255]
        if clausula is None or extraido.tipo not in tipos or not descripcion:
            continue
        db.add(Hito(
            id_clausula=clausula.id_clausula,
            id_tipo_hito=tipos[extraido.tipo],
            descripcion=descripcion,
            fecha_limite=_fecha(extraido.fecha),
            usuario_creacion=usuario.id_usuario,
        ))
        nuevos += 1

    db.flush()
    registrar_evento(
        db, request, ACC_EXTRACCION_HITOS,
        usuario=usuario, tabla_afectada="con_hito", id_registro=contrato.id_contrato,
        datos_nuevos={"contrato": contrato.id_contrato, "hitos": nuevos, "reemplazados": len(anteriores),
                      "modelo": modelo},
    )
    db.commit()
    return listar_hitos(db, contrato)


def actualizar_hito(db: Session, request: Request, usuario: Usuario, contrato: Contrato, id_hito: int, *,
                    fecha_limite: date | None, cumplido: bool) -> HitoDetalle:
    detalle = next((d for d in listar_hitos(db, contrato) if d.hito.id_hito == id_hito), None)
    if detalle is None:
        raise LookupError("Fecha clave no encontrada")
    hito = detalle.hito
    anterior = {"fecha_limite": hito.fecha_limite.isoformat() if hito.fecha_limite else None,
                "cumplido": hito.fecha_cumplimiento is not None}
    ahora = datetime.now(timezone.utc)
    hito.fecha_limite = fecha_limite
    if cumplido and hito.fecha_cumplimiento is None:
        hito.fecha_cumplimiento = ahora
    elif not cumplido:
        hito.fecha_cumplimiento = None
    hito.usuario_modificacion = usuario.id_usuario
    hito.fecha_modificacion = ahora
    registrar_evento(
        db, request, ACC_ACTUALIZACION_HITO,
        usuario=usuario, tabla_afectada="con_hito", id_registro=hito.id_hito,
        datos_anteriores=anterior,
        datos_nuevos={"fecha_limite": fecha_limite.isoformat() if fecha_limite else None, "cumplido": cumplido},
    )
    db.commit()
    return detalle


def dias_alerta(db: Session) -> int:
    return obtener_entero(db, PAR_DIAS_ALERTA_HITO, 7)


def proximos(db: Session, usuario: Usuario) -> list[tuple[HitoDetalle, Contrato]]:
    """Hitos pendientes de todos los contratos del usuario que vencen pronto o ya vencieron."""
    limite = date.today() + timedelta(days=dias_alerta(db))
    return [
        (HitoDetalle(h, t, c), k) for h, t, c, k in db.execute(
            select(Hito, CatalogoDetalle, Clausula, Contrato)
            .join(Clausula, Clausula.id_clausula == Hito.id_clausula)
            .join(Contrato, Contrato.id_contrato == Clausula.id_contrato)
            .join(CatalogoDetalle, CatalogoDetalle.id_catalogo_detalle == Hito.id_tipo_hito)
            .where(
                Contrato.id_usuario == usuario.id_usuario,
                Contrato.estado == ESTADO_ACTIVO,
                Hito.estado == ESTADO_ACTIVO,
                Hito.fecha_cumplimiento.is_(None),
                Hito.fecha_limite.is_not(None),
                Hito.fecha_limite <= limite,
            )
            .order_by(Hito.fecha_limite, Hito.id_hito)
        ).all()
    ]


# ---------------------------------------------------------------- calendario
def _escapar(texto: str) -> str:
    return texto.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


def _plegar(linea: str) -> str:
    """Divide las líneas de más de 75 bytes, como exige el formato iCalendar (RFC 5545)."""
    partes, actual = [], ""
    for caracter in linea:
        if len((actual + caracter).encode()) > 75:
            partes.append(actual)
            actual = " " + caracter
        else:
            actual += caracter
    return "\r\n".join([*partes, actual])


def calendario_ics(contrato: Contrato, hitos: list[HitoDetalle]) -> str:
    """Archivo .ics con un evento de día completo por cada hito con fecha (aviso un día antes)."""
    sello = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PRY-Contratos//Fechas clave//ES", "CALSCALE:GREGORIAN"]
    for d in hitos:
        if d.hito.fecha_limite is None:
            continue
        inicio = d.hito.fecha_limite
        lineas += [
            "BEGIN:VEVENT",
            f"UID:hito-{d.hito.id_hito}@pry-contratos",
            f"DTSTAMP:{sello}",
            f"DTSTART;VALUE=DATE:{inicio:%Y%m%d}",
            f"DTEND;VALUE=DATE:{inicio + timedelta(days=1):%Y%m%d}",
            f"SUMMARY:{_escapar(f'{d.tipo.nombre}: {d.hito.descripcion}')}",
            f"DESCRIPTION:{_escapar(f'Contrato {contrato.nombre_archivo}, cláusula {d.clausula.numero_orden}')}",
            "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:-P1D", f"DESCRIPTION:{_escapar(d.hito.descripcion)}", "END:VALARM",
            "END:VEVENT",
        ]
    lineas.append("END:VCALENDAR")
    return "\r\n".join(_plegar(linea) for linea in lineas) + "\r\n"