"""Evaluación del modelo (Avance 9.4): conjunto de prueba, ejecuciones y métricas."""

from collections.abc import Callable
from contextlib import AbstractContextManager, contextmanager
from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, aliased

from app.constantes import (
    ACC_EJECUCION_EVALUACION,
    ACC_GESTION_CASO_EVALUACION,
    CAT_CATEGORIA_RIESGO,
    CAT_ESTADO_EVALUACION,
    CAT_ROL_PARTE,
    CAT_TIPO_CONTRATO,
    EVA_EN_CURSO,
    EVA_ERROR,
    PAR_LLM_MODELO,
    PAR_SIMILITUD_MINIMA,
)
from app.db import SessionLocal
from app.deps import Administrador, DbSession, requiere_administrador
from app.models import (
    ESTADO_ACTIVO,
    ESTADO_INACTIVO,
    CasoEvaluacion,
    CatalogoDetalle,
    DocumentoRag,
    EjecucionEvaluacion,
    NivelRiesgo,
    ResultadoEvaluacion,
)
from app.schemas import (
    CasoEvaluacionEntrada,
    CasoEvaluacionSalida,
    EjecucionCrear,
    EjecucionDetalle,
    EjecucionSalida,
    ImportacionCasos,
    OpcionCatalogo,
    OpcionesEvaluacion,
    ResultadoCasoSalida,
)
from app.services.auditoria import registrar_evento
from app.services.catalogos import listar_detalles, obtener_id_detalle
from app.services.corpus import ErrorCorpus, leer_configuracion
from app.services.evaluacion import ErrorImportacion, ejecutar, leer_csv, plantilla_csv, resultados_csv
from app.services.parametros import obtener_decimal, obtener_parametro

router = APIRouter(
    prefix="/admin/evaluacion",
    tags=["Evaluación del modelo"],
    dependencies=[Depends(requiere_administrador)],
)

MAX_CASOS_POR_EJECUCION = 500
MAX_MB_CSV = 2
MINUTOS_MAXIMOS_EN_CURSO = 30  # una ejecución más vieja que esto se considera interrumpida


# ------------------------------------------------------------------ sesiones para segundo plano
@contextmanager
def _sesion_nueva():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def fabrica_sesiones() -> Callable[[], AbstractContextManager[Session]]:
    """La ejecución corre en segundo plano con su propia sesión (las pruebas la reemplazan)."""
    return _sesion_nueva


FabricaSesiones = Annotated[Callable[[], AbstractContextManager[Session]], Depends(fabrica_sesiones)]


def _correr_en_segundo_plano(id_ejecucion: int, fabrica: Callable[[], AbstractContextManager[Session]]) -> None:
    with fabrica() as db:
        ejecutar(db, id_ejecucion)


# ------------------------------------------------------------------ utilidades
def _opcion(detalle: CatalogoDetalle | NivelRiesgo | None) -> OpcionCatalogo | None:
    return OpcionCatalogo(codigo=detalle.codigo, nombre=detalle.nombre) if detalle else None


def _caso_salida(db, caso: CasoEvaluacion) -> CasoEvaluacionSalida:
    return CasoEvaluacionSalida(
        id_caso=caso.id_caso, codigo=caso.codigo, titulo=caso.titulo, texto=caso.texto,
        papel=_opcion(db.get(CatalogoDetalle, caso.id_rol_parte)),
        tipo_contrato=_opcion(db.get(CatalogoDetalle, caso.id_tipo_contrato)) if caso.id_tipo_contrato else None,
        nivel_esperado=_opcion(db.get(NivelRiesgo, caso.id_nivel_esperado)),
        categoria_esperada=_opcion(db.get(CatalogoDetalle, caso.id_categoria_esperada))
        if caso.id_categoria_esperada else None,
        documento_esperado=caso.documento_esperado, articulo_esperado=caso.articulo_esperado,
        fuente=caso.fuente, validado_por=caso.validado_por, observacion=caso.observacion,
        fecha_creacion=caso.fecha_creacion,
    )


def _ejecucion_salida(e: EjecucionEvaluacion) -> EjecucionSalida:
    return EjecucionSalida(
        id_ejecucion=e.id_ejecucion, estado=_opcion(e.estado_evaluacion), descripcion=e.descripcion,
        usa_rag=e.usa_rag, modelo_llm=e.modelo_llm, modelo_embedding=e.modelo_embedding, top_k=e.top_k,
        similitud_minima=float(e.similitud_minima), total_casos=e.total_casos,
        casos_procesados=e.casos_procesados, metricas=e.metricas, fecha_inicio=e.fecha_inicio,
        fecha_fin=e.fecha_fin, tiempo_total_ms=e.tiempo_total_ms, mensaje_error=e.mensaje_error,
    )


def _ids_catalogo(db, catalogo: str) -> dict[str, int]:
    return {d.codigo: d.id_catalogo_detalle for d in listar_detalles(db, catalogo)}


def _validar_entrada(db, datos: CasoEvaluacionEntrada) -> dict:
    """Convierte los códigos del formulario en ids de catálogo, con mensajes claros."""
    tipos = _ids_catalogo(db, CAT_TIPO_CONTRATO)
    categorias = _ids_catalogo(db, CAT_CATEGORIA_RIESGO)
    tipo = datos.tipo_contrato.upper() if datos.tipo_contrato else None
    categoria = datos.categoria_esperada.upper() if datos.categoria_esperada else None
    if categoria == "NINGUNA":
        categoria = None
    if tipo and tipo not in tipos:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El tipo de contrato no existe")
    if categoria and categoria not in categorias:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La categoría de riesgo no existe")
    nivel = db.scalar(select(NivelRiesgo.id_nivel_riesgo).where(NivelRiesgo.codigo == datos.nivel_esperado))
    return {
        "codigo": datos.codigo, "titulo": datos.titulo, "texto": datos.texto,
        "id_rol_parte": _ids_catalogo(db, CAT_ROL_PARTE)[datos.papel],
        "id_tipo_contrato": tipos.get(tipo) if tipo else None,
        "id_nivel_esperado": nivel,
        "id_categoria_esperada": categorias.get(categoria) if categoria else None,
        "documento_esperado": datos.documento_esperado, "articulo_esperado": datos.articulo_esperado,
        "fuente": datos.fuente, "validado_por": datos.validado_por, "observacion": datos.observacion,
    }


def _obtener_caso(db, id_caso: int) -> CasoEvaluacion:
    caso = db.get(CasoEvaluacion, id_caso)
    if caso is None or caso.estado != ESTADO_ACTIVO:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "El caso de prueba no existe")
    return caso


def _obtener_ejecucion(db, id_ejecucion: int) -> EjecucionEvaluacion:
    ejecucion = db.get(EjecucionEvaluacion, id_ejecucion)
    if ejecucion is None or ejecucion.estado != ESTADO_ACTIVO:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "La evaluación no existe")
    return ejecucion


def _cerrar_interrumpidas(db) -> None:
    """Si el servidor se reinició a mitad de una evaluación, esta quedaría EN_CURSO para siempre."""
    limite = datetime.now(timezone.utc) - timedelta(minutes=MINUTOS_MAXIMOS_EN_CURSO)
    id_en_curso = obtener_id_detalle(db, CAT_ESTADO_EVALUACION, EVA_EN_CURSO)
    viejas = db.scalars(select(EjecucionEvaluacion).where(
        EjecucionEvaluacion.id_estado == id_en_curso, EjecucionEvaluacion.fecha_inicio < limite
    )).all()
    for e in viejas:
        e.id_estado = obtener_id_detalle(db, CAT_ESTADO_EVALUACION, EVA_ERROR)
        e.mensaje_error = "La evaluación se interrumpió (el servidor se detuvo antes de terminar)"
        e.fecha_fin = datetime.now(timezone.utc)
    if viejas:
        db.commit()


# ================================================================== opciones
@router.get("/opciones", response_model=OpcionesEvaluacion)
def opciones(db: DbSession):
    try:
        configuracion = leer_configuracion(db)
    except ErrorCorpus as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error))
    return OpcionesEvaluacion(
        papeles=[_opcion(d) for d in listar_detalles(db, CAT_ROL_PARTE)],
        tipos_contrato=[_opcion(d) for d in listar_detalles(db, CAT_TIPO_CONTRATO)],
        niveles=[_opcion(n) for n in db.scalars(select(NivelRiesgo).order_by(NivelRiesgo.orden))],
        categorias=[_opcion(d) for d in listar_detalles(db, CAT_CATEGORIA_RIESGO)],
        modelo_llm=obtener_parametro(db, PAR_LLM_MODELO, "gpt-5.4-mini"),
        modelo_embedding=configuracion.modelo,
        top_k=configuracion.top_k,
        similitud_minima=obtener_decimal(db, PAR_SIMILITUD_MINIMA, 0.30),
        casos_activos=db.scalar(select(func.count()).select_from(CasoEvaluacion)
                                .where(CasoEvaluacion.estado == ESTADO_ACTIVO)),
        documentos_corpus=db.scalar(select(func.count()).select_from(DocumentoRag)
                                    .where(DocumentoRag.estado == ESTADO_ACTIVO)),
    )


# ================================================================== casos de prueba
@router.get("/casos", response_model=list[CasoEvaluacionSalida])
def listar_casos(db: DbSession, buscar: str | None = Query(None, max_length=100)):
    consulta = select(CasoEvaluacion).where(CasoEvaluacion.estado == ESTADO_ACTIVO)
    if buscar and buscar.strip():
        patron = f"%{buscar.strip()}%"
        consulta = consulta.where(or_(CasoEvaluacion.codigo.ilike(patron), CasoEvaluacion.titulo.ilike(patron),
                                      CasoEvaluacion.texto.ilike(patron)))
    return [_caso_salida(db, c) for c in db.scalars(consulta.order_by(CasoEvaluacion.codigo))]


@router.get("/casos/plantilla")
def descargar_plantilla():
    return Response(content=plantilla_csv(), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="plantilla_casos_evaluacion.csv"'})


@router.post("/casos", response_model=CasoEvaluacionSalida, status_code=status.HTTP_201_CREATED)
def crear_caso(datos: CasoEvaluacionEntrada, request: Request, db: DbSession, admin: Administrador):
    existente = db.scalar(select(CasoEvaluacion).where(CasoEvaluacion.codigo == datos.codigo))
    if existente and existente.estado == ESTADO_ACTIVO:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Ya existe un caso con el código {datos.codigo}")
    valores = _validar_entrada(db, datos)
    if existente:  # el código pertenecía a un caso eliminado: se reutiliza
        for clave, valor in valores.items():
            setattr(existente, clave, valor)
        existente.estado = ESTADO_ACTIVO
        existente.usuario_modificacion = admin.id_usuario
        existente.fecha_modificacion = datetime.now(timezone.utc)
        caso = existente
    else:
        caso = CasoEvaluacion(**valores, usuario_creacion=admin.id_usuario)
        db.add(caso)
    db.flush()
    registrar_evento(db, request, ACC_GESTION_CASO_EVALUACION, usuario=admin, tabla_afectada="eva_caso",
                     id_registro=caso.id_caso, datos_nuevos={"codigo": caso.codigo, "operacion": "creacion",
                                                             "nivel_esperado": datos.nivel_esperado})
    db.commit()
    return _caso_salida(db, caso)


@router.put("/casos/{id_caso}", response_model=CasoEvaluacionSalida)
def actualizar_caso(id_caso: int, datos: CasoEvaluacionEntrada, request: Request, db: DbSession,
                    admin: Administrador):
    caso = _obtener_caso(db, id_caso)
    if datos.codigo != caso.codigo and db.scalar(select(CasoEvaluacion.id_caso).where(
            CasoEvaluacion.codigo == datos.codigo)):
        raise HTTPException(status.HTTP_409_CONFLICT, f"Ya existe un caso con el código {datos.codigo}")
    anterior = {"codigo": caso.codigo, "id_nivel_esperado": caso.id_nivel_esperado}
    for clave, valor in _validar_entrada(db, datos).items():
        setattr(caso, clave, valor)
    caso.usuario_modificacion = admin.id_usuario
    caso.fecha_modificacion = datetime.now(timezone.utc)
    registrar_evento(db, request, ACC_GESTION_CASO_EVALUACION, usuario=admin, tabla_afectada="eva_caso",
                     id_registro=caso.id_caso, datos_anteriores=anterior,
                     datos_nuevos={"codigo": caso.codigo, "operacion": "edicion",
                                   "id_nivel_esperado": caso.id_nivel_esperado})
    db.commit()
    return _caso_salida(db, caso)


@router.delete("/casos/{id_caso}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_caso(id_caso: int, request: Request, db: DbSession, admin: Administrador):
    """Borrado lógico: los resultados de ejecuciones anteriores se conservan."""
    caso = _obtener_caso(db, id_caso)
    caso.estado = ESTADO_INACTIVO
    caso.usuario_modificacion = admin.id_usuario
    caso.fecha_modificacion = datetime.now(timezone.utc)
    registrar_evento(db, request, ACC_GESTION_CASO_EVALUACION, usuario=admin, tabla_afectada="eva_caso",
                     id_registro=caso.id_caso, datos_nuevos={"codigo": caso.codigo, "operacion": "eliminacion"})
    db.commit()


@router.post("/casos/importar", response_model=ImportacionCasos)
def importar_casos(archivo: Annotated[UploadFile, File(description="CSV separado por ; o ,")],
                   request: Request, db: DbSession, admin: Administrador):
    """Crea los casos nuevos y actualiza los que ya existen (por código). Si hay un error, no importa nada."""
    contenido = archivo.file.read(MAX_MB_CSV * 1024 * 1024 + 1)
    if len(contenido) > MAX_MB_CSV * 1024 * 1024:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, f"El archivo supera los {MAX_MB_CSV} MB")
    try:
        leidos = leer_csv(db, contenido)
    except ErrorImportacion as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, " | ".join(error.errores[:10]) +
                            (f" | y {len(error.errores) - 10} errores más" if len(error.errores) > 10 else ""))

    existentes = {c.codigo: c for c in db.scalars(select(CasoEvaluacion).where(
        CasoEvaluacion.codigo.in_([c.codigo for c in leidos])))}
    creados = actualizados = 0
    ahora = datetime.now(timezone.utc)
    for leido in leidos:
        valores = vars(leido)
        caso = existentes.get(leido.codigo)
        if caso:
            for clave, valor in valores.items():
                setattr(caso, clave, valor)
            caso.estado = ESTADO_ACTIVO
            caso.usuario_modificacion = admin.id_usuario
            caso.fecha_modificacion = ahora
            actualizados += 1
        else:
            db.add(CasoEvaluacion(**valores, usuario_creacion=admin.id_usuario))
            creados += 1
    registrar_evento(db, request, ACC_GESTION_CASO_EVALUACION, usuario=admin, tabla_afectada="eva_caso",
                     datos_nuevos={"operacion": "importacion", "archivo": archivo.filename,
                                   "creados": creados, "actualizados": actualizados})
    db.commit()
    return ImportacionCasos(creados=creados, actualizados=actualizados)


# ================================================================== ejecuciones
@router.get("/ejecuciones", response_model=list[EjecucionSalida])
def listar_ejecuciones(db: DbSession):
    _cerrar_interrumpidas(db)
    return [_ejecucion_salida(e) for e in db.scalars(
        select(EjecucionEvaluacion).where(EjecucionEvaluacion.estado == ESTADO_ACTIVO)
        .order_by(EjecucionEvaluacion.fecha_inicio.desc(), EjecucionEvaluacion.id_ejecucion.desc())
    )]


@router.post("/ejecuciones", response_model=EjecucionSalida, status_code=status.HTTP_202_ACCEPTED)
def crear_ejecucion(datos: EjecucionCrear, request: Request, db: DbSession, admin: Administrador,
                    tareas: BackgroundTasks, fabrica: FabricaSesiones):
    """Lanza la evaluación en segundo plano. La pantalla consulta el avance hasta que termina."""
    _cerrar_interrumpidas(db)
    id_en_curso = obtener_id_detalle(db, CAT_ESTADO_EVALUACION, EVA_EN_CURSO)
    if db.scalar(select(EjecucionEvaluacion.id_ejecucion).where(
            EjecucionEvaluacion.id_estado == id_en_curso, EjecucionEvaluacion.estado == ESTADO_ACTIVO)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ya hay una evaluación en curso. Espera a que termine")

    casos = db.scalar(select(func.count()).select_from(CasoEvaluacion).where(CasoEvaluacion.estado == ESTADO_ACTIVO))
    if casos == 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Primero agrega casos de prueba")
    if casos > MAX_CASOS_POR_EJECUCION:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            f"El conjunto de prueba supera los {MAX_CASOS_POR_EJECUCION} casos")
    try:
        configuracion = leer_configuracion(db)
    except ErrorCorpus as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error))
    if datos.usa_rag and not db.scalar(select(func.count()).select_from(DocumentoRag)
                                       .where(DocumentoRag.estado == ESTADO_ACTIVO)):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT,
                            "El corpus legal está vacío: carga normas o evalúa sin RAG")

    ejecucion = EjecucionEvaluacion(
        id_estado=id_en_curso, descripcion=datos.descripcion, usa_rag=datos.usa_rag,
        modelo_llm=obtener_parametro(db, PAR_LLM_MODELO, "gpt-5.4-mini"),
        modelo_embedding=configuracion.modelo, top_k=configuracion.top_k,
        similitud_minima=obtener_decimal(db, PAR_SIMILITUD_MINIMA, 0.30),
        total_casos=casos, casos_procesados=0, fecha_inicio=datetime.now(timezone.utc),
        usuario_creacion=admin.id_usuario,
    )
    db.add(ejecucion)
    db.flush()
    registrar_evento(db, request, ACC_EJECUCION_EVALUACION, usuario=admin, tabla_afectada="eva_ejecucion",
                     id_registro=ejecucion.id_ejecucion,
                     datos_nuevos={"descripcion": datos.descripcion, "usa_rag": datos.usa_rag, "casos": casos,
                                   "modelo": ejecucion.modelo_llm})
    db.commit()
    salida = _ejecucion_salida(ejecucion)
    tareas.add_task(_correr_en_segundo_plano, ejecucion.id_ejecucion, fabrica)
    return salida


@router.get("/ejecuciones/{id_ejecucion}", response_model=EjecucionDetalle)
def detalle_ejecucion(id_ejecucion: int, db: DbSession):
    ejecucion = _obtener_ejecucion(db, id_ejecucion)
    db.refresh(ejecucion)  # el avance lo escribe otra sesión
    nivel_esperado, nivel_obtenido = aliased(NivelRiesgo), aliased(NivelRiesgo)
    cat_esperada, cat_obtenida = aliased(CatalogoDetalle), aliased(CatalogoDetalle)
    filas = db.execute(
        select(ResultadoEvaluacion, CasoEvaluacion, nivel_esperado.codigo, nivel_obtenido.codigo,
               cat_esperada.nombre, cat_obtenida.nombre)
        .join(CasoEvaluacion, CasoEvaluacion.id_caso == ResultadoEvaluacion.id_caso)
        .join(nivel_esperado, nivel_esperado.id_nivel_riesgo == ResultadoEvaluacion.id_nivel_esperado)
        .outerjoin(nivel_obtenido, nivel_obtenido.id_nivel_riesgo == ResultadoEvaluacion.id_nivel_obtenido)
        .outerjoin(cat_esperada, cat_esperada.id_catalogo_detalle == ResultadoEvaluacion.id_categoria_esperada)
        .outerjoin(cat_obtenida, cat_obtenida.id_catalogo_detalle == ResultadoEvaluacion.id_categoria_obtenida)
        .where(ResultadoEvaluacion.id_ejecucion == id_ejecucion)
        .order_by(CasoEvaluacion.codigo)
    ).all()
    resultados = [
        ResultadoCasoSalida(
            id_caso=caso.id_caso, codigo=caso.codigo, titulo=caso.titulo, texto=caso.texto,
            esperado=esperado, obtenido=obtenido, acierto=None if obtenido is None else esperado == obtenido,
            categoria_esperada=c_esp, categoria_obtenida=c_obt, explicacion=r.explicacion,
            fragmentos=r.fragmentos, citas_invalidas=r.citas_invalidas,
            documento_esperado=caso.documento_esperado, articulo_esperado=caso.articulo_esperado,
            recuperacion_correcta=r.recuperacion_correcta, tiempo_ms=r.tiempo_ms, error=r.error,
        )
        for r, caso, esperado, obtenido, c_esp, c_obt in filas
    ]
    return EjecucionDetalle(**_ejecucion_salida(ejecucion).model_dump(), resultados=resultados)


@router.get("/ejecuciones/{id_ejecucion}/csv")
def exportar_ejecucion(id_ejecucion: int, db: DbSession):
    ejecucion = _obtener_ejecucion(db, id_ejecucion)
    nombre = f"evaluacion_{ejecucion.id_ejecucion}_{'con' if ejecucion.usa_rag else 'sin'}_rag.csv"
    return Response(content=resultados_csv(db, ejecucion), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


@router.delete("/ejecuciones/{id_ejecucion}", status_code=status.HTTP_204_NO_CONTENT)
def eliminar_ejecucion(id_ejecucion: int, request: Request, db: DbSession, admin: Administrador):
    """Oculta una evaluación de pruebas (borrado lógico). No se puede mientras está en curso."""
    ejecucion = _obtener_ejecucion(db, id_ejecucion)
    if ejecucion.estado_evaluacion.codigo == EVA_EN_CURSO:
        raise HTTPException(status.HTTP_409_CONFLICT, "No se puede eliminar una evaluación en curso")
    ejecucion.estado = ESTADO_INACTIVO
    ejecucion.usuario_modificacion = admin.id_usuario
    ejecucion.fecha_modificacion = datetime.now(timezone.utc)
    registrar_evento(db, request, ACC_EJECUCION_EVALUACION, usuario=admin, tabla_afectada="eva_ejecucion",
                     id_registro=ejecucion.id_ejecucion, datos_nuevos={"operacion": "eliminacion"})
    db.commit()