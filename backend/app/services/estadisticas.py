"""Panel de estadísticas (Avance 9.3).

Todo se calcula sobre los contratos activos creados en el período elegido. Con alcance PROPIO se
cuentan solo los del usuario; con alcance SISTEMA (solo administrador), los de todos, más los
indicadores de usuarios y accesos.
"""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, null, select
from sqlalchemy.orm import Session, aliased

from app.config import settings
from app.constantes import (
    ACC_INICIO_SESION,
    ACC_INICIO_SESION_FALLIDO,
    CAT_ACCION_AUDITORIA,
    CAT_ESTADO_ANALISIS,
    CP_ACEPTADA,
    CP_MODIFICADA,
    CP_RECHAZADA,
    EST_ANALIZADO,
    EST_ERROR,
)
from app.models import (
    ESTADO_ACTIVO,
    Auditoria,
    CatalogoDetalle,
    Clausula,
    ClausulaFundamento,
    Condicion,
    Contrapropuesta,
    Contrato,
    DocumentoFirma,
    DocumentoRag,
    Firma,
    FragmentoRag,
    Hito,
    NivelRiesgo,
    Rol,
    Usuario,
)
from app.schemas import (
    ConteoCategoria,
    Estadisticas,
    IndicadoresEstadistica,
    IndicadoresSistema,
    NormaCitada,
    PuntoSerie,
)
from app.services.catalogos import obtener_id_detalle

# Mismos cortes que usa la interfaz para el puntaje global (0-100)
CORTE_MEDIO = 34
CORTE_ALTO = 67
MAXIMO_CATEGORIAS = 8


def granularidad(desde: date, hasta: date) -> str:
    dias = (hasta - desde).days + 1
    if dias <= 31:
        return "DIA"
    if dias <= 184:
        return "SEMANA"
    return "MES"


def _inicio_balde(dia: date, paso: str) -> date:
    if paso == "SEMANA":
        return dia - timedelta(days=dia.weekday())
    if paso == "MES":
        return dia.replace(day=1)
    return dia


def _siguiente(dia: date, paso: str) -> date:
    if paso == "DIA":
        return dia + timedelta(days=1)
    if paso == "SEMANA":
        return dia + timedelta(days=7)
    return (dia.replace(day=28) + timedelta(days=4)).replace(day=1)


def _baldes(desde: date, hasta: date, paso: str) -> list[date]:
    actual, baldes = _inicio_balde(desde, paso), []
    while actual <= hasta:
        baldes.append(actual)
        actual = _siguiente(actual, paso)
    return baldes


def _conteos(filas, catalogo_colores: dict[str, str] | None = None) -> list[ConteoCategoria]:
    return [
        ConteoCategoria(codigo=codigo, nombre=nombre, cantidad=cantidad,
                        color=(catalogo_colores or {}).get(codigo) or color)
        for codigo, nombre, cantidad, color in filas
    ]


def calcular(db: Session, desde: date, hasta: date, id_usuario: int | None) -> Estadisticas:
    zona = ZoneInfo(settings.zona_horaria)
    inicio = datetime.combine(desde, time.min, tzinfo=zona)
    fin = datetime.combine(hasta + timedelta(days=1), time.min, tzinfo=zona)
    paso = granularidad(desde, hasta)

    # Contratos del alcance: base de todas las consultas
    filtro = [Contrato.estado == ESTADO_ACTIVO, Contrato.fecha_creacion >= inicio, Contrato.fecha_creacion < fin]
    if id_usuario is not None:
        filtro.append(Contrato.id_usuario == id_usuario)
    ids = select(Contrato.id_contrato).where(*filtro).scalar_subquery()

    id_analizado = obtener_id_detalle(db, CAT_ESTADO_ANALISIS, EST_ANALIZADO)
    id_error = obtener_id_detalle(db, CAT_ESTADO_ANALISIS, EST_ERROR)

    # ------------------------------------------------------- contratos
    fila = db.execute(
        select(
            func.count(),
            func.count().filter(Contrato.id_estado_analisis == id_analizado),
            func.count().filter(Contrato.id_estado_analisis == id_error),
            func.avg(Contrato.puntaje_riesgo_global),
            func.avg(Contrato.tiempo_procesamiento_ms),
            func.percentile_cont(0.95).within_group(Contrato.tiempo_procesamiento_ms),
            func.count().filter(Contrato.puntaje_riesgo_global >= CORTE_ALTO),
            func.count().filter(and_(Contrato.puntaje_riesgo_global >= CORTE_MEDIO,
                                     Contrato.puntaje_riesgo_global < CORTE_ALTO)),
            func.count().filter(Contrato.puntaje_riesgo_global < CORTE_MEDIO),
        ).where(*filtro)
    ).one()
    (total, analizados, con_error, promedio, tiempo_prom, tiempo_p95,
     contratos_alto, contratos_medio, contratos_bajo) = fila

    niveles_contrato = [
        ConteoCategoria(codigo="ALTO", nombre="Riesgo alto", cantidad=contratos_alto),
        ConteoCategoria(codigo="MEDIO", nombre="Riesgo medio", cantidad=contratos_medio),
        ConteoCategoria(codigo="BAJO", nombre="Riesgo bajo", cantidad=contratos_bajo),
    ]

    # ------------------------------------------------------- cláusulas
    clausulas_activas = and_(Clausula.id_contrato.in_(ids), Clausula.estado == ESTADO_ACTIVO)
    niveles_clausula = _conteos(db.execute(
        select(NivelRiesgo.codigo, NivelRiesgo.nombre, func.count(Clausula.id_clausula), NivelRiesgo.color_hex)
        .select_from(NivelRiesgo)
        .outerjoin(Clausula, and_(Clausula.id_nivel_riesgo == NivelRiesgo.id_nivel_riesgo, clausulas_activas))
        .group_by(NivelRiesgo.id_nivel_riesgo)
        .order_by(NivelRiesgo.orden)
    ).all())
    por_nivel = {n.codigo: n.cantidad for n in niveles_clausula}
    total_clausulas = db.scalar(select(func.count()).select_from(Clausula).where(clausulas_activas))
    con_respaldo = db.scalar(
        select(func.count(func.distinct(ClausulaFundamento.id_clausula)))
        .select_from(ClausulaFundamento)
        .join(Clausula, Clausula.id_clausula == ClausulaFundamento.id_clausula)
        .where(clausulas_activas, ClausulaFundamento.estado == ESTADO_ACTIVO)
    )

    # Temas con más riesgo (cláusulas de riesgo alto o advertencia)
    categoria = aliased(CatalogoDetalle)
    categorias = _conteos(db.execute(
        select(categoria.codigo, categoria.nombre, func.count(Clausula.id_clausula), categoria.valor)
        .select_from(Clausula)
        .join(categoria, categoria.id_catalogo_detalle == Clausula.id_categoria_riesgo)
        .join(NivelRiesgo, NivelRiesgo.id_nivel_riesgo == Clausula.id_nivel_riesgo)
        .where(clausulas_activas, NivelRiesgo.codigo.in_(("ALTO", "MEDIO")))
        .group_by(categoria.codigo, categoria.nombre, categoria.valor)
        .order_by(func.count(Clausula.id_clausula).desc(), categoria.nombre)
        .limit(MAXIMO_CATEGORIAS)
    ).all())

    # Normas del corpus más citadas como respaldo
    normas = [
        NormaCitada(titulo=titulo, articulo=articulo, citas=citas)
        for titulo, articulo, citas in db.execute(
            select(DocumentoRag.titulo, FragmentoRag.articulo_referencia, func.count())
            .select_from(ClausulaFundamento)
            .join(Clausula, Clausula.id_clausula == ClausulaFundamento.id_clausula)
            .join(FragmentoRag, FragmentoRag.id_fragmento == ClausulaFundamento.id_fragmento)
            .join(DocumentoRag, DocumentoRag.id_documento == FragmentoRag.id_documento)
            .where(clausulas_activas, ClausulaFundamento.estado == ESTADO_ACTIVO)
            .group_by(DocumentoRag.titulo, FragmentoRag.articulo_referencia)
            .order_by(func.count().desc(), DocumentoRag.titulo)
            .limit(MAXIMO_CATEGORIAS)
        ).all()
    ]

    # ------------------------------------------------------- tipos de contrato
    tipo = aliased(CatalogoDetalle)
    tipos = _conteos(db.execute(
        select(func.coalesce(tipo.codigo, "SIN_TIPO"), func.coalesce(tipo.nombre, "Sin clasificar"),
               func.count(Contrato.id_contrato), tipo.valor)
        .select_from(Contrato)
        .outerjoin(tipo, tipo.id_catalogo_detalle == Contrato.id_tipo_contrato)
        .where(*filtro)
        .group_by(tipo.codigo, tipo.nombre, tipo.valor)
        .order_by(func.count(Contrato.id_contrato).desc())
        .limit(MAXIMO_CATEGORIAS)
    ).all())

    # ------------------------------------------------------- negociación
    estado_cp = aliased(CatalogoDetalle)
    propuestas = _conteos(db.execute(
        select(estado_cp.codigo, estado_cp.nombre, func.count(Contrapropuesta.id_contrapropuesta), estado_cp.valor)
        .select_from(Contrapropuesta)
        .join(Clausula, Clausula.id_clausula == Contrapropuesta.id_clausula)
        .join(estado_cp, estado_cp.id_catalogo_detalle == Contrapropuesta.id_estado_contrapropuesta)
        .where(clausulas_activas, Contrapropuesta.estado == ESTADO_ACTIVO)
        .group_by(estado_cp.codigo, estado_cp.nombre, estado_cp.valor, estado_cp.orden)
        .order_by(estado_cp.orden)
    ).all())
    por_estado_cp = {p.codigo: p.cantidad for p in propuestas}

    cobertura = aliased(CatalogoDetalle)
    coberturas = _conteos(db.execute(
        select(cobertura.codigo, cobertura.nombre, func.count(Condicion.id_condicion), cobertura.valor)
        .select_from(Condicion)
        .join(cobertura, cobertura.id_catalogo_detalle == Condicion.id_cobertura)
        .where(Condicion.id_contrato.in_(ids), Condicion.estado == ESTADO_ACTIVO)
        .group_by(cobertura.codigo, cobertura.nombre, cobertura.valor, cobertura.orden)
        .order_by(cobertura.orden)
    ).all())

    firmados = db.scalar(
        select(func.count(func.distinct(DocumentoFirma.id_contrato)))
        .select_from(DocumentoFirma)
        .join(Firma, Firma.id_documento_firma == DocumentoFirma.id_documento_firma)
        .where(DocumentoFirma.id_contrato.in_(ids), DocumentoFirma.estado == ESTADO_ACTIVO,
               Firma.estado == ESTADO_ACTIVO)
    )

    # ------------------------------------------------------- fechas clave
    hoy = datetime.now(zona).date()
    hitos_pendientes, hitos_vencidos = db.execute(
        select(
            func.count().filter(Hito.fecha_limite >= hoy),
            func.count().filter(Hito.fecha_limite < hoy),
        )
        .select_from(Hito)
        .join(Clausula, Clausula.id_clausula == Hito.id_clausula)
        .where(clausulas_activas, Hito.estado == ESTADO_ACTIVO, Hito.fecha_cumplimiento.is_(None))
    ).one()

    # ------------------------------------------------------- serie de tiempo
    unidad = {"DIA": "day", "SEMANA": "week", "MES": "month"}[paso]
    balde = func.date_trunc(unidad, func.timezone(settings.zona_horaria, Contrato.fecha_creacion))
    datos_serie = {
        b.date(): (c, a, p)
        for b, c, a, p in db.execute(
            select(balde, func.count(),
                   func.count().filter(Contrato.id_estado_analisis == id_analizado),
                   func.avg(Contrato.puntaje_riesgo_global))
            .where(*filtro).group_by(balde)
        ).all()
    }

    sistema = None
    nuevos_por_balde: dict[date, int] = {}
    if id_usuario is None:
        balde_usuario = func.date_trunc(unidad, func.timezone(settings.zona_horaria, Usuario.fecha_creacion))
        nuevos_por_balde = {
            b.date(): n for b, n in db.execute(
                select(balde_usuario, func.count())
                .where(Usuario.fecha_creacion >= inicio, Usuario.fecha_creacion < fin)
                .group_by(balde_usuario)
            ).all()
        }
        en_periodo = and_(Auditoria.fecha_evento >= inicio, Auditoria.fecha_evento < fin)
        con_acceso = db.scalar(
            select(func.count(func.distinct(Auditoria.id_usuario))).where(
                en_periodo, Auditoria.id_accion == obtener_id_detalle(db, CAT_ACCION_AUDITORIA, ACC_INICIO_SESION)
            )
        )
        fallidos = db.scalar(
            select(func.count()).select_from(Auditoria).where(
                en_periodo,
                Auditoria.id_accion == obtener_id_detalle(db, CAT_ACCION_AUDITORIA, ACC_INICIO_SESION_FALLIDO),
            )
        )
        por_rol = _conteos(db.execute(
            select(Rol.codigo, Rol.nombre, func.count(Contrato.id_contrato), null())
            .select_from(Contrato)
            .join(Usuario, Usuario.id_usuario == Contrato.id_usuario)
            .join(Rol, Rol.id_rol == Usuario.id_rol)
            .where(*filtro)
            .group_by(Rol.codigo, Rol.nombre, Rol.id_rol)
            .order_by(Rol.id_rol)
        ).all())
        sistema = IndicadoresSistema(
            usuarios_nuevos=sum(nuevos_por_balde.values()),
            usuarios_con_acceso=con_acceso,
            accesos_fallidos=fallidos,
            contratos_por_rol=por_rol,
        )

    serie = []
    for inicio_balde in _baldes(desde, hasta, paso):
        c, a, p = datos_serie.get(inicio_balde, (0, 0, None))
        serie.append(PuntoSerie(
            inicio=inicio_balde, contratos=c, analizados=a,
            riesgo_promedio=round(float(p), 1) if p is not None else None,
            usuarios_nuevos=nuevos_por_balde.get(inicio_balde, 0) if id_usuario is None else None,
        ))

    indicadores = IndicadoresEstadistica(
        contratos=total,
        analizados=analizados,
        con_error=con_error,
        puntaje_promedio=round(float(promedio), 1) if promedio is not None else None,
        clausulas=total_clausulas,
        clausulas_alto=por_nivel.get("ALTO", 0),
        clausulas_medio=por_nivel.get("MEDIO", 0),
        clausulas_con_respaldo=con_respaldo,
        propuestas=sum(por_estado_cp.values()),
        propuestas_aceptadas=por_estado_cp.get(CP_ACEPTADA, 0) + por_estado_cp.get(CP_MODIFICADA, 0),
        propuestas_rechazadas=por_estado_cp.get(CP_RECHAZADA, 0),
        contratos_firmados=firmados,
        hitos_pendientes=hitos_pendientes,
        hitos_vencidos=hitos_vencidos,
        tiempo_promedio_ms=round(float(tiempo_prom)) if tiempo_prom is not None else None,
        tiempo_p95_ms=round(float(tiempo_p95)) if tiempo_p95 is not None else None,
    )

    return Estadisticas(
        alcance="PROPIO" if id_usuario is not None else "SISTEMA",
        desde=desde, hasta=hasta, granularidad=paso,
        indicadores=indicadores, serie=serie,
        niveles_contrato=niveles_contrato, niveles_clausula=niveles_clausula,
        categorias_riesgo=categorias, tipos_contrato=tipos,
        propuestas=propuestas, cobertura_condiciones=coberturas,
        normas_citadas=normas, sistema=sistema,
    )