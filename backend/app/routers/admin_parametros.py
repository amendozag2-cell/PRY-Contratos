"""Administración de los parámetros del sistema (Avance 9.2)."""

from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import aliased

from app.constantes import ACC_MODIFICACION_PARAMETRO, CAT_ACCION_AUDITORIA
from app.deps import Administrador, DbSession, requiere_administrador
from app.models import ESTADO_ACTIVO, Auditoria, CatalogoDetalle, Parametro, Usuario
from app.schemas import CambioParametro, OpcionCatalogo, ParametroActualizar, ParametroSalida
from app.services.auditoria import registrar_evento
from app.services.catalogos import obtener_id_detalle
from app.services.parametros import ParametroInvalido, normalizar_valor

router = APIRouter(
    prefix="/admin/parametros",
    tags=["Administración"],
    dependencies=[Depends(requiere_administrador)],
)


def _salida(parametro: Parametro, modificado_por: str | None) -> ParametroSalida:
    return ParametroSalida(
        id_parametro=parametro.id_parametro,
        codigo=parametro.codigo,
        nombre=parametro.nombre,
        descripcion=parametro.descripcion,
        valor=parametro.valor,
        tipo_dato=parametro.tipo_dato,
        grupo=OpcionCatalogo(codigo=parametro.grupo.codigo, nombre=parametro.grupo.nombre),
        valor_minimo=float(parametro.valor_minimo) if parametro.valor_minimo is not None else None,
        valor_maximo=float(parametro.valor_maximo) if parametro.valor_maximo is not None else None,
        editable=parametro.editable,
        fecha_modificacion=parametro.fecha_modificacion,
        modificado_por=modificado_por,
    )


def _consulta():
    modificador = aliased(Usuario)
    grupo = aliased(CatalogoDetalle)
    return (
        select(Parametro, modificador.correo)
        .join(grupo, grupo.id_catalogo_detalle == Parametro.id_grupo)
        .outerjoin(modificador, modificador.id_usuario == Parametro.usuario_modificacion)
        .where(Parametro.estado == ESTADO_ACTIVO)
        .order_by(grupo.orden, Parametro.nombre)
    )


def _obtener(db, codigo: str) -> Parametro:
    parametro = db.scalar(
        select(Parametro).where(Parametro.codigo == codigo.upper(), Parametro.estado == ESTADO_ACTIVO)
    )
    if parametro is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El parámetro no existe")
    return parametro


@router.get("", response_model=list[ParametroSalida])
def listar(db: DbSession):
    return [_salida(p, correo) for p, correo in db.execute(_consulta()).all()]


@router.put("/{codigo}", response_model=ParametroSalida)
def actualizar(codigo: str, datos: ParametroActualizar, request: Request, db: DbSession, admin: Administrador):
    parametro = _obtener(db, codigo)
    if not parametro.editable:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"«{parametro.nombre}» no se puede cambiar desde la aplicación. {parametro.descripcion or ''}".strip(),
        )
    try:
        valor = normalizar_valor(db, parametro, datos.valor)
    except ParametroInvalido as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, f"{parametro.nombre}: {error}")

    if valor != parametro.valor:
        anterior = parametro.valor
        parametro.valor = valor
        parametro.usuario_modificacion = admin.id_usuario
        parametro.fecha_modificacion = datetime.now(timezone.utc)
        registrar_evento(
            db, request, ACC_MODIFICACION_PARAMETRO,
            usuario=admin, tabla_afectada="cat_parametro", id_registro=parametro.id_parametro,
            datos_anteriores={"codigo": parametro.codigo, "valor": anterior},
            datos_nuevos={"codigo": parametro.codigo, "valor": valor},
            observacion=parametro.nombre[:255],
        )
        db.commit()

    fila = db.execute(_consulta().where(Parametro.id_parametro == parametro.id_parametro)).one()
    return _salida(*fila)


@router.get("/{codigo}/historial", response_model=list[CambioParametro])
def historial(codigo: str, db: DbSession):
    """Últimos cambios del parámetro, leídos de la auditoría (que es inmutable)."""
    parametro = _obtener(db, codigo)
    eventos = db.scalars(
        select(Auditoria)
        .where(
            Auditoria.id_accion == obtener_id_detalle(db, CAT_ACCION_AUDITORIA, ACC_MODIFICACION_PARAMETRO),
            Auditoria.tabla_afectada == "cat_parametro",
            Auditoria.id_registro == parametro.id_parametro,
        )
        .order_by(Auditoria.fecha_evento.desc(), Auditoria.id_auditoria.desc())
        .limit(20)
    ).all()
    return [
        CambioParametro(
            fecha_evento=e.fecha_evento,
            correo_usuario=e.correo_usuario,
            valor_anterior=(e.datos_anteriores or {}).get("valor"),
            valor_nuevo=(e.datos_nuevos or {}).get("valor"),
        )
        for e in eventos
    ]