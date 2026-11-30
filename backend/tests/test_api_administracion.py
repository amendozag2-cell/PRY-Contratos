"""Avance 9.2: administración de usuarios y parámetros del sistema."""

from sqlalchemy import select

from app.models import Auditoria, CatalogoDetalle

from .conftest import CLAVE, crear_contrato, id_usuario, pdf_con_texto, registrar


def _acciones(db, id_registro: int, tabla: str) -> list[str]:
    return list(db.scalars(
        select(CatalogoDetalle.codigo)
        .join(Auditoria, Auditoria.id_accion == CatalogoDetalle.id_catalogo_detalle)
        .where(Auditoria.tabla_afectada == tabla, Auditoria.id_registro == id_registro)
    ))


# ----------------------------------------------------------------- usuarios
def test_solo_el_administrador_gestiona_usuarios_y_parametros(cliente, freelancer):
    for ruta in ("/admin/usuarios", "/admin/parametros", "/admin/usuarios/roles"):
        assert cliente.get(ruta, headers=freelancer).status_code == 403


def test_listar_y_buscar_usuarios(cliente, db, administrador):
    correo = "maria.lopez.busqueda@prueba.ec"
    encabezados = registrar(cliente, correo, nombres="María", apellidos="López")
    crear_contrato(db, id_usuario(cliente, encabezados))

    r = cliente.get("/admin/usuarios", headers=administrador, params={"buscar": "maría lópez"})
    assert r.status_code == 200, r.text
    datos = r.json()
    assert [u["correo"] for u in datos["elementos"]] == [correo]
    usuario = datos["elementos"][0]
    assert usuario["rol"]["codigo"] == "FREELANCER" and usuario["contratos"] == 1
    assert usuario["acceso_google"] is False and usuario["estado"] == "A"
    assert datos["totales"]["activos"] >= 2 and datos["totales"]["por_rol"]["ADMINISTRADOR"] >= 1

    solo_admins = cliente.get("/admin/usuarios", headers=administrador, params={"rol": "ADMINISTRADOR"}).json()
    assert all(u["rol"]["codigo"] == "ADMINISTRADOR" for u in solo_admins["elementos"])

    detalle = cliente.get(f"/admin/usuarios/{usuario['id_usuario']}", headers=administrador).json()
    assert detalle["contratos_analizados"] == 0 and detalle["contratos_firmados"] == 0
    assert {"REGISTRO_USUARIO", "INICIO_SESION"} <= {e["accion"] for e in detalle["actividad"]}


def test_desactivar_corta_el_acceso_de_inmediato(cliente, db, administrador):
    correo = "desactivar@prueba.ec"
    encabezados = registrar(cliente, correo)
    id_u = id_usuario(cliente, encabezados)
    ruta = f"/admin/usuarios/{id_u}/estado"

    # El motivo es obligatorio para desactivar
    r = cliente.patch(ruta, headers=administrador, json={"estado": "I"})
    assert r.status_code == 422 and "motivo" in r.json()["detail"]

    r = cliente.patch(ruta, headers=administrador, json={"estado": "I", "motivo": "Uso indebido del sistema"})
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "I"
    # Su sesión abierta deja de servir y no puede volver a entrar
    assert cliente.get("/contratos", headers=encabezados).status_code == 401
    login = cliente.post("/auth/login", data={"username": correo, "password": CLAVE})
    assert login.status_code == 403

    # Se reactiva y vuelve a entrar
    assert cliente.patch(ruta, headers=administrador, json={"estado": "A"}).json()["estado"] == "A"
    assert cliente.post("/auth/login", data={"username": correo, "password": CLAVE}).status_code == 200
    assert _acciones(db, id_u, "seg_usuario").count("CAMBIO_ESTADO_USUARIO") == 2


def test_el_administrador_no_se_bloquea_a_si_mismo(cliente, administrador):
    propio = id_usuario(cliente, administrador)
    r = cliente.patch(f"/admin/usuarios/{propio}/estado", headers=administrador,
                      json={"estado": "I", "motivo": "Prueba de bloqueo"})
    assert r.status_code == 409
    r = cliente.patch(f"/admin/usuarios/{propio}/rol", headers=administrador, json={"rol": "FREELANCER"})
    assert r.status_code == 409


def test_promover_y_quitar_administrador(cliente, db, administrador):
    otro = registrar(cliente)
    id_otro = id_usuario(cliente, otro)
    assert cliente.get("/admin/usuarios", headers=otro).status_code == 403

    r = cliente.patch(f"/admin/usuarios/{id_otro}/rol", headers=administrador, json={"rol": "ADMINISTRADOR"})
    assert r.status_code == 200 and r.json()["rol"]["codigo"] == "ADMINISTRADOR"
    # El rol se lee de la base en cada petición: el permiso cambia sin volver a iniciar sesión
    assert cliente.get("/admin/usuarios", headers=otro).status_code == 200

    assert cliente.patch(f"/admin/usuarios/{id_otro}/rol", headers=administrador,
                         json={"rol": "FREELANCER"}).status_code == 200
    assert cliente.get("/admin/usuarios", headers=otro).status_code == 403
    assert _acciones(db, id_otro, "seg_usuario").count("CAMBIO_ROL_USUARIO") == 2


def test_cambiar_a_pyme_pide_la_empresa(cliente, db, administrador):
    id_u = id_usuario(cliente, registrar(cliente))
    ruta = f"/admin/usuarios/{id_u}/rol"
    r = cliente.patch(ruta, headers=administrador, json={"rol": "PYME"})
    assert r.status_code == 422 and "empresa" in r.json()["detail"]

    r = cliente.patch(ruta, headers=administrador,
                      json={"rol": "PYME", "nombre_empresa": "Comercial XYZ", "ruc_empresa": "0912345678001"})
    assert r.status_code == 200, r.text
    assert r.json()["rol"]["codigo"] == "PYME" and r.json()["nombre_empresa"] == "Comercial XYZ"
    assert "CAMBIO_ROL_USUARIO" in _acciones(db, id_u, "seg_usuario")


# --------------------------------------------------------------- parámetros
def test_listar_parametros_agrupados(cliente, administrador):
    r = cliente.get("/admin/parametros", headers=administrador)
    assert r.status_code == 200
    parametros = {p["codigo"]: p for p in r.json()}
    assert parametros["SESION_MINUTOS_EXPIRACION"]["grupo"]["codigo"] == "SEGURIDAD"
    assert parametros["DIAS_ALERTA_HITO"]["valor_minimo"] == 1
    assert parametros["EMBEDDING_DIMENSION"]["editable"] is False
    assert parametros["MAX_CONTRATOS_DIARIOS"]["valor"] == "20"


def test_modificar_parametro_valida_y_audita(cliente, db, administrador):
    ruta = "/admin/parametros/DIAS_ALERTA_HITO"
    assert cliente.put(ruta, headers=administrador, json={"valor": "abc"}).status_code == 422
    assert cliente.put(ruta, headers=administrador, json={"valor": "2.5"}).status_code == 422
    r = cliente.put(ruta, headers=administrador, json={"valor": "500"})
    assert r.status_code == 422 and "entre 1 y 90" in r.json()["detail"]

    r = cliente.put(ruta, headers=administrador, json={"valor": " 15 "})
    assert r.status_code == 200, r.text
    assert r.json()["valor"] == "15" and r.json()["modificado_por"]

    historial = cliente.get(f"{ruta}/historial", headers=administrador).json()
    assert (historial[0]["valor_anterior"], historial[0]["valor_nuevo"]) == ("7", "15")

    # Guardar el mismo valor no crea otro registro en el historial
    cliente.put(ruta, headers=administrador, json={"valor": "15"})
    assert len(cliente.get(f"{ruta}/historial", headers=administrador).json()) == 1


def test_parametros_protegidos_y_reglas_cruzadas(cliente, administrador):
    r = cliente.put("/admin/parametros/EMBEDDING_DIMENSION", headers=administrador, json={"valor": "512"})
    assert r.status_code == 409
    r = cliente.put("/admin/parametros/CHUNK_SOLAPAMIENTO", headers=administrador, json={"valor": "1000"})
    assert r.status_code == 422 and "menor que el tamaño" in r.json()["detail"]
    r = cliente.put("/admin/parametros/LLM_MODELO", headers=administrador, json={"valor": "GPT 5 !!"})
    assert r.status_code == 422
    assert cliente.put("/admin/parametros/NO_EXISTE", headers=administrador, json={"valor": "1"}).status_code == 404


def test_limite_diario_de_contratos(cliente, administrador):
    assert cliente.put("/admin/parametros/MAX_CONTRATOS_DIARIOS", headers=administrador,
                       json={"valor": "1"}).status_code == 200
    freelancer = registrar(cliente)

    def subir(texto: str):
        pdf = pdf_con_texto(["PRIMERA.- OBJETO", f"El prestador desarrollará {texto}.",
                             "SEGUNDA.- PAGO", "El contratante pagará a los 30 días."])
        return cliente.post("/contratos", headers=freelancer, files={"archivo": ("c.pdf", pdf, "application/pdf")})

    assert subir("un sitio web").status_code == 201
    r = subir("una aplicación móvil")
    assert r.status_code == 429 and "límite de 1 contrato" in r.json()["detail"]