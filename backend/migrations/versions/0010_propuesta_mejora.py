"""Cambio de nombre visible: "contrapropuesta" pasa a llamarse "propuesta de mejora".

Solo cambian los nombres que se muestran (auditoría y catálogo). Los códigos internos
(GENERACION_CONTRAPROPUESTA, tabla con_contrapropuesta) se mantienen para no romper datos ni la API.

Revision ID: 0010_propuesta_mejora
Revises: 0009_hitos
Create Date: 2026-11-04
"""

from alembic import op

revision = "0010_propuesta_mejora"
down_revision = "0009_hitos"
branch_labels = None
depends_on = None

# (catálogo, código, nombre nuevo, nombre anterior)
NOMBRES = [
    ("ACCION_AUDITORIA", "GENERACION_CONTRAPROPUESTA", "Generación de propuesta de mejora", "Generación de contrapropuesta"),
    ("ACCION_AUDITORIA", "RESPUESTA_CONTRAPROPUESTA", "Respuesta a propuesta de mejora", "Respuesta a contrapropuesta"),
]


def _renombrar(columna: int) -> None:
    for catalogo, codigo, *nombres in NOMBRES:
        nombre = nombres[columna].replace("'", "''")
        op.execute(
            f"UPDATE cat_catalogo_detalle d SET nombre = '{nombre}' FROM cat_catalogo c "
            f"WHERE c.id_catalogo = d.id_catalogo AND c.codigo = '{catalogo}' AND d.codigo = '{codigo}'"
        )


def upgrade() -> None:
    _renombrar(0)


def downgrade() -> None:
    _renombrar(1)