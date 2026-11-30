"""Inicio de sesión con Google.

- Catálogo PROVEEDOR_IDENTIDAD (GOOGLE). Es un catálogo para poder agregar otros proveedores
  sin cambiar el esquema.
- seg_identidad_externa: cuenta externa vinculada a un usuario. Se identifica por el «sujeto»
  (identificador estable del proveedor), no por el correo, que puede cambiar.

Revision ID: 0011_acceso_externo
Revises: 0010_propuesta_mejora
Create Date: 2026-11-09
"""

from alembic import op

revision = "0011_acceso_externo"
down_revision = "0010_propuesta_mejora"
branch_labels = None
depends_on = None

PROVEEDORES = [
    ("GOOGLE", "Google", "Cuenta de Google (OpenID Connect)"),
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


def upgrade() -> None:
    op.execute(
        "INSERT INTO cat_catalogo (codigo, nombre) VALUES ('PROVEEDOR_IDENTIDAD', 'Proveedor de identidad') "
        "ON CONFLICT (codigo) DO UPDATE SET estado = 'A'"
    )
    for orden, (codigo, nombre, descripcion) in enumerate(PROVEEDORES, start=1):
        op.execute(
            "INSERT INTO cat_catalogo_detalle (id_catalogo, codigo, nombre, descripcion, orden) "
            f"SELECT id_catalogo, {_texto(codigo)}, {_texto(nombre)}, {_texto(descripcion)}, {orden} "
            "FROM cat_catalogo WHERE codigo = 'PROVEEDOR_IDENTIDAD' "
            "ON CONFLICT (id_catalogo, codigo) DO UPDATE SET estado = 'A'"
        )

    op.execute(f"""
    CREATE TABLE seg_identidad_externa (
        id_identidad_externa  serial        NOT NULL,
        id_usuario            integer       NOT NULL,
        id_proveedor          integer       NOT NULL,
        sujeto                varchar(255)  NOT NULL,
        correo                varchar(255)  NOT NULL,
        fecha_ultimo_uso      timestamptz,
        {control("seg_identidad_externa")},
        CONSTRAINT pk_seg_identidad_externa PRIMARY KEY (id_identidad_externa),
        CONSTRAINT fk_seg_identidad_externa_id_usuario
            FOREIGN KEY (id_usuario) REFERENCES seg_usuario (id_usuario) ON DELETE CASCADE,
        CONSTRAINT fk_seg_identidad_externa_id_proveedor
            FOREIGN KEY (id_proveedor) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        CONSTRAINT uk_seg_identidad_externa_proveedor_sujeto UNIQUE (id_proveedor, sujeto)
    )""")
    op.execute("CREATE INDEX ix_seg_identidad_externa_id_usuario ON seg_identidad_externa (id_usuario)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS seg_identidad_externa")
    op.execute(
        "DELETE FROM cat_catalogo_detalle d USING cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'PROVEEDOR_IDENTIDAD'"
    )
    op.execute("DELETE FROM cat_catalogo WHERE codigo = 'PROVEEDOR_IDENTIDAD'")