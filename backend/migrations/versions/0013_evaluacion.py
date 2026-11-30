"""Avance 9.4: evaluación del modelo.

- eva_caso: conjunto de prueba. Cada caso es una cláusula etiquetada a mano con el nivel de riesgo
  esperado (y, si se conoce, la categoría y la norma que debería recuperar el RAG).
- eva_ejecucion: una corrida del modelo sobre todos los casos activos, con o sin RAG, y sus
  métricas (exactitud, precisión, exhaustividad, F1, kappa, matriz de confusión, RAG y tiempos).
- eva_resultado: lo que respondió el modelo en cada caso de una ejecución.
- Catálogo ESTADO_EVALUACION y acciones de auditoría GESTION_CASO_EVALUACION y EJECUCION_EVALUACION.

Revision ID: 0013_evaluacion
Revises: 0012_administracion
Create Date: 2026-11-16
"""

from alembic import op

revision = "0013_evaluacion"
down_revision = "0012_administracion"
branch_labels = None
depends_on = None

ESTADOS = [
    ("EN_CURSO", "En curso", "El modelo está evaluando los casos"),
    ("COMPLETADA", "Completada", "Métricas disponibles"),
    ("ERROR", "Con error", "La evaluación no pudo completarse"),
]
ACCIONES = [
    ("GESTION_CASO_EVALUACION", "Gestión de casos de evaluación"),
    ("EJECUCION_EVALUACION", "Ejecución de la evaluación del modelo"),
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
    op.execute(
        "INSERT INTO cat_catalogo (codigo, nombre, descripcion) VALUES "
        "('ESTADO_EVALUACION', 'Estados de una evaluación del modelo', NULL) "
        "ON CONFLICT (codigo) DO UPDATE SET estado = 'A'"
    )
    for codigo, nombre, descripcion in ESTADOS:
        _agregar_detalle("ESTADO_EVALUACION", codigo, nombre, descripcion)
    for codigo, nombre in ACCIONES:
        _agregar_detalle("ACCION_AUDITORIA", codigo, nombre)

    # ------------------------------------------------------------ casos de prueba
    op.execute(f"""
    CREATE TABLE eva_caso (
        id_caso                serial        NOT NULL,
        codigo                 varchar(20)   NOT NULL,
        titulo                 varchar(255),
        texto                  text          NOT NULL,
        id_rol_parte           integer       NOT NULL,
        id_tipo_contrato       integer,
        id_nivel_esperado      smallint      NOT NULL,
        id_categoria_esperada  integer,
        documento_esperado     varchar(255),
        articulo_esperado      varchar(60),
        fuente                 varchar(150),
        validado_por           varchar(150),
        observacion            text,
        {control("eva_caso")},
        CONSTRAINT pk_eva_caso PRIMARY KEY (id_caso),
        CONSTRAINT uk_eva_caso_codigo UNIQUE (codigo),
        CONSTRAINT fk_eva_caso_id_rol_parte
            FOREIGN KEY (id_rol_parte) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        CONSTRAINT fk_eva_caso_id_tipo_contrato
            FOREIGN KEY (id_tipo_contrato) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        CONSTRAINT fk_eva_caso_id_nivel_esperado
            FOREIGN KEY (id_nivel_esperado) REFERENCES cat_nivel_riesgo (id_nivel_riesgo),
        CONSTRAINT fk_eva_caso_id_categoria_esperada
            FOREIGN KEY (id_categoria_esperada) REFERENCES cat_catalogo_detalle (id_catalogo_detalle)
    )""")

    # ------------------------------------------------------------ ejecuciones
    op.execute(f"""
    CREATE TABLE eva_ejecucion (
        id_ejecucion      serial         NOT NULL,
        id_estado         integer        NOT NULL,
        descripcion       varchar(255)   NOT NULL,
        usa_rag           boolean        NOT NULL,
        modelo_llm        varchar(60)    NOT NULL,
        modelo_embedding  varchar(60)    NOT NULL,
        top_k             smallint       NOT NULL,
        similitud_minima  numeric(5,4)   NOT NULL,
        total_casos       integer        NOT NULL,
        casos_procesados  integer        NOT NULL DEFAULT 0,
        metricas          jsonb,
        fecha_inicio      timestamptz    NOT NULL DEFAULT now(),
        fecha_fin         timestamptz,
        tiempo_total_ms   integer,
        mensaje_error     varchar(500),
        {control("eva_ejecucion")},
        CONSTRAINT pk_eva_ejecucion PRIMARY KEY (id_ejecucion),
        CONSTRAINT fk_eva_ejecucion_id_estado
            FOREIGN KEY (id_estado) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        CONSTRAINT ck_eva_ejecucion_casos CHECK (casos_procesados BETWEEN 0 AND total_casos)
    )""")

    # ------------------------------------------------------------ resultados por caso
    op.execute(f"""
    CREATE TABLE eva_resultado (
        id_resultado            serial        NOT NULL,
        id_ejecucion            integer       NOT NULL,
        id_caso                 integer       NOT NULL,
        id_nivel_esperado       smallint      NOT NULL,
        id_nivel_obtenido       smallint,
        id_categoria_esperada   integer,
        id_categoria_obtenida   integer,
        explicacion             text,
        fragmentos              jsonb         NOT NULL DEFAULT '[]'::jsonb,
        citas_invalidas         smallint      NOT NULL DEFAULT 0,
        recuperacion_correcta   boolean,
        tiempo_ms               integer,
        error                   varchar(500),
        {control("eva_resultado")},
        CONSTRAINT pk_eva_resultado PRIMARY KEY (id_resultado),
        CONSTRAINT uk_eva_resultado_id_ejecucion UNIQUE (id_ejecucion, id_caso),
        CONSTRAINT fk_eva_resultado_id_ejecucion
            FOREIGN KEY (id_ejecucion) REFERENCES eva_ejecucion (id_ejecucion) ON DELETE CASCADE,
        CONSTRAINT fk_eva_resultado_id_caso
            FOREIGN KEY (id_caso) REFERENCES eva_caso (id_caso),
        CONSTRAINT fk_eva_resultado_id_nivel_esperado
            FOREIGN KEY (id_nivel_esperado) REFERENCES cat_nivel_riesgo (id_nivel_riesgo),
        CONSTRAINT fk_eva_resultado_id_nivel_obtenido
            FOREIGN KEY (id_nivel_obtenido) REFERENCES cat_nivel_riesgo (id_nivel_riesgo),
        CONSTRAINT fk_eva_resultado_id_categoria_esperada
            FOREIGN KEY (id_categoria_esperada) REFERENCES cat_catalogo_detalle (id_catalogo_detalle),
        CONSTRAINT fk_eva_resultado_id_categoria_obtenida
            FOREIGN KEY (id_categoria_obtenida) REFERENCES cat_catalogo_detalle (id_catalogo_detalle)
    )""")
    op.execute("CREATE INDEX ix_eva_resultado_id_caso ON eva_resultado (id_caso)")


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS eva_resultado")
    op.execute("DROP TABLE IF EXISTS eva_ejecucion")
    op.execute("DROP TABLE IF EXISTS eva_caso")
    op.execute(
        "DELETE FROM cat_catalogo_detalle d USING cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'ESTADO_EVALUACION'"
    )
    op.execute("DELETE FROM cat_catalogo WHERE codigo = 'ESTADO_EVALUACION'")
    # La auditoría es inmutable y puede referenciar las acciones: solo se inactivan
    op.execute(
        "UPDATE cat_catalogo_detalle d SET estado = 'I' FROM cat_catalogo c "
        "WHERE c.id_catalogo = d.id_catalogo AND c.codigo = 'ACCION_AUDITORIA' "
        "AND d.codigo IN ('GESTION_CASO_EVALUACION', 'EJECUCION_EVALUACION')"
    )