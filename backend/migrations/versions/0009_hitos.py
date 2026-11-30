"""Avance 9.1: hitos del contrato (fechas de pago, entregas, vencimientos) y alertas.

- con_hito: fecha u obligación crítica extraída de una cláusula; el usuario puede corregir la
  fecha y marcarla como cumplida.
- TIPO_HITO: nuevo valor OBLIGACION (otras obligaciones con plazo).
- Parámetro DIAS_ALERTA_HITO: con cuántos días de anticipación se avisa.
- Acciones de auditoría EXTRACCION_HITOS y ACTUALIZACION_HITO.

Revision ID: 0009_hitos
Revises: 0008_firma_electronica
Create Date: 2026-11-03
"""

from alembic import op

revision = "0009_hitos"
down_revision = "0008_firma_electronica"
branch_labels = None
depends_on = None

ACCIONES = [
    ("EXTRACCION_HITOS", "Extracción de fechas clave del contrato"),
    ("ACTUALIZACION_HITO", "Actualización de fecha clave"),
]


def _texto(v):
    return "NULL" if v is None else "'" + v.replace("'", "''") + "'"


def control(tabla: str) -> str:
    return f"""
        estado               char(1)      NOT NULL DEFAULT 'A',
        usuario_creacion     integer,
        fecha_creacion       timestamptz  NOT NULL DEFAULT now(),
        usuario_modificacion integer,
        fecha_modificacion   timestamptz,
        CONSTRAINT ck_{tabla}_estado CHECK (estado IN ('A', 'I')),
        CONSTRAINT fk_{tabla}_usuario_creacion
            FOREIGN KEY (usuario_creacion) REFERENCES seg_usuario (id_usuario),
        CONSTRAINT fk_{tabla}_usuario_modificacion
            FOREIGN KEY (usuario_modificacion) REFERENCES seg_usuario (id_usuario)"""


def _agregar_detalle(catalogo: str, codigo: str, nombre: str, descripcion: str | None = None) -> None:
    op.execute(
        "INSERT INTO cat_catalogo_detalle (id_catalogo, codigo, nombre, descripcion, orden) "
        f"SELECT c.id_catalogo, {_texto(codigo)}, {_texto(nombre)}, {_texto(descripcion)}, "
        "(SELECT coalesce(max(d.orden), 0) + 1 FROM cat_catalogo_detalle d WHERE d.id_catalogo = c.id_catalogo) "
        f"FROM cat_catalogo c WHERE c.codigo = {_texto(catalogo)} "
        "ON CONFLICT (id_catalogo, codigo) DO UPDATE SET estado = 'A'"
    )


def upgrade() -> None:
    _agregar_detalle("TIPO_HITO", "OBLIGACION", "Obligación", "Otra obligación con plazo (informes, reuniones...)")
    for codigo, nombre in ACCIONES:
        _agregar_detalle("ACCION_AUDITORIA", codigo, nombre)

    op.execute(
        "INSERT INTO cat_parametro (codigo, nombre, valor, tipo_dato, descripcion) VALUES "
        "('DIAS_ALERTA_HITO', 'Días de aviso de fechas clave', '7', 'ENTERO', "
        "'Con cuántos días de anticipación se avisa un pago, entrega o vencimiento') "
        "ON CONFLICT (codigo) DO UPDATE SET estado = 'A'"
    )

    op.execute(f"""
    CREATE TABLE con_hito (
        id_hito             serial        NOT NULL,
        id_clausula         integer       NOT NULL,
        id_tipo_hito        integer       NOT NULL,
        descripcion         varchar(255)  NOT NULL,
        fecha_limite        date,
        fecha_cumplimiento  timestamptz,
        {control("con_hito")},
        CONSTRAINT pk_con_hito PRIMARY KEY (id_hito),
        CONSTRAINT fk_con_hito_id_clausula
            FOREIGN KEY (id_clausula) REFERENCES con_clausula (id_clausula) ON DELETE CASCADE,
        CONSTRAINT fk_con_hito_id_tipo_hito
            FOREIGN KEY (id_tipo_hito) REFERENCES cat_catalogo_detalle (id_catalogo_detalle)
    )""")
    op.execute("CREATE INDEX ix_con_hito_id_clausula ON con_hito (id_clausula)")
    op.execute("CREATE INDEX ix_con_hito_fecha_limite ON con_hito (fecha_limite) WHERE fecha_cumplimiento IS NULL")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS con_hito")
    op.execute("DELETE FROM cat_parametro WHERE codigo = 'DIAS_ALERTA_HITO'")
    op.execute(
        "DELETE FROM cat_catalogo_detalle d USING cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'TIPO_HITO' AND d.codigo = 'OBLIGACION'"
    )
    # La auditoría es inmutable y puede referenciar las acciones: solo se inactivan
    op.execute(
        "UPDATE cat_catalogo_detalle d SET estado = 'I' FROM cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'ACCION_AUDITORIA' "
        "AND d.codigo IN ('EXTRACCION_HITOS', 'ACTUALIZACION_HITO')"
    )