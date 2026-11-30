export type Rol = "FREELANCER" | "PYME" | "ADMINISTRADOR";

export interface Usuario {
  id_usuario: number;
  correo: string;
  nombres: string;
  apellidos: string;
  rol: Rol;
  nombre_empresa: string | null;
  ruc_empresa: string | null;
  fecha_creacion: string;
}

export interface RegistroDatos {
  correo: string;
  nombres: string;
  apellidos: string;
  clave: string;
  rol: "FREELANCER" | "PYME";
  nombre_empresa: string;
  ruc_empresa: string;
}
export type ProveedorIdentidad = "GOOGLE";

export interface ProveedoresAcceso {
  google_client_id: string | null;
}

/** Respuesta de /auth/externo: sesión abierta o falta elegir el tipo de cuenta. */
export interface AccesoExterno {
  estado: "SESION" | "REGISTRO";
  access_token: string | null;
  token_registro: string | null;
  proveedor: ProveedorIdentidad;
  correo: string | null;
  nombres: string | null;
  apellidos: string | null;
}
export type EstadoAnalisis = "CARGADO" | "PROCESANDO" | "ANALIZADO" | "ERROR";

export interface Contrato {
  id_contrato: number;
  nombre_archivo: string;
  tipo_contrato: string | null;
  numero_paginas: number | null;
  numero_clausulas: number;
  es_escaneado: boolean;
  estado_analisis: EstadoAnalisis;
  puntaje_riesgo_global: string | null;
  fecha_creacion: string;
}

/** Rectángulo de un párrafo, con valores entre 0 y 1 respecto a la página. */
export interface Coordenada {
  pagina: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export type CodigoNivel = "ALTO" | "MEDIO" | "BAJO";

export interface NivelRiesgo {
  codigo: CodigoNivel;
  nombre: string;
  color_hex: string;
  peso: number;
}

/** Norma del corpus citada por el modelo para justificar el diagnóstico. */
export interface Fundamento {
  id_fragmento: number;
  titulo_documento: string;
  articulo_referencia: string | null;
  contenido: string;
  similitud: number;
}

export interface ClausulaContrato {
  id_clausula: number;
  numero_orden: number;
  titulo: string | null;
  contenido: string;
  numero_pagina: number;
  coordenadas: Coordenada[];
  nivel_riesgo: NivelRiesgo | null;
  categoria_riesgo: { codigo: string; nombre: string } | null;
  explicacion: string | null;
  fundamentos: Fundamento[];
  contrapropuesta: Contrapropuesta | null;
}


export type CodigoEstadoContrapropuesta = "GENERADA" | "ACEPTADA" | "MODIFICADA" | "RECHAZADA";

/** Redacción alternativa de una cláusula riesgosa y en qué quedó la negociación. */
export interface Contrapropuesta {
  id_contrapropuesta: number;
  estado: { codigo: CodigoEstadoContrapropuesta; nombre: string; color_hex: string };
  texto_propuesto: string;
  texto_acordado: string | null;
  justificacion: string | null;
  fecha_modificacion: string | null;
}

export type CodigoTonoCorreo = "FORMAL" | "CORDIAL";

/** Correo de negociación redactado para la otra parte. */
export interface CorreoNegociacion {
  id_correo: number;
  destinatario: string | null;
  tono: { codigo: CodigoTonoCorreo; nombre: string };
  asunto: string;
  cuerpo: string;
  fecha_creacion: string;
}

export type CodigoRolParte = "PRESTADOR" | "CONTRATANTE";
export type CodigoCobertura = "CUBIERTA" | "PARCIAL" | "CONTRADICHA" | "AUSENTE";

/** Condición que el usuario indicó y si el contrato la recoge. */
export interface Condicion {
  numero_orden: number;
  descripcion: string;
  cobertura: { codigo: CodigoCobertura; nombre: string; color_hex: string };
  explicacion: string | null;
  id_clausula: number | null;
  numero_clausula: number | null;
  titulo_clausula: string | null;
}

export interface ContratoDetalle extends Contrato {
  resumen: string | null;
  tiempo_procesamiento_ms: number | null;
  fecha_analisis: string | null;
  rol_parte: { codigo: CodigoRolParte; nombre: string } | null;
  contexto_usuario: string | null;
  niveles: NivelRiesgo[];
  clausulas: ClausulaContrato[];
  condiciones: Condicion[];
}

/** Máximo de caracteres de "Lo que acordaron" (igual que en el backend). */
export const MAX_CONTEXTO = 4000;

export interface CargaContratoRespuesta {
  contrato: Contrato;
  paginas_ocr: number[];
  tiempo_ms: number;
}

export interface OpcionCatalogo {
  codigo: string;
  nombre: string;
}

export interface EventoAuditoria {
  id_auditoria: number;
  correo_usuario: string | null;
  accion: string;
  accion_nombre: string;
  tabla_afectada: string | null;
  id_registro: number | null;
  resultado: "EXITO" | "FALLO";
  datos_anteriores: Record<string, unknown> | null;
  datos_nuevos: Record<string, unknown> | null;
  observacion: string | null;
  direccion_ip: string | null;
  fecha_evento: string;
}

export interface PaginaAuditoria {
  elementos: EventoAuditoria[];
  total: number;
  pagina: number;
  tamanio: number;
}

export interface ResumenAdministracion {
  usuarios_activos: number;
  contratos: number;
  eventos_hoy: number;
  accesos_fallidos_hoy: number;
}

// ------------------------------------------------ administración de usuarios
export interface UsuarioAdmin {
  id_usuario: number;
  correo: string;
  nombres: string;
  apellidos: string;
  rol: { codigo: Rol; nombre: string };
  nombre_empresa: string | null;
  ruc_empresa: string | null;
  estado: "A" | "I";
  fecha_creacion: string;
  fecha_ultimo_acceso: string | null;
  acceso_google: boolean;
  contratos: number;
}

export interface PaginaUsuarios {
  elementos: UsuarioAdmin[];
  total: number;
  pagina: number;
  tamanio: number;
  totales: {
    total: number;
    activos: number;
    inactivos: number;
    por_rol: Partial<Record<Rol, number>>;
  };
}

export interface UsuarioAdminDetalle extends UsuarioAdmin {
  contratos_analizados: number;
  contratos_firmados: number;
  actividad: EventoAuditoria[];
}

// ------------------------------------------------ parámetros del sistema
export type TipoDatoParametro = "TEXTO" | "ENTERO" | "DECIMAL" | "BOOLEANO";

export interface Parametro {
  id_parametro: number;
  codigo: string;
  nombre: string;
  descripcion: string | null;
  valor: string;
  tipo_dato: TipoDatoParametro;
  grupo: OpcionCatalogo;
  valor_minimo: number | null;
  valor_maximo: number | null;
  editable: boolean;
  fecha_modificacion: string | null;
  modificado_por: string | null;
}

export interface CambioParametro {
  fecha_evento: string;
  correo_usuario: string | null;
  valor_anterior: string | null;
  valor_nuevo: string | null;
}
// ------------------------------------------------ corpus legal (RAG)
export interface DocumentoRag {
  id_documento: number;
  titulo: string;
  tipo_fuente: string;
  tipo_fuente_nombre: string;
  referencia: string | null;
  numero_fragmentos: number;
  estado: "A" | "I";
  fecha_creacion: string;
}

export interface FragmentoRag {
  id_fragmento: number;
  numero_orden: number;
  articulo_referencia: string | null;
  contenido: string;
}

export interface PaginaFragmentos {
  elementos: FragmentoRag[];
  total: number;
  pagina: number;
  tamanio: number;
}

export interface FragmentoEncontrado {
  id_fragmento: number;
  id_documento: number;
  titulo_documento: string;
  articulo_referencia: string | null;
  contenido: string;
  similitud: number;
}

export interface ResultadoBusqueda {
  consulta: string;
  modelo: string;
  tiempo_ms: number;
  resultados: FragmentoEncontrado[];
}


// ------------------------------------------------------- firma electrónica
export type EstadoFirma = "PENDIENTE" | "FIRMADO_PARCIAL" | "FIRMADO_COMPLETO" | "INVALIDO";

/** Firma contenida en la versión final, con los datos públicos de su certificado. */
export interface FirmaDocumento {
  numero_orden: number;
  titular: string;
  identificacion: string | null;
  emisor: string;
  numero_serie: string;
  vigencia_hasta: string;
  fecha_firma: string;
  motivo: string | null;
  en_plataforma: boolean;
  firmante: string | null;
  es_integra: boolean;
  es_confiable: boolean;
  fecha_verificacion: string;
}

/** Si la redacción aceptada en la negociación aparece en la versión final. */
export interface CambioAcordado {
  id_clausula: number;
  numero_clausula: number;
  titulo_clausula: string | null;
  estado: string;
  estado_nombre: string;
  porcentaje: number;
  resultado: "INCLUIDA" | "PARCIAL" | "NO_ENCONTRADA";
}

/** Versión final negociada que se firma electrónicamente. */
export interface DocumentoFirma {
  id_documento_firma: number;
  numero_version: number;
  nombre_archivo: string;
  hash_archivo: string;
  hash_vigente: string;
  numero_firmas: number;
  numero_firmas_requeridas: number;
  estado_firma: EstadoFirma;
  fecha_creacion: string;
  ya_firme: boolean;
  raices_confianza: number;
  firmas: FirmaDocumento[];
  cambios: CambioAcordado[] | null;
}

// ------------------------------------------------------------ fechas clave
export type CodigoTipoHito = "PAGO" | "ENTREGA" | "VENCIMIENTO" | "RENOVACION" | "OBLIGACION";

/** Fecha u obligación crítica extraída de una cláusula. */
export interface Hito {
  id_hito: number;
  tipo: { codigo: CodigoTipoHito; nombre: string };
  descripcion: string;
  fecha_limite: string | null; // AAAA-MM-DD
  cumplido: boolean;
  fecha_cumplimiento: string | null;
  id_clausula: number;
  numero_clausula: number;
  titulo_clausula: string | null;
}

export interface HitoProximo extends Hito {
  id_contrato: number;
  nombre_contrato: string;
  dias_restantes: number;
}

export interface HitosContrato {
  dias_alerta: number;
  hitos: Hito[];
}


// ------------------------------------------------ estadísticas (Avance 9.3)
export interface ConteoCategoria {
  codigo: string;
  nombre: string;
  cantidad: number;
  color: string | null;
}

export interface PuntoSerie {
  inicio: string;
  contratos: number;
  analizados: number;
  riesgo_promedio: number | null;
  usuarios_nuevos: number | null;
}

export interface NormaCitada {
  titulo: string;
  articulo: string | null;
  citas: number;
}

export interface Estadisticas {
  alcance: "PROPIO" | "SISTEMA";
  desde: string;
  hasta: string;
  granularidad: "DIA" | "SEMANA" | "MES";
  indicadores: {
    contratos: number;
    analizados: number;
    con_error: number;
    puntaje_promedio: number | null;
    clausulas: number;
    clausulas_alto: number;
    clausulas_medio: number;
    clausulas_con_respaldo: number;
    propuestas: number;
    propuestas_aceptadas: number;
    propuestas_rechazadas: number;
    contratos_firmados: number;
    hitos_pendientes: number;
    hitos_vencidos: number;
    tiempo_promedio_ms: number | null;
    tiempo_p95_ms: number | null;
  };
  serie: PuntoSerie[];
  niveles_contrato: ConteoCategoria[];
  niveles_clausula: ConteoCategoria[];
  categorias_riesgo: ConteoCategoria[];
  tipos_contrato: ConteoCategoria[];
  propuestas: ConteoCategoria[];
  cobertura_condiciones: ConteoCategoria[];
  normas_citadas: NormaCitada[];
  sistema: {
    usuarios_nuevos: number;
    usuarios_con_acceso: number;
    accesos_fallidos: number;
    contratos_por_rol: ConteoCategoria[];
  } | null;
}

// ------------------------------------------------ evaluación del modelo (Avance 9.4)
export type NivelCodigo = "ALTO" | "MEDIO" | "BAJO";

export interface CasoEvaluacion {
  id_caso: number;
  codigo: string;
  titulo: string | null;
  texto: string;
  papel: OpcionCatalogo;
  tipo_contrato: OpcionCatalogo | null;
  nivel_esperado: OpcionCatalogo;
  categoria_esperada: OpcionCatalogo | null;
  documento_esperado: string | null;
  articulo_esperado: string | null;
  fuente: string | null;
  validado_por: string | null;
  observacion: string | null;
  fecha_creacion: string;
}

export interface OpcionesEvaluacion {
  papeles: OpcionCatalogo[];
  tipos_contrato: OpcionCatalogo[];
  niveles: OpcionCatalogo[];
  categorias: OpcionCatalogo[];
  modelo_llm: string;
  modelo_embedding: string;
  top_k: number;
  similitud_minima: number;
  casos_activos: number;
  documentos_corpus: number;
}

export interface MetricaNivel {
  precision: number | null;
  recall: number | null;
  f1: number | null;
  soporte: number;
}

export interface MetricasEvaluacion {
  casos: number;
  evaluados: number;
  con_error: number;
  exactitud: number | null;
  f1_macro: number | null;
  kappa: number | null;
  por_nivel: Record<NivelCodigo, MetricaNivel>;
  matriz: Record<NivelCodigo, Record<NivelCodigo, number>>;
  deteccion: { precision: number | null; recall: number | null; f1: number | null; falsos_negativos: number; falsos_positivos: number };
  categoria: { evaluados: number; aciertos: number; exactitud: number | null };
  rag: {
    con_contexto: number | null;
    con_citas: number | null;
    citas_invalidas: number;
    recuperacion: { evaluados: number; aciertos: number; tasa: number | null };
  };
  tiempo: { promedio_ms: number | null; p95_ms: number | null };
}

export interface EjecucionEvaluacion {
  id_ejecucion: number;
  estado: OpcionCatalogo;
  descripcion: string;
  usa_rag: boolean;
  modelo_llm: string;
  modelo_embedding: string;
  top_k: number;
  similitud_minima: number;
  total_casos: number;
  casos_procesados: number;
  metricas: MetricasEvaluacion | null;
  fecha_inicio: string;
  fecha_fin: string | null;
  tiempo_total_ms: number | null;
  mensaje_error: string | null;
}

export interface FragmentoEvaluado {
  documento: string;
  articulo: string | null;
  similitud: number;
  citado: boolean;
}

export interface ResultadoCaso {
  id_caso: number;
  codigo: string;
  titulo: string | null;
  texto: string;
  esperado: NivelCodigo;
  obtenido: NivelCodigo | null;
  acierto: boolean | null;
  categoria_esperada: string | null;
  categoria_obtenida: string | null;
  explicacion: string | null;
  fragmentos: FragmentoEvaluado[];
  citas_invalidas: number;
  documento_esperado: string | null;
  articulo_esperado: string | null;
  recuperacion_correcta: boolean | null;
  tiempo_ms: number | null;
  error: string | null;
}

export interface EjecucionDetalle extends EjecucionEvaluacion {
  resultados: ResultadoCaso[];
}