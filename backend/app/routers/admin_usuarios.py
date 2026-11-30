"""Administración de usuarios (Avance 9.2).

Reglas:
- No se borra a nadie: se desactiva (borrado lógico) para conservar sus contratos y la auditoría.
  Una cuenta desactivada pierde el acceso de inmediato, aunque tenga una sesión abierta.
- El administrador no puede desactivarse ni cambiarse el rol a sí mismo, y el sistema nunca se
  queda sin un administrador activo.
- Cada cambio queda en la auditoría con el valor anterior y el nuevo.
"""

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import exists, func, or_, select

from app.constantes import (
    ACC_CAMBIO_ESTADO_USUARIO,
    ACC_CAMBIO_ROL_USUARIO,
    CAT_ESTADO_ANALISIS,
    EST_ANALIZADO,
    ROL_ADMINISTRADOR,
    ROL_PYME,
)
from app.deps import Administrador, DbSession, requiere_administrador
from app.models import (
    ESTADO_ACTIVO,
    ESTADO_INACTIVO,
    Auditoria,
    CatalogoDetalle,
    Contrato,
    DocumentoFirma,
    Firma,
    IdentidadExterna,
    Rol,
    Usuario,
)
from app.schemas import (
    AuditoriaSalida,
    CambioEstadoUsuario,
    CambioRolUsuario,
    OpcionCatalogo,
    TotalesUsuarios,
    UsuarioAdminDetalle,
    UsuarioAdminPagina,
    UsuarioAdminSalida,
)
from app.services.auditoria import registrar_evento
from app.services.catalogos import obtener_id_detalle

router = APIRouter(
    prefix="/admin/usuarios",
    tags=["Administración"],
    dependencies=[Depends(requiere_administrador)],
)


def _contratos():
    return (
        select(func.count(Contrato.id_contrato))
        .where(Contrato.id_usuario == Usuario.id_usuario, Contrato.estado == ESTADO_ACTIVO)
        .correlate(Usuario)
        .scalar_subquery()
    )


def _acceso_google():
    return exists().where(
        IdentidadExterna.id_usuario == Usuario.id_usuario, IdentidadExterna.estado == ESTADO_ACTIVO
    ).correlate(Usuario)


def _consulta():
    return select(Usuario, _contratos().label("contratos"), _acceso_google().label("google"))


def _salida(usuario: Usuario, contratos: int, google: bool) -> UsuarioAdminSalida:
    return UsuarioAdminSalida(
        id_usuario=usuario.id_usuario,
        correo=usuario.correo,
        nombres=usuario.nombres,
        apellidos=usuario.apellidos,
        rol=OpcionCatalogo(codigo=usuario.rol.codigo, nombre=usuario.rol.nombre),
        nombre_empresa=usuario.nombre_empresa,
        ruc_empresa=usuario.ruc_empresa,
        estado=usuario.estado,
        fecha_creacion=usuario.fecha_creacion,
        fecha_ultimo_acceso=usuario.fecha_ultimo_acceso,
        acceso_google=bool(google),
        contratos=contratos or 0,
    )


def _obtener(db, id_usuario: int) -> Usuario:
    usuario = db.get(Usuario, id_usuario)
    if usuario is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El usuario no existe")
    return usuario


def _administradores_activos(db) -> int:
    return db.scalar(
        select(func.count(Usuario.id_usuario))
        .join(Rol, Rol.id_rol == Usuario.id_rol)
        .where(Rol.codigo == ROL_ADMINISTRADOR, Usuario.estado == ESTADO_ACTIVO)
    )


def _detalle(db, usuario: Usuario) -> UsuarioAdminDetalle:
    _, contratos, google = db.execute(_consulta().where(Usuario.id_usuario == usuario.id_usuario)).one()
    analizados = db.scalar(
        select(func.count(Contrato.id_contrato)).where(
            Contrato.id_usuario == usuario.id_usuario,
            Contrato.estado == ESTADO_ACTIVO,
            Contrato.id_estado_analisis == obtener_id_detalle(db, CAT_ESTADO_ANALISIS, EST_ANALIZADO),
        )
    )
    firmados = db.scalar(
        select(func.count(func.distinct(Contrato.id_contrato)))
        .join(DocumentoFirma, DocumentoFirma.id_contrato == Contrato.id_contrato)
        .join(Firma, Firma.id_documento_firma == DocumentoFirma.id_documento_firma)
        .where(
            Contrato.id_usuario == usuario.id_usuario,
            Contrato.estado == ESTADO_ACTIVO,
            DocumentoFirma.estado == ESTADO_ACTIVO,
            Firma.estado == ESTADO_ACTIVO,
        )
    )
    # Lo que hizo el usuario y lo que se le hizo a su cuenta (cambios de estado o de rol)
    filas = db.execute(
        select(Auditoria, CatalogoDetalle.codigo, CatalogoDetalle.nombre)
        .join(CatalogoDetalle, CatalogoDetalle.id_catalogo_detalle == Auditoria.id_accion)
        .where(or_(
            Auditoria.id_usuario == usuario.id_usuario,
            (Auditoria.tabla_afectada == "seg_usuario") & (Auditoria.id_registro == usuario.id_usuario),
        ))
        .order_by(Auditoria.fecha_evento.desc(), Auditoria.id_auditoria.desc())
        .limit(15)
    ).all()
    actividad = [
        AuditoriaSalida(
            id_auditoria=a.id_auditoria, correo_usuario=a.correo_usuario, accion=codigo, accion_nombre=nombre,
            tabla_afectada=a.tabla_afectada, id_registro=a.id_registro, resultado=a.resultado,
            datos_anteriores=a.datos_anteriores, datos_nuevos=a.datos_nuevos, observacion=a.observacion,
            direccion_ip=a.direccion_ip, fecha_evento=a.fecha_evento,
        )
        for a, codigo, nombre in filas
    ]
    return UsuarioAdminDetalle(
        **_salida(usuario, contratos, google).model_dump(),
        contratos_analizados=analizados,
        contratos_firmados=firmados,
        actividad=actividad,
    )


@router.get("", response_model=UsuarioAdminPagina)
def listar(
    db: DbSession,
    buscar: str | None = Query(None, max_length=100),
    rol: Literal["FREELANCER", "PYME", "ADMINISTRADOR"] | None = None,
    estado: Literal["A", "I"] | None = None,
    pagina: int = Query(1, ge=1),
    tamanio: int = Query(15, ge=1, le=100),
):
    consulta = _consulta().join(Rol, Rol.id_rol == Usuario.id_rol)
    if buscar and buscar.strip():
        patron = f"%{buscar.strip()}%"
        consulta = consulta.where(or_(
            Usuario.correo.ilike(patron),
            (Usuario.nombres + " " + Usuario.apellidos).ilike(patron),
            Usuario.nombre_empresa.ilike(patron),
            Usuario.ruc_empresa.ilike(patron),
        ))
    if rol:
        consulta = consulta.where(Rol.codigo == rol)
    if estado:
        consulta = consulta.where(Usuario.estado == estado)

    total = db.scalar(select(func.count()).select_from(consulta.subquery()))
    filas = db.execute(
        consulta.order_by(Usuario.fecha_creacion.desc(), Usuario.id_usuario.desc())
        .offset((pagina - 1) * tamanio)
        .limit(tamanio)
    ).all()

    # Totales de todo el sistema (sin filtros), para las tarjetas de resumen
    por_estado = dict(db.execute(select(Usuario.estado, func.count()).group_by(Usuario.estado)).all())
    por_rol = dict(db.execute(
        select(Rol.codigo, func.count(Usuario.id_usuario)).join(Usuario, Usuario.id_rol == Rol.id_rol)
        .where(Usuario.estado == ESTADO_ACTIVO).group_by(Rol.codigo)
    ).all())
    totales = TotalesUsuarios(
        total=sum(por_estado.values()),
        activos=por_estado.get(ESTADO_ACTIVO, 0),
        inactivos=por_estado.get(ESTADO_INACTIVO, 0),
        por_rol=por_rol,
    )
    return UsuarioAdminPagina(
        elementos=[_salida(u, c, g) for u, c, g in filas],
        total=total, pagina=pagina, tamanio=tamanio, totales=totales,
    )


@router.get("/roles", response_model=list[OpcionCatalogo])
def roles(db: DbSession):
    return [
        OpcionCatalogo(codigo=r.codigo, nombre=r.nombre)
        for r in db.scalars(select(Rol).where(Rol.estado == ESTADO_ACTIVO).order_by(Rol.id_rol))
    ]


@router.get("/{id_usuario}", response_model=UsuarioAdminDetalle)
def detalle(id_usuario: int, db: DbSession):
    return _detalle(db, _obtener(db, id_usuario))


@router.patch("/{id_usuario}/estado", response_model=UsuarioAdminDetalle)
def cambiar_estado(id_usuario: int, datos: CambioEstadoUsuario, request: Request, db: DbSession,
                   admin: Administrador):
    usuario = _obtener(db, id_usuario)
    if usuario.id_usuario == admin.id_usuario:
        raise HTTPException(status.HTTP_409_CONFLICT, "No puedes desactivar tu propia cuenta")
    if usuario.estado == datos.estado:
        return _detalle(db, usuario)
    if (datos.estado == ESTADO_INACTIVO and usuario.codigo_rol == ROL_ADMINISTRADOR
            and _administradores_activos(db) <= 1):
        raise HTTPException(status.HTTP_409_CONFLICT, "No se puede desactivar al único administrador activo")

    anterior = usuario.estado
    usuario.estado = datos.estado
    usuario.usuario_modificacion = admin.id_usuario
    usuario.fecha_modificacion = datetime.now(timezone.utc)
    registrar_evento(
        db, request, ACC_CAMBIO_ESTADO_USUARIO,
        usuario=admin, tabla_afectada="seg_usuario", id_registro=usuario.id_usuario,
        datos_anteriores={"correo": usuario.correo, "estado": anterior},
        datos_nuevos={"correo": usuario.correo, "estado": datos.estado},
        observacion=(datos.motivo or ("Cuenta reactivada" if datos.estado == ESTADO_ACTIVO else None)),
    )
    db.commit()
    return _detalle(db, usuario)


@router.patch("/{id_usuario}/rol", response_model=UsuarioAdminDetalle)
def cambiar_rol(id_usuario: int, datos: CambioRolUsuario, request: Request, db: DbSession, admin: Administrador):
    usuario = _obtener(db, id_usuario)
    if usuario.id_usuario == admin.id_usuario:
        raise HTTPException(status.HTTP_409_CONFLICT, "No puedes cambiar tu propio rol")
    rol = db.scalar(select(Rol).where(Rol.codigo == datos.rol, Rol.estado == ESTADO_ACTIVO))
    if rol is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "El rol seleccionado no está disponible")
    if rol.id_rol == usuario.id_rol and not (datos.nombre_empresa or datos.ruc_empresa):
        return _detalle(db, usuario)
    if (usuario.codigo_rol == ROL_ADMINISTRADOR and rol.codigo != ROL_ADMINISTRADOR
            and usuario.estado == ESTADO_ACTIVO and _administradores_activos(db) <= 1):
        raise HTTPException(status.HTTP_409_CONFLICT, "No se puede quitar el rol al único administrador activo")

    anterior = {"rol": usuario.codigo_rol, "nombre_empresa": usuario.nombre_empresa, "ruc_empresa": usuario.ruc_empresa}
    if rol.codigo == ROL_PYME:
        nombre_empresa = datos.nombre_empresa or usuario.nombre_empresa
        if not nombre_empresa:
            raise HTTPException(
                status.HTTP_422_UNPROCESSABLE_CONTENT,
                "Para cambiar la cuenta a PYME indica el nombre de la empresa",
            )
        usuario.nombre_empresa = nombre_empresa
        usuario.ruc_empresa = datos.ruc_empresa or usuario.ruc_empresa
    # En los demás roles se conservan los datos de empresa que tuviera (no se pierde información)

    usuario.id_rol = rol.id_rol
    usuario.rol = rol
    usuario.usuario_modificacion = admin.id_usuario
    usuario.fecha_modificacion = datetime.now(timezone.utc)
    registrar_evento(
        db, request, ACC_CAMBIO_ROL_USUARIO,
        usuario=admin, tabla_afectada="seg_usuario", id_registro=usuario.id_usuario,
        datos_anteriores={"correo": usuario.correo, **anterior},
        datos_nuevos={"correo": usuario.correo, "rol": rol.codigo, "nombre_empresa": usuario.nombre_empresa,
                      "ruc_empresa": usuario.ruc_empresa},
    )
    db.commit()
    return _detalle(db, usuario)