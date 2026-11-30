"""Fechas clave del contrato (hitos), alertas de vencimiento y calendario .ics (OpenAI simulado)."""

from datetime import date, timedelta

from .conftest import crear_contrato, id_usuario, registrar


def test_extraer_hitos_descarta_lo_invalido(cliente, db, freelancer, llm_falso):
    contrato = crear_contrato(db, id_usuario(cliente, freelancer))
    r = cliente.post(f"/contratos/{contrato.id_contrato}/hitos", headers=freelancer)
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["dias_alerta"] == 7
    hitos = datos["hitos"]
    # La cláusula 99 no existe: se descarta. La fecha "31/12/2026" no es AAAA-MM-DD: queda sin fecha.
    assert [(h["tipo"]["codigo"], h["fecha_limite"]) for h in hitos] == [
        ("PAGO", "2026-12-15"), ("ENTREGA", None), ("VENCIMIENTO", None)]
    assert hitos[0]["numero_clausula"] == 2 and hitos[0]["cumplido"] is False

    # Volver a extraer reemplaza los anteriores en lugar de duplicarlos
    cliente.post(f"/contratos/{contrato.id_contrato}/hitos", headers=freelancer)
    assert len(cliente.get(f"/contratos/{contrato.id_contrato}/hitos", headers=freelancer).json()["hitos"]) == 3


def test_alertas_y_cumplimiento(cliente, db, freelancer, llm_falso):
    contrato = crear_contrato(db, id_usuario(cliente, freelancer))
    base = f"/contratos/{contrato.id_contrato}/hitos"
    hitos = cliente.post(base, headers=freelancer).json()["hitos"]
    entrega = next(h for h in hitos if h["tipo"]["codigo"] == "ENTREGA")
    pago = next(h for h in hitos if h["tipo"]["codigo"] == "PAGO")

    # El usuario completa la fecha relativa: vence en 3 días -> aparece en las alertas
    en_tres = (date.today() + timedelta(days=3)).isoformat()
    r = cliente.patch(f"{base}/{entrega['id_hito']}", headers=freelancer, json={"fecha_limite": en_tres})
    assert r.status_code == 200 and r.json()["fecha_limite"] == en_tres
    # Un pago vencido hace 2 días también se avisa
    hace_dos = (date.today() - timedelta(days=2)).isoformat()
    cliente.patch(f"{base}/{pago['id_hito']}", headers=freelancer, json={"fecha_limite": hace_dos})

    alertas = cliente.get("/hitos/proximos", headers=freelancer).json()
    assert [(a["tipo"]["codigo"], a["dias_restantes"]) for a in alertas] == [("PAGO", -2), ("ENTREGA", 3)]
    assert alertas[0]["nombre_contrato"] == "contrato_prueba.pdf"

    # Marcado como cumplido deja de avisarse
    r = cliente.patch(f"{base}/{pago['id_hito']}", headers=freelancer, json={"fecha_limite": hace_dos, "cumplido": True})
    assert r.json()["cumplido"] is True and r.json()["fecha_cumplimiento"]
    assert [a["tipo"]["codigo"] for a in cliente.get("/hitos/proximos", headers=freelancer).json()] == ["ENTREGA"]

    # Otro usuario no ve ni modifica estos hitos
    intruso = registrar(cliente)
    assert cliente.get("/hitos/proximos", headers=intruso).json() == []
    assert cliente.patch(f"{base}/{pago['id_hito']}", headers=intruso, json={}).status_code == 404


def test_calendario_ics(cliente, db, freelancer, llm_falso):
    contrato = crear_contrato(db, id_usuario(cliente, freelancer))
    cliente.post(f"/contratos/{contrato.id_contrato}/hitos", headers=freelancer)
    r = cliente.get(f"/contratos/{contrato.id_contrato}/hitos/calendario.ics", headers=freelancer)
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/calendar")
    ics = r.text
    assert ics.startswith("BEGIN:VCALENDAR\r\n") and ics.endswith("END:VCALENDAR\r\n")
    assert ics.count("BEGIN:VEVENT") == 1  # solo el hito que tiene fecha
    assert "DTSTART;VALUE=DATE:20261215" in ics
    assert "TRIGGER:-P1D" in ics
    assert all(len(linea.encode()) <= 75 for linea in ics.split("\r\n"))