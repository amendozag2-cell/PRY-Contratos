"""Avance 9.4: evaluación del modelo (conjunto de prueba, ejecuciones con y sin RAG, métricas)."""

from contextlib import contextmanager

import pytest

from app.main import app
from app.routers.admin_evaluacion import fabrica_sesiones
from app.services.evaluacion import Fila, calcular_metricas, coincide_norma

CSV_CASOS = (
    "codigo;titulo;texto;papel;tipo_contrato;nivel_esperado;categoria_esperada;documento_esperado;articulo_esperado\n"
    "CL-001;TERCERA.- PENALIDAD;Por cada día de retraso EL PRESTADOR pagará una penalidad del 5 % sin límite.;"
    "PRESTADOR;SERVICIOS;ALTO;PENALIDAD;Ley de prueba;Art. 2\n"
    "CL-002;SEGUNDA.- PAGO;EL CONTRATANTE pagará el valor en un plazo de 120 días desde la entrega.;"
    "PRESTADOR;SERVICIOS;MEDIO;PLAZO_PAGO;;\n"
    "CL-003;CUARTA.- JURISDICCIÓN;Las partes se someten a los jueces de la ciudad de Milagro.;"
    "PRESTA;;BAJO;;;\n"
    # El modelo falso la marca BAJO, pero la etiqueta dice MEDIO: un error a propósito
    "CL-004;QUINTA.- EXCLUSIVIDAD;El prestador no podrá trabajar para otras empresas del sector durante el contrato.;"
    "PRESTADOR;SERVICIOS;MEDIO;EXCLUSIVIDAD;;\n"
)

LEY = ("LEY DE PRUEBA\n"
       "Art. 1.- Las partes se someten a los jueces competentes según la ley de prueba vigente.\n"
       "Art. 2.- La penalidad por retraso no podrá exceder un límite razonable del valor del contrato.\n"
       "Art. 3.- Las obligaciones de confidencialidad se mantienen durante la vigencia del acuerdo "
       "y hasta dos años después de su terminación.\n").encode()


@pytest.fixture
def evaluacion_sincronica(db, llm_falso, monkeypatch):
    """La ejecución en segundo plano usa la misma sesión de la prueba y el LLM falso."""

    @contextmanager
    def misma_sesion():
        yield db

    app.dependency_overrides[fabrica_sesiones] = lambda: misma_sesion
    monkeypatch.setattr("app.services.evaluacion.generar_embeddings", llm_falso.embeddings)
    monkeypatch.setattr("app.services.evaluacion.clasificar_clausula", llm_falso.clasificar)
    return llm_falso


def _importar(cliente, administrador, contenido: str = CSV_CASOS):
    return cliente.post("/admin/evaluacion/casos/importar", headers=administrador,
                        files={"archivo": ("casos.csv", contenido.encode("utf-8"), "text/csv")})


# ------------------------------------------------------------------ métricas (sin base de datos)
def test_metricas_de_clasificacion():
    filas = [Fila("ALTO", "ALTO"), Fila("ALTO", "MEDIO"), Fila("MEDIO", "MEDIO"),
             Fila("BAJO", "BAJO"), Fila("BAJO", "MEDIO"), Fila("BAJO", None)]
    m = calcular_metricas(filas)
    assert (m["casos"], m["evaluados"], m["con_error"]) == (6, 5, 1)
    assert m["exactitud"] == 0.6
    assert m["matriz"]["ALTO"] == {"ALTO": 1, "MEDIO": 1, "BAJO": 0}
    assert m["por_nivel"]["ALTO"] == {"precision": 1.0, "recall": 0.5, "f1": 0.6667, "soporte": 2}
    assert m["kappa"] == 0.4444
    # Detección de riesgo: ningún caso riesgoso pasó como BAJO
    assert m["deteccion"]["recall"] == 1.0 and m["deteccion"]["falsos_positivos"] == 1


def test_coincidencia_de_norma():
    fragmentos = [{"documento": "Código del Trabajo", "articulo": "Artículo 8.-"}]
    assert coincide_norma(fragmentos, "codigo del trabajo", "Art. 8") is True
    assert coincide_norma(fragmentos, "Código Civil", None) is False
    assert coincide_norma(fragmentos, None, "Art. 9") is False
    assert coincide_norma(fragmentos, None, None) is None


# ------------------------------------------------------------------ casos de prueba
def test_solo_administrador(cliente, freelancer):
    assert cliente.get("/admin/evaluacion/casos", headers=freelancer).status_code == 403
    assert cliente.post("/admin/evaluacion/ejecuciones", headers=freelancer,
                        json={"descripcion": "Prueba"}).status_code == 403


def test_crear_editar_y_eliminar_caso(cliente, administrador):
    datos = {"codigo": "cl-100", "texto": "El prestador cede todos los derechos de autor sin pago adicional.",
             "papel": "PRESTADOR", "nivel_esperado": "ALTO", "categoria_esperada": "PROPIEDAD_INTELECTUAL",
             "validado_por": "Abg. Revisor"}
    r = cliente.post("/admin/evaluacion/casos", headers=administrador, json=datos)
    assert r.status_code == 201, r.text
    caso = r.json()
    assert caso["codigo"] == "CL-100" and caso["nivel_esperado"]["codigo"] == "ALTO"
    assert cliente.post("/admin/evaluacion/casos", headers=administrador, json=datos).status_code == 409

    r = cliente.put(f"/admin/evaluacion/casos/{caso['id_caso']}", headers=administrador,
                    json={**datos, "nivel_esperado": "MEDIO", "categoria_esperada": "NO_EXISTE"})
    assert r.status_code == 422
    r = cliente.put(f"/admin/evaluacion/casos/{caso['id_caso']}", headers=administrador,
                    json={**datos, "nivel_esperado": "MEDIO"})
    assert r.json()["nivel_esperado"]["codigo"] == "MEDIO"

    assert cliente.delete(f"/admin/evaluacion/casos/{caso['id_caso']}", headers=administrador).status_code == 204
    assert cliente.get("/admin/evaluacion/casos", headers=administrador).json() == []
    # El código se puede volver a usar
    assert cliente.post("/admin/evaluacion/casos", headers=administrador, json=datos).status_code == 201


def test_importar_csv_todo_o_nada(cliente, administrador):
    malo = CSV_CASOS + "CL-005;;Texto corto;OTRO;;GRAVE;;;\n"
    r = _importar(cliente, administrador, malo)
    assert r.status_code == 422
    assert "Fila 6" in r.json()["detail"] and "papel" in r.json()["detail"]
    assert cliente.get("/admin/evaluacion/casos", headers=administrador).json() == []

    r = _importar(cliente, administrador)
    assert r.status_code == 200, r.text
    assert r.json() == {"creados": 4, "actualizados": 0}
    # Volver a importar actualiza por código
    assert _importar(cliente, administrador).json() == {"creados": 0, "actualizados": 4}

    plantilla = cliente.get("/admin/evaluacion/casos/plantilla", headers=administrador)
    assert plantilla.status_code == 200 and "nivel_esperado" in plantilla.text


# ------------------------------------------------------------------ ejecuciones
def test_evaluacion_con_rag(cliente, administrador, evaluacion_sincronica):
    assert cliente.post("/admin/corpus", headers=administrador, files={"archivo": ("ley.txt", LEY, "text/plain")},
                        data={"titulo": "Ley de prueba", "tipo_fuente": "LEY"}).status_code == 201
    _importar(cliente, administrador)

    r = cliente.post("/admin/evaluacion/ejecuciones", headers=administrador,
                     json={"descripcion": "Línea base con RAG", "usa_rag": True})
    assert r.status_code == 202, r.text
    id_ejecucion = r.json()["id_ejecucion"]

    detalle = cliente.get(f"/admin/evaluacion/ejecuciones/{id_ejecucion}", headers=administrador).json()
    assert detalle["estado"]["codigo"] == "COMPLETADA", detalle["mensaje_error"]
    assert detalle["casos_procesados"] == 4
    m = detalle["metricas"]
    assert m["exactitud"] == 0.75 and m["matriz"]["MEDIO"]["BAJO"] == 1
    assert m["categoria"]["evaluados"] == 3

    por_codigo = {r["codigo"]: r for r in detalle["resultados"]}
    assert por_codigo["CL-001"]["acierto"] is True
    assert por_codigo["CL-001"]["recuperacion_correcta"] is True
    assert any(f["citado"] for f in por_codigo["CL-001"]["fragmentos"])
    assert por_codigo["CL-004"]["acierto"] is False
    # El mensaje al modelo es el mismo formato que el del análisis real
    assert "CLÁUSULA A EVALUAR:" in evaluacion_sincronica.mensajes[0]

    csv = cliente.get(f"/admin/evaluacion/ejecuciones/{id_ejecucion}/csv", headers=administrador)
    assert csv.status_code == 200 and "CL-004" in csv.text


def test_evaluacion_sin_rag_no_envia_normas(cliente, administrador, evaluacion_sincronica):
    _importar(cliente, administrador)
    r = cliente.post("/admin/evaluacion/ejecuciones", headers=administrador,
                     json={"descripcion": "Sin RAG", "usa_rag": False})
    assert r.status_code == 202, r.text
    detalle = cliente.get(f"/admin/evaluacion/ejecuciones/{r.json()['id_ejecucion']}", headers=administrador).json()
    assert detalle["estado"]["codigo"] == "COMPLETADA"
    assert detalle["metricas"]["rag"]["con_contexto"] == 0
    assert all(r["recuperacion_correcta"] is None for r in detalle["resultados"])
    assert all("no hay normas del corpus" in m for m in evaluacion_sincronica.mensajes)


def test_reglas_de_ejecucion(cliente, administrador, evaluacion_sincronica):
    r = cliente.post("/admin/evaluacion/ejecuciones", headers=administrador, json={"descripcion": "Vacía"})
    assert r.status_code == 422 and "casos" in r.json()["detail"]
    _importar(cliente, administrador)
    # Con RAG exige corpus cargado
    r = cliente.post("/admin/evaluacion/ejecuciones", headers=administrador,
                     json={"descripcion": "Sin corpus", "usa_rag": True})
    assert r.status_code == 422 and "corpus" in r.json()["detail"]


def test_si_el_modelo_falla_queda_registrado(cliente, administrador, evaluacion_sincronica, monkeypatch):
    def falla(*_args):
        raise RuntimeError("La clave OPENAI_API_KEY no es válida")

    monkeypatch.setattr("app.services.evaluacion.clasificar_clausula", falla)
    _importar(cliente, administrador)
    r = cliente.post("/admin/evaluacion/ejecuciones", headers=administrador,
                     json={"descripcion": "Con error", "usa_rag": False})
    detalle = cliente.get(f"/admin/evaluacion/ejecuciones/{r.json()['id_ejecucion']}", headers=administrador).json()
    assert detalle["estado"]["codigo"] == "ERROR"
    assert "OPENAI_API_KEY" in detalle["mensaje_error"]
    # Se puede lanzar otra después (no queda bloqueada como "en curso")
    monkeypatch.setattr("app.services.evaluacion.clasificar_clausula", evaluacion_sincronica.clasificar)
    assert cliente.post("/admin/evaluacion/ejecuciones", headers=administrador,
                        json={"descripcion": "Reintento", "usa_rag": False}).status_code == 202