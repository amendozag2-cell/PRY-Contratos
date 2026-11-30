import re
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from app.config import settings
from app.validacion_correo import validar_correo
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


# --------------------------------------------------------------- seguridad


class DatosCuenta(BaseModel):
    """Datos de la cuenta que se piden al registrarse (con contraseña o con Google)."""

    model_config = ConfigDict(str_strip_whitespace=True)

    rol: Literal["FREELANCER", "PYME"] = "FREELANCER"
    nombre_empresa: str | None = Field(default=None, max_length=150)
    ruc_empresa: str | None = None

    @field_validator("nombre_empresa", "ruc_empresa", mode="before")
    @classmethod
    def vacio_a_nulo(cls, valor):
        return None if isinstance(valor, str) and not valor.strip() else valor

    @field_validator("ruc_empresa")
    @classmethod
    def validar_ruc(cls, valor):
        if valor is not None and not re.fullmatch(r"\d{13}", valor):
            raise ValueError("El RUC debe tener 13 dígitos")
        return valor

    @model_validator(mode="after")
    def validar_empresa(self):
        if self.rol == "PYME":
            if not self.nombre_empresa:
                raise ValueError("Las PYMEs deben indicar el nombre de la empresa")
        else:
            self.nombre_empresa = None
            self.ruc_empresa = None
        return self


class UsuarioCrear(DatosCuenta):
    correo: str = Field(max_length=255)
    nombres: str = Field(min_length=2, max_length=80)
    apellidos: str = Field(min_length=2, max_length=80)
    clave: str = Field(min_length=8, max_length=64)

    @field_validator("correo")
    @classmethod
    def validar_formato_correo(cls, valor: str) -> str:
        return validar_correo(valor, verificar_dominio=settings.verificar_dominio_correo)


class UsuarioSalida(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_usuario: int
    correo: str
    nombres: str
    apellidos: str
    rol: str = Field(validation_alias="codigo_rol")
    nombre_empresa: str | None
    ruc_empresa: str | None
    fecha_creacion: datetime




ProveedorIdentidad = Literal["GOOGLE"]


class ProveedoresSalida(BaseModel):
    """Identificador público de cliente OAuth de Google; vacío = no está configurado."""

    google_client_id: str | None


class AccesoExternoEntrada(BaseModel):
    proveedor: ProveedorIdentidad
    token: str = Field(min_length=20, max_length=20_000, description="ID token (JWT) emitido por Google")


class AccesoExternoSalida(BaseModel):
    """SESION: la cuenta ya existe y se entrega el token. REGISTRO: falta elegir el tipo de cuenta."""

    estado: Literal["SESION", "REGISTRO"]
    access_token: str | None = None
    token_type: str = "bearer"
    token_registro: str | None = None
    proveedor: ProveedorIdentidad
    correo: str | None = None
    nombres: str | None = None
    apellidos: str | None = None


class RegistroExternoEntrada(DatosCuenta):
    token_registro: str = Field(min_length=20, max_length=5000)

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"


# --------------------------------------------------------------- catálogos
class OpcionCatalogo(BaseModel):
    codigo: str
    nombre: str


# --------------------------------------------------------------- contratos
class ContratoSalida(BaseModel):
    id_contrato: int
    nombre_archivo: str
    tipo_contrato: str | None
    numero_paginas: int | None
    numero_clausulas: int
    es_escaneado: bool
    estado_analisis: str
    puntaje_riesgo_global: Decimal | None
    fecha_creacion: datetime


class Coordenada(BaseModel):
    """Rectángulo de un párrafo, normalizado entre 0 y 1 respecto a la página."""

    pagina: int
    x0: float
    y0: float
    x1: float
    y1: float


class NivelRiesgoSalida(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    codigo: str
    nombre: str
    color_hex: str
    peso: int


class FundamentoSalida(BaseModel):
    """Norma del corpus citada para justificar el diagnóstico."""

    id_fragmento: int
    titulo_documento: str
    articulo_referencia: str | None
    contenido: str
    similitud: float

class EstadoContrapropuestaSalida(BaseModel):
    codigo: str
    nombre: str
    color_hex: str


class ContrapropuestaSalida(BaseModel):
    """Redacción alternativa de una cláusula riesgosa y en qué quedó la negociación."""

    id_contrapropuesta: int
    estado: EstadoContrapropuestaSalida
    texto_propuesto: str
    texto_acordado: str | None
    justificacion: str | None
    fecha_modificacion: datetime | None

class ClausulaSalida(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_clausula: int
    numero_orden: int
    titulo: str | None
    contenido: str
    numero_pagina: int
    coordenadas: list[Coordenada]
    nivel_riesgo: NivelRiesgoSalida | None = None
    categoria_riesgo: OpcionCatalogo | None = None
    explicacion: str | None = None
    fundamentos: list[FundamentoSalida] = []
    contrapropuesta: ContrapropuestaSalida | None = None


class CoberturaSalida(BaseModel):
    codigo: str
    nombre: str
    color_hex: str


class CondicionSalida(BaseModel):
    """Condición que el usuario indicó y si el contrato la recoge."""

    numero_orden: int
    descripcion: str
    cobertura: CoberturaSalida
    explicacion: str | None
    id_clausula: int | None
    numero_clausula: int | None
    titulo_clausula: str | None


class ContratoDetalle(ContratoSalida):
    resumen: str | None
    tiempo_procesamiento_ms: int | None
    fecha_analisis: datetime | None
    rol_parte: OpcionCatalogo | None
    contexto_usuario: str | None
    niveles: list[NivelRiesgoSalida]
    clausulas: list[ClausulaSalida]
    condiciones: list[CondicionSalida]


MAX_CONTEXTO = 4000


class ContextoEntrada(BaseModel):
    """Papel del usuario en el contrato y lo que dice que acordaron."""

    model_config = ConfigDict(str_strip_whitespace=True)

    rol_parte: str | None = None
    contexto_usuario: str | None = Field(default=None, max_length=MAX_CONTEXTO)

    @field_validator("rol_parte", "contexto_usuario", mode="before")
    @classmethod
    def vacio_a_nulo(cls, valor):
        return None if isinstance(valor, str) and not valor.strip() else valor

# ------------------------------------------------------------ negociación
class ContrapropuestasEntrada(BaseModel):
    """Cláusulas para las que se redacta contrapropuesta; vacío = todas las riesgosas."""

    ids_clausula: list[int] | None = Field(default=None, max_length=200)


class RespuestaContrapropuestaEntrada(BaseModel):
    """Lo que respondió la otra parte a la contrapropuesta."""

    model_config = ConfigDict(str_strip_whitespace=True)

    estado: Literal["ACEPTADA", "MODIFICADA", "RECHAZADA"]
    texto_acordado: str | None = Field(default=None, max_length=10000)


class CorreoEntrada(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    destinatario: str | None = Field(default=None, max_length=150)
    tono: Literal["FORMAL", "CORDIAL"] = "FORMAL"
    incluir_advertencias: bool = False
    incluir_condiciones: bool = True


class CorreoSalida(BaseModel):
    id_correo: int
    destinatario: str | None
    tono: OpcionCatalogo
    asunto: str
    cuerpo: str
    fecha_creacion: datetime

# ------------------------------------------------------------- fechas clave
class HitoSalida(BaseModel):
    id_hito: int
    tipo: OpcionCatalogo
    descripcion: str
    fecha_limite: date | None
    cumplido: bool
    fecha_cumplimiento: datetime | None
    id_clausula: int
    numero_clausula: int
    titulo_clausula: str | None


class HitoProximoSalida(HitoSalida):
    id_contrato: int
    nombre_contrato: str
    dias_restantes: int


class HitoEntrada(BaseModel):
    fecha_limite: date | None = None
    cumplido: bool = False


class HitosContrato(BaseModel):
    dias_alerta: int
    hitos: list[HitoSalida]

class CargaContratoSalida(BaseModel):
    contrato: ContratoSalida
    paginas_ocr: list[int]
    tiempo_ms: int

# ------------------------------------------------------- firma electrónica
class FirmaSalida(BaseModel):
    """Firma contenida en la versión final, con los datos públicos de su certificado."""

    numero_orden: int
    titular: str
    identificacion: str | None
    emisor: str
    numero_serie: str
    vigencia_hasta: datetime
    fecha_firma: datetime
    motivo: str | None
    en_plataforma: bool
    firmante: str | None
    es_integra: bool
    es_confiable: bool
    fecha_verificacion: datetime


class CambioAcordadoSalida(BaseModel):
    """Si la redacción aceptada en la negociación aparece en la versión final."""

    id_clausula: int
    numero_clausula: int
    titulo_clausula: str | None
    estado: str
    estado_nombre: str
    porcentaje: int
    resultado: Literal["INCLUIDA", "PARCIAL", "NO_ENCONTRADA"]


class DocumentoFirmaSalida(BaseModel):
    id_documento_firma: int
    numero_version: int
    nombre_archivo: str
    hash_archivo: str
    hash_vigente: str
    numero_firmas: int
    numero_firmas_requeridas: int
    estado_firma: Literal["PENDIENTE", "FIRMADO_PARCIAL", "FIRMADO_COMPLETO", "INVALIDO"]
    fecha_creacion: datetime
    ya_firme: bool
    raices_confianza: int
    firmas: list[FirmaSalida]
    cambios: list[CambioAcordadoSalida] | None

# ----------------------------------------------------------- administración
class AuditoriaSalida(BaseModel):
    id_auditoria: int
    correo_usuario: str | None
    accion: str
    accion_nombre: str
    tabla_afectada: str | None
    id_registro: int | None
    resultado: Literal["EXITO", "FALLO"]
    datos_anteriores: dict | None
    datos_nuevos: dict | None
    observacion: str | None
    direccion_ip: str | None
    fecha_evento: datetime


class AuditoriaPagina(BaseModel):
    elementos: list[AuditoriaSalida]
    total: int
    pagina: int
    tamanio: int


class ResumenAdministracion(BaseModel):
    usuarios_activos: int
    contratos: int
    eventos_hoy: int
    accesos_fallidos_hoy: int

# ------------------------------------------------- administración de usuarios
RolSistema = Literal["FREELANCER", "PYME", "ADMINISTRADOR"]


class UsuarioAdminSalida(BaseModel):
    id_usuario: int
    correo: str
    nombres: str
    apellidos: str
    rol: OpcionCatalogo
    nombre_empresa: str | None
    ruc_empresa: str | None
    estado: Literal["A", "I"]
    fecha_creacion: datetime
    fecha_ultimo_acceso: datetime | None
    acceso_google: bool
    contratos: int


class TotalesUsuarios(BaseModel):
    total: int
    activos: int
    inactivos: int
    por_rol: dict[str, int]


class UsuarioAdminPagina(BaseModel):
    elementos: list[UsuarioAdminSalida]
    total: int
    pagina: int
    tamanio: int
    totales: TotalesUsuarios


class UsuarioAdminDetalle(UsuarioAdminSalida):
    contratos_analizados: int
    contratos_firmados: int
    actividad: list[AuditoriaSalida]


class CambioEstadoUsuario(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    estado: Literal["A", "I"]
    motivo: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def exigir_motivo(self):
        if self.estado == "I" and (not self.motivo or len(self.motivo) < 5):
            raise ValueError("Indica el motivo de la desactivación (al menos 5 caracteres)")
        return self


class CambioRolUsuario(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    rol: RolSistema
    nombre_empresa: str | None = Field(default=None, max_length=150)
    ruc_empresa: str | None = None

    @field_validator("nombre_empresa", "ruc_empresa", mode="before")
    @classmethod
    def vacio_a_nulo(cls, valor):
        return None if isinstance(valor, str) and not valor.strip() else valor

    @field_validator("ruc_empresa")
    @classmethod
    def validar_ruc(cls, valor):
        if valor is not None and not re.fullmatch(r"\d{13}", valor):
            raise ValueError("El RUC debe tener 13 dígitos")
        return valor


# ------------------------------------------------- parámetros del sistema
class ParametroSalida(BaseModel):
    id_parametro: int
    codigo: str
    nombre: str
    descripcion: str | None
    valor: str
    tipo_dato: Literal["TEXTO", "ENTERO", "DECIMAL", "BOOLEANO"]
    grupo: OpcionCatalogo
    valor_minimo: float | None
    valor_maximo: float | None
    editable: bool
    fecha_modificacion: datetime | None
    modificado_por: str | None


class ParametroActualizar(BaseModel):
    valor: str = Field(min_length=1, max_length=255)


class CambioParametro(BaseModel):
    fecha_evento: datetime
    correo_usuario: str | None
    valor_anterior: str | None
    valor_nuevo: str | None
# ------------------------------------------------- corpus legal (RAG)
class DocumentoRagSalida(BaseModel):
    id_documento: int
    titulo: str
    tipo_fuente: str
    tipo_fuente_nombre: str
    referencia: str | None
    numero_fragmentos: int
    estado: str
    fecha_creacion: datetime


class FragmentoSalida(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id_fragmento: int
    numero_orden: int
    articulo_referencia: str | None
    contenido: str


class FragmentoPagina(BaseModel):
    elementos: list[FragmentoSalida]
    total: int
    pagina: int
    tamanio: int


class BusquedaEntrada(BaseModel):
    consulta: str = Field(min_length=5, max_length=2000)
    top_k: int | None = Field(default=None, ge=1, le=20)


class FragmentoEncontrado(BaseModel):
    id_fragmento: int
    id_documento: int
    titulo_documento: str
    articulo_referencia: str | None
    contenido: str
    similitud: float


class BusquedaSalida(BaseModel):
    consulta: str
    modelo: str
    tiempo_ms: int
    resultados: list[FragmentoEncontrado]



# ------------------------------------------------- estadísticas (Avance 9.3)
class ConteoCategoria(BaseModel):
    codigo: str
    nombre: str
    cantidad: int
    color: str | None = None


class PuntoSerie(BaseModel):
    inicio: date
    contratos: int
    analizados: int
    riesgo_promedio: float | None
    usuarios_nuevos: int | None = None


class NormaCitada(BaseModel):
    titulo: str
    articulo: str | None
    citas: int


class IndicadoresEstadistica(BaseModel):
    contratos: int
    analizados: int
    con_error: int
    puntaje_promedio: float | None
    clausulas: int
    clausulas_alto: int
    clausulas_medio: int
    clausulas_con_respaldo: int
    propuestas: int
    propuestas_aceptadas: int
    propuestas_rechazadas: int
    contratos_firmados: int
    hitos_pendientes: int
    hitos_vencidos: int
    tiempo_promedio_ms: float | None
    tiempo_p95_ms: float | None


class IndicadoresSistema(BaseModel):
    usuarios_nuevos: int
    usuarios_con_acceso: int
    accesos_fallidos: int
    contratos_por_rol: list[ConteoCategoria]


class Estadisticas(BaseModel):
    alcance: Literal["PROPIO", "SISTEMA"]
    desde: date
    hasta: date
    granularidad: Literal["DIA", "SEMANA", "MES"]
    indicadores: IndicadoresEstadistica
    serie: list[PuntoSerie]
    niveles_contrato: list[ConteoCategoria]
    niveles_clausula: list[ConteoCategoria]
    categorias_riesgo: list[ConteoCategoria]
    tipos_contrato: list[ConteoCategoria]
    propuestas: list[ConteoCategoria]
    cobertura_condiciones: list[ConteoCategoria]
    normas_citadas: list[NormaCitada]
    sistema: IndicadoresSistema | None = None



# ------------------------------------------------- evaluación del modelo (Avance 9.4)
NivelRiesgoCodigo = Literal["ALTO", "MEDIO", "BAJO"]


class CasoEvaluacionEntrada(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    codigo: str = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_.\-]+$")
    titulo: str | None = Field(default=None, max_length=255)
    texto: str = Field(min_length=10, max_length=8000)
    papel: Literal["PRESTADOR", "CONTRATANTE"]
    tipo_contrato: str | None = Field(default=None, max_length=40)
    nivel_esperado: NivelRiesgoCodigo
    categoria_esperada: str | None = Field(default=None, max_length=40)
    documento_esperado: str | None = Field(default=None, max_length=255)
    articulo_esperado: str | None = Field(default=None, max_length=60)
    fuente: str | None = Field(default=None, max_length=150)
    validado_por: str | None = Field(default=None, max_length=150)
    observacion: str | None = Field(default=None, max_length=2000)

    @field_validator("titulo", "tipo_contrato", "categoria_esperada", "documento_esperado", "articulo_esperado",
                     "fuente", "validado_por", "observacion", mode="before")
    @classmethod
    def vacio_a_nulo(cls, valor):
        return None if isinstance(valor, str) and not valor.strip() else valor

    @field_validator("codigo")
    @classmethod
    def codigo_mayusculas(cls, valor: str) -> str:
        return valor.upper()


class CasoEvaluacionSalida(BaseModel):
    id_caso: int
    codigo: str
    titulo: str | None
    texto: str
    papel: OpcionCatalogo
    tipo_contrato: OpcionCatalogo | None
    nivel_esperado: OpcionCatalogo
    categoria_esperada: OpcionCatalogo | None
    documento_esperado: str | None
    articulo_esperado: str | None
    fuente: str | None
    validado_por: str | None
    observacion: str | None
    fecha_creacion: datetime


class OpcionesEvaluacion(BaseModel):
    papeles: list[OpcionCatalogo]
    tipos_contrato: list[OpcionCatalogo]
    niveles: list[OpcionCatalogo]
    categorias: list[OpcionCatalogo]
    modelo_llm: str
    modelo_embedding: str
    top_k: int
    similitud_minima: float
    casos_activos: int
    documentos_corpus: int


class ImportacionCasos(BaseModel):
    creados: int
    actualizados: int


class EjecucionCrear(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    descripcion: str = Field(min_length=3, max_length=255)
    usa_rag: bool = True


class EjecucionSalida(BaseModel):
    id_ejecucion: int
    estado: OpcionCatalogo
    descripcion: str
    usa_rag: bool
    modelo_llm: str
    modelo_embedding: str
    top_k: int
    similitud_minima: float
    total_casos: int
    casos_procesados: int
    metricas: dict | None
    fecha_inicio: datetime
    fecha_fin: datetime | None
    tiempo_total_ms: int | None
    mensaje_error: str | None


class ResultadoCasoSalida(BaseModel):
    id_caso: int
    codigo: str
    titulo: str | None
    texto: str
    esperado: str
    obtenido: str | None
    acierto: bool | None
    categoria_esperada: str | None
    categoria_obtenida: str | None
    explicacion: str | None
    fragmentos: list[dict]
    citas_invalidas: int
    documento_esperado: str | None
    articulo_esperado: str | None
    recuperacion_correcta: bool | None
    tiempo_ms: int | None
    error: str | None


class EjecucionDetalle(EjecucionSalida):
    resultados: list[ResultadoCasoSalida]