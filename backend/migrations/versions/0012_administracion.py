"""Avance 9.2: administración de usuarios y parámetros del sistema.

- Catálogo GRUPO_PARAMETRO: agrupa los parámetros en la pantalla de administración.
- cat_parametro: se agregan el grupo, el rango permitido (valor_minimo, valor_maximo) y si el
  parámetro se puede editar desde la aplicación (los del modelo de embeddings no, porque cambiarlos
  obliga a vectorizar de nuevo todo el corpus).
- Parámetro nuevo MAX_CONTRATOS_DIARIOS: límite de contratos que un usuario puede subir por día.
- Acción de auditoría CAMBIO_ROL_USUARIO (CAMBIO_ESTADO_USUARIO y MODIFICACION_PARAMETRO ya existían).

Revision ID: 0012_administracion
Revises: 0011_acceso_externo
Create Date: 2026-11-16
"""

from alembic import op

revision = "0012_administracion"
down_revision = "0011_acceso_externo"
branch_labels = None
depends_on = None

GRUPOS = [
    ("SEGURIDAD", "Seguridad y sesión", "Duración de la sesión y acceso"),
    ("CONTRATOS", "Carga de contratos", "Límites al subir contratos"),
    ("ANALISIS", "Análisis con IA", "Modelo de lenguaje y criterios del análisis de riesgo"),
    ("CORPUS", "Corpus legal (RAG)", "Fragmentación y búsqueda de normas"),
    ("ALERTAS", "Fechas clave y alertas", "Avisos de pagos, entregas y vencimientos"),
]

# codigo: (grupo, mínimo, máximo, editable, descripción nueva o None para dejar la actual)
METADATOS = {
    "SESION_MINUTOS_EXPIRACION": ("SEGURIDAD", 5, 1440, True,
                                  "Minutos que dura la sesión. Se aplica a los próximos inicios de sesión"),
    "MAX_PAGINAS_CONTRATO": ("CONTRATOS", 1, 100, True, None),
    "MAX_CONTRATOS_DIARIOS": ("CONTRATOS", 1, 1000, True, None),
    "TIEMPO_MAX_ANALISIS_SEG": ("ANALISIS", 5, 600, True, None),
    "PLAZO_PAGO_MAX_DIAS": ("ANALISIS", 1, 365, True, None),
    "LLM_MODELO": ("ANALISIS", None, None, True, None),
    "RAG_TOP_K": ("CORPUS", 1, 20, True, None),
    "RAG_SIMILITUD_MINIMA": ("CORPUS", 0, 1, True, None),
    "CHUNK_TAMANIO": ("CORPUS", 200, 4000, True,
                      "Caracteres por fragmento. Se aplica a los documentos que se suban después del cambio"),
    "CHUNK_SOLAPAMIENTO": ("CORPUS", 0, 1000, True,
                           "Caracteres compartidos entre fragmentos. Debe ser menor que el tamaño del fragmento"),
    "EMBEDDING_MODELO": ("CORPUS", None, None, False,
                         "Modelo de vectorización. Cambiarlo obliga a vectorizar de nuevo todo el corpus"),
    "EMBEDDING_DIMENSION": ("CORPUS", None, None, False,
                            "Tamaño de los vectores. Está fijado por la estructura de la base de datos"),
    "DIAS_ALERTA_HITO": ("ALERTAS", 1, 90, True, None),
}


def _texto(v):
    return "NULL" if v is None else "'" + str(v).replace("'", "''") + "'"


def upgrade() -> None:
    # ------------------------------------------------ catálogo GRUPO_PARAMETRO
    op.execute(
        "INSERT INTO cat_catalogo (codigo, nombre, descripcion) VALUES "
        "('GRUPO_PARAMETRO', 'Grupos de parámetros', 'Agrupa los parámetros en la administración') "
        "ON CONFLICT (codigo) DO UPDATE SET estado = 'A'"
    )
    for orden, (codigo, nombre, descripcion) in enumerate(GRUPOS, start=1):
        op.execute(
            "INSERT INTO cat_catalogo_detalle (id_catalogo, codigo, nombre, descripcion, orden) "
            f"SELECT id_catalogo, {_texto(codigo)}, {_texto(nombre)}, {_texto(descripcion)}, {orden} "
            "FROM cat_catalogo WHERE codigo = 'GRUPO_PARAMETRO' "
            "ON CONFLICT (id_catalogo, codigo) DO UPDATE SET estado = 'A'"
        )

    # ------------------------------------------------ acción de auditoría nueva
    op.execute(
        "INSERT INTO cat_catalogo_detalle (id_catalogo, codigo, nombre, orden) "
        "SELECT c.id_catalogo, 'CAMBIO_ROL_USUARIO', 'Cambio de rol de usuario', "
        "       COALESCE(MAX(d.orden), 0) + 1 "
        "FROM cat_catalogo c LEFT JOIN cat_catalogo_detalle d ON d.id_catalogo = c.id_catalogo "
        "WHERE c.codigo = 'ACCION_AUDITORIA' GROUP BY c.id_catalogo "
        "ON CONFLICT (id_catalogo, codigo) DO UPDATE SET estado = 'A'"
    )

    # ------------------------------------------------ cat_parametro
    op.execute("""
    ALTER TABLE cat_parametro
        ADD COLUMN id_grupo      integer,
        ADD COLUMN valor_minimo  numeric(12,4),
        ADD COLUMN valor_maximo  numeric(12,4),
        ADD COLUMN editable      boolean NOT NULL DEFAULT true,
        ADD CONSTRAINT fk_cat_parametro_id_grupo
            FOREIGN KEY (id_grupo) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        ADD CONSTRAINT ck_cat_parametro_rango
            CHECK (valor_minimo IS NULL OR valor_maximo IS NULL OR valor_minimo <= valor_maximo)
    """)

    op.execute(
        "INSERT INTO cat_parametro (codigo, nombre, valor, tipo_dato, descripcion) VALUES "
        "('MAX_CONTRATOS_DIARIOS', 'Contratos por usuario al día', '20', 'ENTERO', "
        "'Cuántos contratos puede subir cada usuario en un día (el administrador no tiene límite)') "
        "ON CONFLICT (codigo) DO UPDATE SET estado = 'A'"
    )

    for codigo, (grupo, minimo, maximo, editable, descripcion) in METADATOS.items():
        cambio_descripcion = f", descripcion = {_texto(descripcion)}" if descripcion else ""
        op.execute(
            "UPDATE cat_parametro p SET "
            "id_grupo = (SELECT d.id_catalogo_detalle FROM cat_catalogo_detalle d "
            "            JOIN cat_catalogo c ON c.id_catalogo = d.id_catalogo "
            f"            WHERE c.codigo = 'GRUPO_PARAMETRO' AND d.codigo = {_texto(grupo)}), "
            f"valor_minimo = {'NULL' if minimo is None else minimo}, "
            f"valor_maximo = {'NULL' if maximo is None else maximo}, "
            f"editable = {'true' if editable else 'false'}"
            f"{cambio_descripcion} "
            f"WHERE p.codigo = {_texto(codigo)}"
        )

    # Parámetros que existieran y no estén en la lista quedan en el primer grupo
    op.execute(
        "UPDATE cat_parametro SET id_grupo = (SELECT d.id_catalogo_detalle FROM cat_catalogo_detalle d "
        "JOIN cat_catalogo c ON c.id_catalogo = d.id_catalogo "
        "WHERE c.codigo = 'GRUPO_PARAMETRO' AND d.codigo = 'SEGURIDAD') WHERE id_grupo IS NULL"
    )
    op.execute("ALTER TABLE cat_parametro ALTER COLUMN id_grupo SET NOT NULL")
    op.execute("CREATE INDEX ix_cat_parametro_id_grupo ON cat_parametro (id_grupo)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_cat_parametro_id_grupo")
    op.execute("""
    ALTER TABLE cat_parametro
        DROP CONSTRAINT IF EXISTS ck_cat_parametro_rango,
        DROP CONSTRAINT IF EXISTS fk_cat_parametro_id_grupo,
        DROP COLUMN IF EXISTS editable,
        DROP COLUMN IF EXISTS valor_maximo,
        DROP COLUMN IF EXISTS valor_minimo,
        DROP COLUMN IF EXISTS id_grupo
    """)
    op.execute("DELETE FROM cat_parametro WHERE codigo = 'MAX_CONTRATOS_DIARIOS'")
    # La auditoría es inmutable: la acción solo se borra si ningún evento la usa
    op.execute(
        "DELETE FROM cat_catalogo_detalle d USING cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'ACCION_AUDITORIA' "
        "AND d.codigo = 'CAMBIO_ROL_USUARIO' "
        "AND NOT EXISTS (SELECT 1 FROM aud_auditoria a WHERE a.id_accion = d.id_catalogo_detalle)"
    )
    op.execute(
        "DELETE FROM cat_catalogo_detalle d USING cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'GRUPO_PARAMETRO'"
    )
    op.execute("DELETE FROM cat_catalogo WHERE codigo = 'GRUPO_PARAMETRO'")