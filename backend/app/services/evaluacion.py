"""Evaluación del modelo (Avance 9.4).

Se compara lo que responde el motor de análisis con las etiquetas puestas a mano en el conjunto de
prueba (eva_caso). Cada caso se evalúa con EXACTAMENTE el mismo prompt, la misma recuperación de
normas y el mismo modelo que usa el análisis real (services/analisis.py); la única diferencia es
que, en una ejecución "sin RAG", el modelo no recibe normas del corpus. Así la comparación con RAG
y sin RAG mide solo el aporte del corpus.

Métricas (ver calcular_metricas):
- Clasificación en tres niveles: exactitud, precisión, exhaustividad (recall) y F1 por nivel,
  F1 macro, kappa de Cohen y matriz de confusión.
- Detección de cláusulas riesgosas (ALTO o MEDIO frente a BAJO): precisión, exhaustividad y F1.
- Categoría del riesgo: exactitud en los casos que tienen categoría esperada.
- RAG: casos con contexto recuperado, casos con al menos una cita, citas inválidas (números de
  fragmento que no existían, es decir, citas inventadas) y acierto de recuperación (si entre los
  fragmentos recuperados está la norma que el caso dice que debería aparecer).
- Rendimiento: tiempo promedio y percentil 95 por cláusula.
"""

import csv
import io
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from datetime import datetime, timezone
from types import SimpleNamespace

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.constantes import (
    CAT_CATEGORIA_RIESGO,
    CAT_ESTADO_EVALUACION,
    CAT_ROL_PARTE,
    CAT_TIPO_CONTRATO,
    EVA_COMPLETADA,
    EVA_ERROR,
    PAR_PLAZO_PAGO,
    ROL_FREELANCER,
)
from app.models import (
    ESTADO_ACTIVO,
    CasoEvaluacion,
    CatalogoDetalle,
    Clausula,
    EjecucionEvaluacion,
    NivelRiesgo,
    ResultadoEvaluacion,
)
from app.services.analisis import INSTRUCCIONES, MAX_HILOS, _mensaje, _perfil, _recuperar, _texto_clausula
from app.services.catalogos import listar_detalles, obtener_id_detalle
from app.services.corpus import leer_configuracion
from app.services.embeddings import generar_embeddings
from app.services.llm import DiagnosticoClausula, clasificar_clausula
from app.services.parametros import obtener_entero

NIVELES = ("ALTO", "MEDIO", "BAJO")
RIESGOSOS = {"ALTO", "MEDIO"}
LOTE_PROGRESO = 8  # cada cuántos casos se guarda el avance


# ===================================================================== métricas
@dataclass
class Fila:
    """Lo mínimo de un resultado para calcular las métricas."""

    esperado: str
    obtenido: str | None  # None = el modelo falló en ese caso
    categoria_esperada: str | None = None
    categoria_obtenida: str | None = None
    recuperados: int = 0
    citados: int = 0
    citas_invalidas: int = 0
    recuperacion_correcta: bool | None = None
    tiempo_ms: int | None = None


def _dividir(a: float, b: float) -> float | None:
    return round(a / b, 4) if b else None


def _f1(precision: float | None, recall: float | None) -> float | None:
    if precision is None or recall is None:
        return None
    return round(2 * precision * recall / (precision + recall), 4) if precision + recall else 0.0


def _percentil(valores: list[int], p: float) -> float | None:
    if not valores:
        return None
    ordenados = sorted(valores)
    posicion = (len(ordenados) - 1) * p
    abajo, arriba = int(posicion), min(int(posicion) + 1, len(ordenados) - 1)
    return round(ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (posicion - abajo), 1)


def calcular_metricas(filas: list[Fila]) -> dict:
    """Métricas de una ejecución. Los casos en que el modelo falló no entran en la clasificación."""
    validas = [f for f in filas if f.obtenido is not None]
    n = len(validas)

    matriz = {e: {o: 0 for o in NIVELES} for e in NIVELES}
    for f in validas:
        matriz[f.esperado][f.obtenido] += 1

    por_nivel = {}
    for nivel in NIVELES:
        vp = matriz[nivel][nivel]
        predichos = sum(matriz[e][nivel] for e in NIVELES)
        reales = sum(matriz[nivel].values())
        precision, recall = _dividir(vp, predichos), _dividir(vp, reales)
        por_nivel[nivel] = {"precision": precision, "recall": recall, "f1": _f1(precision, recall), "soporte": reales}

    aciertos = sum(matriz[nivel][nivel] for nivel in NIVELES)
    exactitud = _dividir(aciertos, n)
    f1_presentes = [m["f1"] for m in por_nivel.values() if m["soporte"] and m["f1"] is not None]
    f1_macro = round(sum(f1_presentes) / len(f1_presentes), 4) if f1_presentes else None

    # Kappa de Cohen: acuerdo entre el modelo y las etiquetas descontando el acuerdo por azar
    kappa = None
    if n:
        azar = sum(
            (sum(matriz[nivel].values()) / n) * (sum(matriz[e][nivel] for e in NIVELES) / n) for nivel in NIVELES
        )
        kappa = round((aciertos / n - azar) / (1 - azar), 4) if azar < 1 else None

    # Detección binaria: ¿la cláusula tiene algún riesgo (ALTO o MEDIO)?
    vp = sum(1 for f in validas if f.esperado in RIESGOSOS and f.obtenido in RIESGOSOS)
    fp = sum(1 for f in validas if f.esperado not in RIESGOSOS and f.obtenido in RIESGOSOS)
    fn = sum(1 for f in validas if f.esperado in RIESGOSOS and f.obtenido not in RIESGOSOS)
    precision_det, recall_det = _dividir(vp, vp + fp), _dividir(vp, vp + fn)

    con_categoria = [f for f in validas if f.categoria_esperada]
    categoria_ok = sum(1 for f in con_categoria if f.categoria_esperada == f.categoria_obtenida)

    con_norma = [f for f in validas if f.recuperacion_correcta is not None]
    tiempos = [f.tiempo_ms for f in filas if f.tiempo_ms is not None]

    return {
        "casos": len(filas),
        "evaluados": n,
        "con_error": len(filas) - n,
        "exactitud": exactitud,
        "f1_macro": f1_macro,
        "kappa": kappa,
        "por_nivel": por_nivel,
        "matriz": matriz,
        "deteccion": {"precision": precision_det, "recall": recall_det, "f1": _f1(precision_det, recall_det),
                      "falsos_negativos": fn, "falsos_positivos": fp},
        "categoria": {"evaluados": len(con_categoria), "aciertos": categoria_ok,
                      "exactitud": _dividir(categoria_ok, len(con_categoria))},
        "rag": {
            "con_contexto": _dividir(sum(1 for f in validas if f.recuperados), n),
            "con_citas": _dividir(sum(1 for f in validas if f.citados), n),
            "citas_invalidas": sum(f.citas_invalidas for f in validas),
            "recuperacion": {"evaluados": len(con_norma),
                             "aciertos": sum(1 for f in con_norma if f.recuperacion_correcta),
                             "tasa": _dividir(sum(1 for f in con_norma if f.recuperacion_correcta), len(con_norma))},
        },
        "tiempo": {"promedio_ms": round(sum(tiempos) / len(tiempos), 1) if tiempos else None,
                   "p95_ms": _percentil(tiempos, 0.95)},
    }


# ===================================================================== recuperación esperada
def _normalizar(texto: str) -> str:
    sin_tildes = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", sin_tildes.lower()).strip()


def _numeros(texto: str | None) -> set[str]:
    return set(re.findall(r"\d+", texto or ""))


def coincide_norma(fragmentos: list[dict], documento: str | None, articulo: str | None) -> bool | None:
    """¿Entre los fragmentos recuperados está la norma esperada? None si el caso no indica norma.

    El documento coincide si su nombre (sin tildes ni mayúsculas) contiene el texto esperado; el
    artículo, si comparte el número ("Art. 8" = "Artículo 8.-").
    """
    if not documento and not articulo:
        return None
    buscado_doc = _normalizar(documento) if documento else None
    buscado_art = _numeros(articulo)
    for f in fragmentos:
        if buscado_doc and buscado_doc not in _normalizar(f.get("documento") or ""):
            continue
        if buscado_art and not (buscado_art & _numeros(f.get("articulo"))):
            continue
        return True
    return False


# ===================================================================== ejecución
@dataclass
class _Respuesta:
    diagnostico: DiagnosticoClausula | None
    tiempo_ms: int
    error: str | None = None


def _clasificar(modelo: str, instrucciones: str, mensaje: str) -> _Respuesta:
    inicio = time.perf_counter()
    try:
        diagnostico = clasificar_clausula(modelo, instrucciones, mensaje)
        return _Respuesta(diagnostico, round((time.perf_counter() - inicio) * 1000))
    except Exception as error:  # se registra en el resultado del caso y se sigue con los demás
        return _Respuesta(None, round((time.perf_counter() - inicio) * 1000), str(error)[:500] or type(error).__name__)


@dataclass
class _Preparado:
    caso: CasoEvaluacion
    mensaje: str
    fragmentos: list[dict] = field(default_factory=list)
    recuperados: list = field(default_factory=list)


def ejecutar(db: Session, id_ejecucion: int) -> EjecucionEvaluacion:
    """Evalúa todos los casos activos y guarda resultados y métricas. Nunca deja la ejecución EN_CURSO."""
    ejecucion = db.get(EjecucionEvaluacion, id_ejecucion)
    inicio = time.perf_counter()
    try:
        casos = list(db.scalars(
            select(CasoEvaluacion).where(CasoEvaluacion.estado == ESTADO_ACTIVO).order_by(CasoEvaluacion.codigo)
        ))
        if not casos:
            raise ValueError("No hay casos de prueba activos")
        ejecucion.total_casos = len(casos)

        configuracion = leer_configuracion(db)
        niveles = {n.codigo: n for n in db.scalars(select(NivelRiesgo))}
        categorias = {d.codigo: d for d in listar_detalles(db, CAT_CATEGORIA_RIESGO)}
        roles_parte = {d.id_catalogo_detalle: d.codigo for d in listar_detalles(db, CAT_ROL_PARTE)}
        tipos = {d.id_catalogo_detalle: d.nombre for d in listar_detalles(db, CAT_TIPO_CONTRATO)}
        codigos_categoria = {d.id_catalogo_detalle: d.codigo for d in categorias.values()}
        niveles_por_id = {n.id_nivel_riesgo: n.codigo for n in niveles.values()}

        # Mismo prompt que el análisis real (services/analisis.py)
        lista_categorias = "\n".join(f"- {d.codigo}: {d.nombre}. {d.descripcion or ''}".strip()
                                     for d in categorias.values())
        instrucciones = INSTRUCCIONES.format(categorias=lista_categorias,
                                             plazo_pago=obtener_entero(db, PAR_PLAZO_PAGO, 90))
        # El conjunto de prueba se evalúa como lo vería un freelancer en el papel indicado por el caso
        usuario_tipo = SimpleNamespace(codigo_rol=ROL_FREELANCER, nombre_empresa=None)

        # 1. Recuperación de normas (solo con RAG) en el hilo principal
        preparados: list[_Preparado] = []
        clausulas = [Clausula(titulo=c.titulo, contenido=c.texto) for c in casos]  # transitorias: no se guardan
        vectores = generar_embeddings([_texto_clausula(c) for c in clausulas],
                                      configuracion.modelo, configuracion.dimension) if ejecucion.usa_rag else []
        for i, (caso, clausula) in enumerate(zip(casos, clausulas, strict=True)):
            recuperados = _recuperar(db, vectores[i], ejecucion.top_k, float(ejecucion.similitud_minima)) \
                if ejecucion.usa_rag else []
            mensaje = _mensaje(_perfil(usuario_tipo, roles_parte.get(caso.id_rol_parte)),
                               tipos.get(caso.id_tipo_contrato, "no indicado"), "", clausula, recuperados)
            fragmentos = [{"documento": r.titulo_documento, "articulo": r.fragmento.articulo_referencia,
                           "similitud": r.similitud, "citado": False} for r in recuperados]
            preparados.append(_Preparado(caso, mensaje, fragmentos, recuperados))

        # 2. LLM en paralelo; el avance se guarda por lotes para que la pantalla lo muestre
        filas: list[Fila] = []
        errores: list[str] = []
        with ThreadPoolExecutor(max_workers=MAX_HILOS) as ejecutor:
            futuros = [ejecutor.submit(_clasificar, ejecucion.modelo_llm, instrucciones, p.mensaje) for p in preparados]
            for numero, (p, futuro) in enumerate(zip(preparados, futuros, strict=True), start=1):
                respuesta = futuro.result()
                if respuesta.error:
                    errores.append(respuesta.error)
                caso, d = p.caso, respuesta.diagnostico
                esperado = niveles_por_id[caso.id_nivel_esperado]
                categoria_esperada = codigos_categoria.get(caso.id_categoria_esperada)

                obtenido = categoria_obtenida = None
                citados: list[int] = []
                invalidas = 0
                if d is not None:
                    obtenido = d.nivel
                    codigo_categoria = d.categoria.strip().upper()
                    categoria_obtenida = codigo_categoria if codigo_categoria in categorias else None
                    citados = sorted({i for i in d.fundamentos if 1 <= i <= len(p.fragmentos)})
                    invalidas = len({i for i in d.fundamentos if not 1 <= i <= len(p.fragmentos)})
                    for i in citados:
                        p.fragmentos[i - 1]["citado"] = True

                recuperacion = coincide_norma(p.fragmentos, caso.documento_esperado, caso.articulo_esperado) \
                    if ejecucion.usa_rag else None
                db.add(ResultadoEvaluacion(
                    id_ejecucion=ejecucion.id_ejecucion,
                    id_caso=caso.id_caso,
                    id_nivel_esperado=caso.id_nivel_esperado,
                    id_nivel_obtenido=niveles[obtenido].id_nivel_riesgo if obtenido else None,
                    id_categoria_esperada=caso.id_categoria_esperada,
                    id_categoria_obtenida=categorias[categoria_obtenida].id_catalogo_detalle if categoria_obtenida else None,
                    explicacion=d.explicacion.strip() if d else None,
                    fragmentos=p.fragmentos,
                    citas_invalidas=invalidas,
                    recuperacion_correcta=recuperacion,
                    tiempo_ms=respuesta.tiempo_ms,
                    error=respuesta.error,
                    usuario_creacion=ejecucion.usuario_creacion,
                ))
                filas.append(Fila(esperado=esperado, obtenido=obtenido, categoria_esperada=categoria_esperada,
                                  categoria_obtenida=categoria_obtenida, recuperados=len(p.fragmentos),
                                  citados=len(citados), citas_invalidas=invalidas,
                                  recuperacion_correcta=recuperacion, tiempo_ms=respuesta.tiempo_ms))

                ejecucion.casos_procesados = numero
                if numero % LOTE_PROGRESO == 0:
                    db.commit()

        if all(f.obtenido is None for f in filas):
            raise RuntimeError(errores[0] if errores else "El modelo no respondió en ningún caso")

        ejecucion.metricas = calcular_metricas(filas)
        ejecucion.id_estado = obtener_id_detalle(db, CAT_ESTADO_EVALUACION, EVA_COMPLETADA)
    except Exception as error:
        db.rollback()
        ejecucion = db.get(EjecucionEvaluacion, id_ejecucion)
        ejecucion.id_estado = obtener_id_detalle(db, CAT_ESTADO_EVALUACION, EVA_ERROR)
        ejecucion.mensaje_error = (str(error) or type(error).__name__)[:500]

    ejecucion.fecha_fin = datetime.now(timezone.utc)
    ejecucion.tiempo_total_ms = round((time.perf_counter() - inicio) * 1000)
    db.commit()
    return ejecucion


# ===================================================================== importación CSV
COLUMNAS_CSV = ["codigo", "titulo", "texto", "papel", "tipo_contrato", "nivel_esperado", "categoria_esperada",
                "documento_esperado", "articulo_esperado", "fuente", "validado_por", "observacion"]
OBLIGATORIAS = {"codigo", "texto", "papel", "nivel_esperado"}
SINONIMOS_PAPEL = {"PRESTA": "PRESTADOR", "PRESTADOR": "PRESTADOR", "CONTRATA": "CONTRATANTE",
                   "CONTRATANTE": "CONTRATANTE"}


class _PuntoYComa(csv.excel):
    delimiter = ";"


class ErrorImportacion(ValueError):
    def __init__(self, errores: list[str]):
        super().__init__("; ".join(errores[:3]))
        self.errores = errores


@dataclass
class CasoLeido:
    codigo: str
    titulo: str | None
    texto: str
    id_rol_parte: int
    id_tipo_contrato: int | None
    id_nivel_esperado: int
    id_categoria_esperada: int | None
    documento_esperado: str | None
    articulo_esperado: str | None
    fuente: str | None
    validado_por: str | None
    observacion: str | None


def leer_csv(db: Session, contenido: bytes) -> list[CasoLeido]:
    """Lee y valida un CSV de casos. Si hay un solo error, no se importa nada (todo o nada)."""
    try:
        texto = contenido.decode("utf-8-sig")
    except UnicodeDecodeError:
        texto = contenido.decode("latin-1")  # Excel en Windows guarda a veces en ANSI
    if not texto.strip():
        raise ErrorImportacion(["El archivo está vacío"])
    try:
        dialecto = csv.Sniffer().sniff(texto.splitlines()[0], delimiters=";,\t")
    except csv.Error:
        dialecto = _PuntoYComa
    lector = csv.DictReader(io.StringIO(texto), dialect=dialecto)
    encabezados = {(h or "").strip().lower() for h in lector.fieldnames or []}
    faltan = OBLIGATORIAS - encabezados
    if faltan:
        raise ErrorImportacion([f"Faltan las columnas: {', '.join(sorted(faltan))}. "
                                "Descarga la plantilla para ver el formato"])

    roles = {d.codigo: d.id_catalogo_detalle for d in listar_detalles(db, CAT_ROL_PARTE)}
    tipos = {d.codigo: d.id_catalogo_detalle for d in listar_detalles(db, CAT_TIPO_CONTRATO)}
    categorias = {d.codigo: d.id_catalogo_detalle for d in listar_detalles(db, CAT_CATEGORIA_RIESGO)}
    niveles = {n.codigo: n.id_nivel_riesgo for n in db.scalars(select(NivelRiesgo))}

    casos, errores, vistos = [], [], set()
    for numero, fila in enumerate(lector, start=2):  # la fila 1 son los encabezados
        valor = {(k or "").strip().lower(): (v or "").strip() for k, v in fila.items() if k}
        if not any(valor.values()):
            continue
        problemas = []
        codigo = valor.get("codigo", "").upper()
        if not codigo or len(codigo) > 20:
            problemas.append("el código es obligatorio (máximo 20 caracteres)")
        elif codigo in vistos:
            problemas.append(f"el código {codigo} está repetido en el archivo")
        vistos.add(codigo)
        if len(valor.get("texto", "")) < 10:
            problemas.append("el texto de la cláusula es obligatorio")
        papel = SINONIMOS_PAPEL.get(valor.get("papel", "").upper())
        if not papel:
            problemas.append("papel debe ser PRESTADOR o CONTRATANTE")
        nivel = valor.get("nivel_esperado", "").upper()
        if nivel not in niveles:
            problemas.append("nivel_esperado debe ser ALTO, MEDIO o BAJO")
        tipo = valor.get("tipo_contrato", "").upper()
        if tipo and tipo not in tipos:
            problemas.append(f"tipo_contrato «{tipo}» no existe (usa: {', '.join(tipos)})")
        categoria = valor.get("categoria_esperada", "").upper()
        if categoria == "NINGUNA":
            categoria = ""
        if categoria and categoria not in categorias:
            problemas.append(f"categoria_esperada «{categoria}» no existe")
        if problemas:
            errores.append(f"Fila {numero}: {'; '.join(problemas)}")
            continue
        casos.append(CasoLeido(
            codigo=codigo, titulo=valor.get("titulo") or None, texto=valor["texto"],
            id_rol_parte=roles[papel], id_tipo_contrato=tipos.get(tipo) if tipo else None,
            id_nivel_esperado=niveles[nivel], id_categoria_esperada=categorias.get(categoria) if categoria else None,
            documento_esperado=(valor.get("documento_esperado") or None),
            articulo_esperado=(valor.get("articulo_esperado") or None),
            fuente=(valor.get("fuente") or None), validado_por=(valor.get("validado_por") or None),
            observacion=(valor.get("observacion") or None),
        ))
    if errores:
        raise ErrorImportacion(errores)
    if not casos:
        raise ErrorImportacion(["El archivo no tiene casos"])
    return casos


def plantilla_csv() -> str:
    filas = [
        COLUMNAS_CSV,
        ["CL-001", "TERCERA.- PENALIDAD", "Por cada día de retraso EL PRESTADOR pagará una multa del 5 % del valor "
         "total del contrato, sin límite máximo.", "PRESTADOR", "SERVICIOS", "ALTO", "PENALIDAD",
         "Código Civil", "", "Ejemplo (reemplazar por casos reales)", "", ""],
        ["CL-002", "DÉCIMA.- JURISDICCIÓN", "Las partes se someten a los jueces competentes de la ciudad de Milagro.",
         "PRESTADOR", "SERVICIOS", "BAJO", "", "", "", "Ejemplo (reemplazar por casos reales)", "", ""],
    ]
    salida = io.StringIO()
    csv.writer(salida, delimiter=";", lineterminator="\r\n").writerows(filas)
    return "\ufeff" + salida.getvalue()


def resultados_csv(db: Session, ejecucion: EjecucionEvaluacion) -> str:
    nivel = {n.id_nivel_riesgo: n.codigo for n in db.scalars(select(NivelRiesgo))}
    categoria = {d.id_catalogo_detalle: d.codigo for d in db.scalars(select(CatalogoDetalle))}
    filas = [["codigo", "esperado", "obtenido", "acierto", "categoria_esperada", "categoria_obtenida",
              "normas_recuperadas", "normas_citadas", "citas_invalidas", "recuperacion_correcta", "tiempo_ms",
              "explicacion", "error"]]
    for r, caso in db.execute(
        select(ResultadoEvaluacion, CasoEvaluacion)
        .join(CasoEvaluacion, CasoEvaluacion.id_caso == ResultadoEvaluacion.id_caso)
        .where(ResultadoEvaluacion.id_ejecucion == ejecucion.id_ejecucion)
        .order_by(CasoEvaluacion.codigo)
    ).all():
        filas.append([
            caso.codigo, nivel[r.id_nivel_esperado], nivel.get(r.id_nivel_obtenido, ""),
            "" if r.id_nivel_obtenido is None else ("SI" if r.id_nivel_obtenido == r.id_nivel_esperado else "NO"),
            categoria.get(r.id_categoria_esperada, ""), categoria.get(r.id_categoria_obtenida, ""),
            len(r.fragmentos), sum(1 for f in r.fragmentos if f.get("citado")), r.citas_invalidas,
            "" if r.recuperacion_correcta is None else ("SI" if r.recuperacion_correcta else "NO"),
            r.tiempo_ms or "", r.explicacion or "", r.error or "",
        ])
    salida = io.StringIO()
    csv.writer(salida, delimiter=";", lineterminator="\r\n").writerows(filas)
    return "\ufeff" + salida.getvalue()