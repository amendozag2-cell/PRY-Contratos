"""Avance 9.3: panel de estadísticas."""

from datetime import date, timedelta

from app.services.estadisticas import _baldes, granularidad

from .conftest import crear_contrato, id_usuario, registrar


def test_estadisticas_propias(cliente, db):
    encabezados = registrar(cliente)
    propio = id_usuario(cliente, encabezados)
    crear_contrato(db, propio, analizado=True)
    crear_contrato(db, propio)
    # El contrato de otro usuario no se cuenta
    crear_contrato(db, id_usuario(cliente, registrar(cliente)), analizado=True)

    r = cliente.get("/estadisticas", headers=encabezados)
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["alcance"] == "PROPIO" and datos["sistema"] is None
    ind = datos["indicadores"]
    assert ind["contratos"] == 2 and ind["analizados"] == 1
    assert ind["puntaje_promedio"] == 50.0
    assert ind["clausulas"] == 8 and ind["clausulas_alto"] == 1 and ind["clausulas_medio"] == 1

    niveles = {n["codigo"]: n["cantidad"] for n in datos["niveles_clausula"]}
    assert niveles == {"ALTO": 1, "MEDIO": 1, "BAJO": 2}
    assert {n["codigo"]: n["cantidad"] for n in datos["niveles_contrato"]}["MEDIO"] == 1
    # La serie cubre todo el período (90 días por defecto) y suma lo mismo que los indicadores
    assert datos["granularidad"] == "SEMANA"
    assert sum(p["contratos"] for p in datos["serie"]) == 2


def test_alcance_sistema_solo_administrador(cliente, db, freelancer, administrador):
    assert cliente.get("/estadisticas", headers=freelancer, params={"alcance": "SISTEMA"}).status_code == 403

    crear_contrato(db, id_usuario(cliente, freelancer), analizado=True)
    r = cliente.get("/estadisticas", headers=administrador, params={"alcance": "SISTEMA"})
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["indicadores"]["contratos"] >= 1
    assert datos["sistema"]["usuarios_nuevos"] >= 2 and datos["sistema"]["usuarios_con_acceso"] >= 1
    assert any(p["usuarios_nuevos"] for p in datos["serie"])
    assert {"FREELANCER"} <= {c["codigo"] for c in datos["sistema"]["contratos_por_rol"]}


def test_periodo_valido(cliente, freelancer):
    hoy = date.today()
    r = cliente.get("/estadisticas", headers=freelancer,
                    params={"desde": hoy.isoformat(), "hasta": (hoy - timedelta(days=1)).isoformat()})
    assert r.status_code == 422 and "posterior" in r.json()["detail"]
    r = cliente.get("/estadisticas", headers=freelancer,
                    params={"desde": (hoy - timedelta(days=900)).isoformat(), "hasta": hoy.isoformat()})
    assert r.status_code == 422
    # Un período pasado sin contratos devuelve ceros, no errores
    r = cliente.get("/estadisticas", headers=freelancer, params={"desde": "2025-01-01", "hasta": "2025-01-31"})
    assert r.status_code == 200
    assert r.json()["indicadores"]["contratos"] == 0 and r.json()["indicadores"]["puntaje_promedio"] is None
    assert len(r.json()["serie"]) == 31


def test_baldes_de_la_serie():
    assert granularidad(date(2026, 1, 1), date(2026, 1, 31)) == "DIA"
    assert granularidad(date(2026, 1, 1), date(2026, 3, 31)) == "SEMANA"
    assert granularidad(date(2025, 1, 1), date(2025, 12, 31)) == "MES"
    meses = _baldes(date(2025, 11, 15), date(2026, 2, 3), "MES")
    assert meses == [date(2025, 11, 1), date(2025, 12, 1), date(2026, 1, 1), date(2026, 2, 1)]
    semanas = _baldes(date(2026, 11, 4), date(2026, 11, 20), "SEMANA")
    assert semanas[0].weekday() == 0 and len(semanas) == 3