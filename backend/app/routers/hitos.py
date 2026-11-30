"""Fechas clave del contrato y alertas de vencimiento (Avance 9.1)."""

from datetime import date
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Request, Response, status

from app.deps import DbSession, UsuarioActual
from app.routers.contratos import _obtener_propio
from app.schemas import HitoEntrada, HitoProximoSalida, HitosContrato, HitoSalida, OpcionCatalogo
from app.services.hitos import (
    HitoDetalle,
    actualizar_hito,
    calendario_ics,
    dias_alerta,
    extraer_hitos,
    listar_hitos,
    proximos,
)
from app.services.llm import ErrorLLM

router = APIRouter(tags=["Fechas clave"])


def _salida(d: HitoDetalle) -> HitoSalida:
    return HitoSalida(
        id_hito=d.hito.id_hito,
        tipo=OpcionCatalogo(codigo=d.tipo.codigo, nombre=d.tipo.nombre),
        descripcion=d.hito.descripcion,
        fecha_limite=d.hito.fecha_limite,
        cumplido=d.hito.fecha_cumplimiento is not None,
        fecha_cumplimiento=d.hito.fecha_cumplimiento,
        id_clausula=d.clausula.id_clausula,
        numero_clausula=d.clausula.numero_orden,
        titulo_clausula=d.clausula.titulo,
    )


@router.get("/hitos/proximos", response_model=list[HitoProximoSalida])
def proximos_vencimientos(db: DbSession, usuario: UsuarioActual):
    """Fechas clave pendientes de todos mis contratos que vencen pronto o ya vencieron."""
    hoy = date.today()
    return [
        HitoProximoSalida(**_salida(d).model_dump(), id_contrato=k.id_contrato, nombre_contrato=k.nombre_archivo,
                          dias_restantes=(d.hito.fecha_limite - hoy).days)
        for d, k in proximos(db, usuario)
    ]


@router.get("/contratos/{id_contrato}/hitos", response_model=HitosContrato)
def ver_hitos(id_contrato: int, db: DbSession, usuario: UsuarioActual):
    contrato = _obtener_propio(db, id_contrato, usuario)[0]
    return HitosContrato(dias_alerta=dias_alerta(db), hitos=[_salida(d) for d in listar_hitos(db, contrato)])


@router.post("/contratos/{id_contrato}/hitos", response_model=HitosContrato)
def extraer(id_contrato: int, request: Request, db: DbSession, usuario: UsuarioActual):
    """Extrae con IA las fechas clave del contrato (reemplaza las anteriores)."""
    contrato = _obtener_propio(db, id_contrato, usuario)[0]
    try:
        hitos = extraer_hitos(db, request, usuario, contrato)
    except ValueError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error))
    except ErrorLLM as error:
        db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(error))
    return HitosContrato(dias_alerta=dias_alerta(db), hitos=[_salida(d) for d in hitos])


@router.patch("/contratos/{id_contrato}/hitos/{id_hito}", response_model=HitoSalida)
def actualizar(id_contrato: int, id_hito: int, datos: HitoEntrada, request: Request,
               db: DbSession, usuario: UsuarioActual):
    """Corrige la fecha de un hito o lo marca como cumplido."""
    contrato = _obtener_propio(db, id_contrato, usuario)[0]
    try:
        detalle = actualizar_hito(db, request, usuario, contrato, id_hito,
                                  fecha_limite=datos.fecha_limite, cumplido=datos.cumplido)
    except LookupError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error))
    return _salida(detalle)


@router.get("/contratos/{id_contrato}/hitos/calendario.ics")
def calendario(id_contrato: int, db: DbSession, usuario: UsuarioActual):
    """Fechas clave en formato iCalendar para importarlas en Google Calendar u Outlook."""
    contrato = _obtener_propio(db, id_contrato, usuario)[0]
    nombre = quote(f"{Path(contrato.nombre_archivo).stem[:100] or 'contrato'} - fechas.ics", safe="")
    return Response(
        content=calendario_ics(contrato, listar_hitos(db, contrato)),
        media_type="text/calendar; charset=utf-8",
        headers={"Content-Disposition": f"attachment; filename=\"fechas.ics\"; filename*=utf-8''{nombre}"},
    )