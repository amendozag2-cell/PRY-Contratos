import { Fragment, useCallback, useEffect, useState, type ReactNode } from "react";
import { EncabezadoPagina } from "../components/Layout";
import { api, getErrorMessage } from "../api/client";
import ModalConfirmacion from "../components/ModalConfirmacion";
import CasosEvaluacion, { InsigniaNivel, NOMBRE_NIVEL, descargar } from "../components/CasosEvaluacion";
import { IconoChip, IconoDescargar, IconoRayo } from "../components/Iconos";
import type {
  EjecucionDetalle, EjecucionEvaluacion, MetricasEvaluacion, NivelCodigo, OpcionesEvaluacion, ResultadoCaso,
} from "../types";

const NIVELES: NivelCodigo[] = ["ALTO", "MEDIO", "BAJO"];

function pct(v: number | null | undefined, decimales = 1) {
  return v === null || v === undefined ? "—" : `${(v * 100).toLocaleString("es-EC", { maximumFractionDigits: decimales })} %`;
}
function num(v: number | null | undefined, decimales = 2) {
  return v === null || v === undefined ? "—" : v.toLocaleString("es-EC", { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
}
function segundos(ms: number | null | undefined) {
  return ms === null || ms === undefined ? "—" : `${(ms / 1000).toLocaleString("es-EC", { maximumFractionDigits: 1 })} s`;
}

/** Interpretación del kappa de Cohen (escala de Landis y Koch). */
function interpretarKappa(k: number | null) {
  if (k === null) return "Sin datos";
  if (k < 0) return "Peor que el azar";
  if (k <= 0.2) return "Acuerdo leve";
  if (k <= 0.4) return "Acuerdo aceptable";
  if (k <= 0.6) return "Acuerdo moderado";
  if (k <= 0.8) return "Acuerdo considerable";
  return "Acuerdo casi perfecto";
}

/** Diferencia frente a la evaluación de comparación: ▲ mejora, ▼ empeora. */
function Delta({ actual, otra, inverso = false, formato = pct }: {
  actual: number | null | undefined;
  otra: number | null | undefined;
  inverso?: boolean;
  formato?: (v: number) => string;
}) {
  if (actual === null || actual === undefined || otra === null || otra === undefined) return null;
  const diferencia = actual - otra;
  if (Math.abs(diferencia) < 0.0005) return <span className="text-xs text-slate-500">= igual</span>;
  const mejora = inverso ? diferencia < 0 : diferencia > 0;
  return (
    <span className={`text-xs font-medium ${mejora ? "text-emerald-700" : "text-red-700"}`}>
      {diferencia > 0 ? "▲ +" : "▼ "}{formato(diferencia)}
    </span>
  );
}

function Indicador({ etiqueta, valor, detalle, delta }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; delta?: ReactNode }) {
  return (
    <div className="card p-4">
      <p className="kicker">{etiqueta}</p>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{valor}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">{detalle}{delta}</div>
    </div>
  );
}

function InsigniaEstado({ ejecucion }: { ejecucion: EjecucionEvaluacion }) {
  const codigo = ejecucion.estado.codigo;
  const estilo = codigo === "COMPLETADA" ? "bg-green-100 text-green-800"
    : codigo === "ERROR" ? "bg-red-100 text-red-800" : "bg-blue-100 text-blue-800";
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${estilo}`}>{ejecucion.estado.nombre}</span>;
}

function InsigniaRag({ usaRag }: { usaRag: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${usaRag ? "bg-purple-100 text-purple-800" : "bg-slate-200 text-slate-700"}`}>
      {usaRag ? "Con RAG" : "Sin RAG"}
    </span>
  );
}

// ------------------------------------------------------------------ matriz de confusión
function MatrizConfusion({ metricas }: { metricas: MetricasEvaluacion }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[22rem] border-separate border-spacing-1 text-sm">
        <thead>
          <tr>
            <th className="p-1 text-left text-xs font-normal text-slate-500">Esperado ↓ / Modelo →</th>
            {NIVELES.map((n) => <th key={n} className="p-1 text-center text-xs font-semibold text-slate-600">{NOMBRE_NIVEL[n]}</th>)}
            <th className="p-1 text-center text-xs font-normal text-slate-500">Total</th>
          </tr>
        </thead>
        <tbody>
          {NIVELES.map((esperado) => {
            const fila = metricas.matriz[esperado];
            const total = NIVELES.reduce((s, o) => s + fila[o], 0);
            return (
              <tr key={esperado}>
                <th className="p-1 text-left text-xs font-semibold text-slate-600">{NOMBRE_NIVEL[esperado]}</th>
                {NIVELES.map((obtenido) => {
                  const valor = fila[obtenido];
                  const proporcion = total ? valor / total : 0;
                  const diagonal = esperado === obtenido;
                  return (
                    <td key={obtenido} title={`Esperado ${NOMBRE_NIVEL[esperado]}, modelo ${NOMBRE_NIVEL[obtenido]}: ${valor} (${Math.round(proporcion * 100)} %)`}
                      className={`h-14 rounded-lg text-center tabular-nums ${diagonal ? "ring-2 ring-blue-500/50" : ""}`}
                      style={{ backgroundColor: `rgb(59 130 246 / ${0.08 + proporcion * 0.72})` }}>
                      <span className={`block text-base font-semibold ${proporcion > 0.55 ? "text-white" : "text-slate-900"}`}>{valor}</span>
                      <span className={`block text-[11px] ${proporcion > 0.55 ? "text-white/85" : "text-slate-500"}`}>{Math.round(proporcion * 100)} %</span>
                    </td>
                  );
                })}
                <td className="text-center text-xs text-slate-500 tabular-nums">{total}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">La diagonal (con borde) son los aciertos. Un caso de riesgo alto que el modelo marca como bajo es el error más grave.</p>
    </div>
  );
}

// ------------------------------------------------------------------ métricas por nivel
function TablaPorNivel({ metricas, otra }: { metricas: MetricasEvaluacion; otra: MetricasEvaluacion | null }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="text-xs text-slate-500">
          <th className="py-1.5 text-left font-medium">Nivel</th>
          <th className="py-1.5 text-right font-medium">Precisión</th>
          <th className="py-1.5 text-right font-medium">Exhaustividad</th>
          <th className="py-1.5 text-right font-medium">F1</th>
          <th className="py-1.5 text-right font-medium">Casos</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {NIVELES.map((n) => {
          const m = metricas.por_nivel[n];
          return (
            <tr key={n}>
              <td className="py-2"><InsigniaNivel nivel={n} /></td>
              {(["precision", "recall", "f1"] as const).map((k) => (
                <td key={k} className="py-2 text-right tabular-nums">
                  <span className="block text-slate-900">{pct(m[k])}</span>
                  {otra && <Delta actual={m[k]} otra={otra.por_nivel[n][k]} />}
                </td>
              ))}
              <td className="py-2 text-right text-slate-500 tabular-nums">{m.soporte}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// ------------------------------------------------------------------ resultados por caso
function TablaResultados({ resultados, usaRag }: { resultados: ResultadoCaso[]; usaRag: boolean }) {
  const [filtro, setFiltro] = useState<"TODOS" | "FALLOS" | "GRAVES">("TODOS");
  const [abierto, setAbierto] = useState<number | null>(null);
  const graves = (r: ResultadoCaso) => r.esperado === "ALTO" && r.obtenido === "BAJO";
  const visibles = resultados.filter((r) =>
    filtro === "TODOS" ? true : filtro === "GRAVES" ? graves(r) : r.acierto !== true);

  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
        <h2 className="font-semibold text-slate-900">Resultado por caso</h2>
        <div className="flex rounded-lg border border-slate-300 p-0.5 text-sm" role="group" aria-label="Filtrar resultados">
          {([["TODOS", `Todos (${resultados.length})`], ["FALLOS", `Fallos (${resultados.filter((r) => r.acierto !== true).length})`],
            ["GRAVES", `Alto → Bajo (${resultados.filter(graves).length})`]] as const).map(([v, t]) => (
            <button key={v} onClick={() => setFiltro(v)}
              className={`rounded-md px-3 py-1 ${filtro === v ? "bg-blue-600 font-medium text-white" : "text-slate-600 hover:bg-slate-100"}`}>{t}</button>
          ))}
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-2">Código</th>
              <th className="px-3 py-2">Esperado</th>
              <th className="px-3 py-2">Modelo</th>
              <th className="px-3 py-2">Resultado</th>
              <th className="hidden px-3 py-2 lg:table-cell">Categoría (esperada → modelo)</th>
              {usaRag && <th className="hidden px-3 py-2 md:table-cell">Normas</th>}
              <th className="hidden px-3 py-2 text-right sm:table-cell">Tiempo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibles.length === 0 && <tr><td colSpan={7} className="p-8 text-center text-slate-500">No hay casos con este filtro.</td></tr>}
            {visibles.map((r) => (
              <Fragment key={r.id_caso}>
                <tr onClick={() => setAbierto(abierto === r.id_caso ? null : r.id_caso)}
                  className={`cursor-pointer hover:bg-slate-50/80 ${graves(r) ? "bg-red-50/60" : ""}`}>
                  <td className="px-4 py-2.5 font-mono text-xs">{r.codigo}</td>
                  <td className="px-3 py-2.5"><InsigniaNivel nivel={r.esperado} /></td>
                  <td className="px-3 py-2.5"><InsigniaNivel nivel={r.obtenido} /></td>
                  <td className="px-3 py-2.5">
                    {r.acierto === null ? <span className="text-xs text-red-700">Error</span>
                      : r.acierto ? <span className="text-xs font-medium text-emerald-700">✓ Acierto</span>
                        : <span className="text-xs font-medium text-red-700">✗ Fallo</span>}
                  </td>
                  <td className="hidden px-3 py-2.5 text-xs text-slate-600 lg:table-cell">
                    {r.categoria_esperada ?? "—"} → {r.categoria_obtenida ?? "—"}
                  </td>
                  {usaRag && (
                    <td className="hidden px-3 py-2.5 text-xs text-slate-600 md:table-cell">
                      {r.fragmentos.filter((f) => f.citado).length} citadas de {r.fragmentos.length}
                      {r.recuperacion_correcta === true && <span className="ml-1 text-emerald-700">· norma esperada ✓</span>}
                      {r.recuperacion_correcta === false && <span className="ml-1 text-red-700">· norma esperada ✗</span>}
                      {r.citas_invalidas > 0 && <span className="ml-1 text-red-700">· {r.citas_invalidas} inventada(s)</span>}
                    </td>
                  )}
                  <td className="hidden px-3 py-2.5 text-right text-xs text-slate-500 tabular-nums sm:table-cell">{segundos(r.tiempo_ms)}</td>
                </tr>
                {abierto === r.id_caso && (
                  <tr className="bg-slate-50/60">
                    <td colSpan={7} className="px-5 py-4">
                      <div className="grid gap-4 lg:grid-cols-2">
                        <div>
                          <p className="kicker mb-1">Cláusula</p>
                          {r.titulo && <p className="font-medium text-slate-800">{r.titulo}</p>}
                          <p className="text-sm whitespace-pre-line text-slate-700">{r.texto}</p>
                        </div>
                        <div className="space-y-3">
                          <div>
                            <p className="kicker mb-1">Explicación del modelo</p>
                            <p className="text-sm text-slate-700">{r.explicacion ?? "—"}</p>
                            {r.error && <p className="mt-1 text-sm text-red-700">{r.error}</p>}
                          </div>
                          {usaRag && (
                            <div>
                              <p className="kicker mb-1">Normas recuperadas</p>
                              {r.fragmentos.length === 0 ? <p className="text-sm text-slate-500">Ninguna superó la similitud mínima.</p> : (
                                <ul className="space-y-1 text-sm">
                                  {r.fragmentos.map((f, i) => (
                                    <li key={i} className="flex items-center gap-2">
                                      <span className={`rounded px-1.5 text-[11px] font-medium ${f.citado ? "bg-blue-100 text-blue-800" : "bg-slate-200 text-slate-600"}`}>
                                        {f.citado ? "Citada" : "No citada"}
                                      </span>
                                      <span className="min-w-0 flex-1 truncate text-slate-700">{f.documento}{f.articulo && `, ${f.articulo}`}</span>
                                      <span className="text-xs text-slate-500 tabular-nums">{num(f.similitud, 3)}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {(r.documento_esperado || r.articulo_esperado) && (
                                <p className="mt-1 text-xs text-slate-500">
                                  Norma esperada: {[r.documento_esperado, r.articulo_esperado].filter(Boolean).join(", ")}
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ modal de nueva evaluación
function ModalNuevaEvaluacion({ opciones, onCreada, onCerrar }: {
  opciones: OpcionesEvaluacion;
  onCreada: (e: EjecucionEvaluacion) => void;
  onCerrar: () => void;
}) {
  const [usaRag, setUsaRag] = useState(opciones.documentos_corpus > 0);
  const [descripcion, setDescripcion] = useState("");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const texto = descripcion.trim() || `${usaRag ? "Con RAG" : "Sin RAG"} · ${opciones.modelo_llm} · ${opciones.casos_activos} casos`;

  async function iniciar() {
    setEnviando(true);
    setError("");
    try {
      const { data } = await api.post<EjecucionEvaluacion>("/admin/evaluacion/ejecuciones", { descripcion: texto, usa_rag: usaRag });
      onCreada(data);
    } catch (e) {
      setError(getErrorMessage(e));
      setEnviando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !enviando) onCerrar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="nueva-eval" className="aparecer w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="nueva-eval" className="text-lg font-semibold text-slate-900">Nueva evaluación</h2>
        <p className="mt-1 text-sm text-slate-500">El modelo clasificará los {opciones.casos_activos} casos de prueba y se compararán sus respuestas con las etiquetas.</p>

        <fieldset className="mt-4 grid gap-2 sm:grid-cols-2">
          <legend className="etiqueta">Modo</legend>
          {([[true, "Con RAG", "El modelo recibe las normas del corpus, como en el análisis real."],
            [false, "Sin RAG", "El modelo decide solo con su conocimiento general. Sirve como línea base."]] as const).map(([valor, titulo, detalle]) => (
            <label key={titulo}
              className={`cursor-pointer rounded-xl border p-3 text-sm ${usaRag === valor ? "border-blue-500 bg-blue-50" : "border-slate-300 hover:bg-slate-50"} ${
                valor && opciones.documentos_corpus === 0 ? "pointer-events-none opacity-50" : ""}`}>
              <input type="radio" name="modo" className="sr-only" checked={usaRag === valor} onChange={() => setUsaRag(valor)} />
              <span className="block font-medium text-slate-800">{titulo}</span>
              <span className="block text-xs text-slate-500">{detalle}</span>
            </label>
          ))}
        </fieldset>
        {opciones.documentos_corpus === 0 && <p className="mt-2 text-xs text-amber-700">El corpus legal está vacío: solo se puede evaluar sin RAG.</p>}

        <label className="mt-4 block text-sm">
          <span className="etiqueta">Descripción</span>
          <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={255} placeholder={texto} className="campo" />
        </label>

        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <dt className="text-slate-500">Modelo de lenguaje</dt><dd className="font-mono text-slate-800">{opciones.modelo_llm}</dd>
          {usaRag && <><dt className="text-slate-500">Embeddings</dt><dd className="font-mono text-slate-800">{opciones.modelo_embedding}</dd></>}
          {usaRag && <><dt className="text-slate-500">Normas por cláusula</dt><dd className="text-slate-800">hasta {opciones.top_k} (similitud ≥ {num(opciones.similitud_minima)})</dd></>}
          <dt className="text-slate-500">Llamadas a OpenAI</dt><dd className="text-slate-800">≈ {opciones.casos_activos + (usaRag ? 1 : 0)}</dd>
        </dl>
        <p className="mt-2 text-xs text-slate-500">Se consume saldo de tu cuenta de OpenAI. Puedes cerrar esta ventana: la evaluación sigue en el servidor.</p>

        {error && <p className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onCerrar} disabled={enviando} className="btn-secundario">Cancelar</button>
          <button onClick={iniciar} disabled={enviando || opciones.casos_activos === 0} className="btn-primario">
            <IconoRayo tamano={16} /> {enviando ? "Iniciando..." : "Iniciar evaluación"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ detalle de una ejecución
function DetalleEjecucion({ detalle, ejecuciones, onEliminada }: {
  detalle: EjecucionDetalle;
  ejecuciones: EjecucionEvaluacion[];
  onEliminada: () => void;
}) {
  const comparables = ejecuciones.filter((e) => e.id_ejecucion !== detalle.id_ejecucion && e.metricas);
  const [idComparar, setIdComparar] = useState<number | "">("");
  const [eliminar, setEliminar] = useState(false);
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState("");

  // Por defecto se compara con la última evaluación del modo contrario (con RAG frente a sin RAG)
  useEffect(() => {
    const opuesta = comparables.find((e) => e.usa_rag !== detalle.usa_rag);
    setIdComparar(opuesta ? opuesta.id_ejecucion : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detalle.id_ejecucion]);

  const m = detalle.metricas;
  const otra = comparables.find((e) => e.id_ejecucion === idComparar)?.metricas ?? null;
  const enCurso = detalle.estado.codigo === "EN_CURSO";
  const avance = detalle.total_casos ? Math.round((detalle.casos_procesados / detalle.total_casos) * 100) : 0;

  async function borrar() {
    setProcesando(true);
    try {
      await api.delete(`/admin/evaluacion/ejecuciones/${detalle.id_ejecucion}`);
      onEliminada();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(false);
      setEliminar(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-slate-900">#{detalle.id_ejecucion} · {detalle.descripcion}</h2>
            <InsigniaRag usaRag={detalle.usa_rag} />
            <InsigniaEstado ejecucion={detalle} />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            <span className="font-mono">{detalle.modelo_llm}</span>
            {detalle.usa_rag && <> · <span className="font-mono">{detalle.modelo_embedding}</span> · top {detalle.top_k} · similitud ≥ {num(detalle.similitud_minima)}</>}
            {" · "}{new Date(detalle.fecha_inicio).toLocaleString("es-EC")}
            {detalle.tiempo_total_ms !== null && ` · duró ${segundos(detalle.tiempo_total_ms)}`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {m && comparables.length > 0 && (
            <label className="flex items-center gap-2 text-sm text-slate-600">
              Comparar con
              <select value={idComparar} onChange={(e) => setIdComparar(e.target.value ? Number(e.target.value) : "")} className="campo w-auto py-1.5">
                <option value="">Ninguna</option>
                {comparables.map((e) => <option key={e.id_ejecucion} value={e.id_ejecucion}>#{e.id_ejecucion} · {e.usa_rag ? "con" : "sin"} RAG · {e.descripcion.slice(0, 40)}</option>)}
              </select>
            </label>
          )}
          {m && (
            <button onClick={() => descargar(`/admin/evaluacion/ejecuciones/${detalle.id_ejecucion}/csv`,
              `evaluacion_${detalle.id_ejecucion}.csv`).catch((e) => setError(getErrorMessage(e)))} className="btn-secundario">
              <IconoDescargar tamano={16} /> CSV
            </button>
          )}
          {!enCurso && <button onClick={() => setEliminar(true)} className="btn-fantasma text-red-700">Eliminar</button>}
        </div>
      </div>

      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {enCurso && (
        <div className="card p-5">
          <div className="mb-2 flex justify-between text-sm">
            <span className="font-medium text-slate-800">Evaluando casos...</span>
            <span className="text-slate-500 tabular-nums">{detalle.casos_procesados} de {detalle.total_casos}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-2 rounded-full bg-blue-500 transition-[width] duration-700" style={{ width: `${Math.max(3, avance)}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-500">Puedes salir de esta página: la evaluación sigue en el servidor.</p>
        </div>
      )}
      {detalle.estado.codigo === "ERROR" && (
        <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <strong>La evaluación no terminó:</strong> {detalle.mensaje_error}
        </p>
      )}

      {m && (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="Métricas principales">
            <Indicador etiqueta="Exactitud" valor={pct(m.exactitud)} detalle={`${m.evaluados} casos${m.con_error ? ` · ${m.con_error} con error` : ""}`}
              delta={otra && <Delta actual={m.exactitud} otra={otra.exactitud} />} />
            <Indicador etiqueta="F1 macro" valor={pct(m.f1_macro)} detalle="Promedio de los tres niveles"
              delta={otra && <Delta actual={m.f1_macro} otra={otra.f1_macro} />} />
            <Indicador etiqueta="Kappa de Cohen" valor={num(m.kappa)} detalle={interpretarKappa(m.kappa)}
              delta={otra && <Delta actual={m.kappa} otra={otra.kappa} formato={(v) => num(v)} />} />
            <Indicador etiqueta="Detección de riesgo" valor={pct(m.deteccion.recall)}
              detalle={`${m.deteccion.falsos_negativos} cláusulas riesgosas pasaron como bajas`}
              delta={otra && <Delta actual={m.deteccion.recall} otra={otra.deteccion.recall} />} />
            <Indicador etiqueta="Categoría correcta" valor={pct(m.categoria.exactitud)}
              detalle={`${m.categoria.aciertos} de ${m.categoria.evaluados} con categoría`}
              delta={otra && <Delta actual={m.categoria.exactitud} otra={otra.categoria.exactitud} />} />
            <Indicador etiqueta="Tiempo por cláusula" valor={segundos(m.tiempo.promedio_ms)} detalle={`P95: ${segundos(m.tiempo.p95_ms)}`}
              delta={otra && <Delta actual={m.tiempo.promedio_ms} otra={otra.tiempo.promedio_ms} inverso formato={(v) => segundos(v)} />} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card p-5">
              <h3 className="mb-3 font-semibold text-slate-900">Matriz de confusión</h3>
              <MatrizConfusion metricas={m} />
            </section>
            <section className="card p-5">
              <h3 className="mb-1 font-semibold text-slate-900">Métricas por nivel</h3>
              <p className="mb-3 text-xs text-slate-500">
                Precisión: de lo que el modelo marcó en ese nivel, cuánto era correcto. Exhaustividad: de los casos de ese nivel, cuántos encontró.
              </p>
              <TablaPorNivel metricas={m} otra={otra} />
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-200 pt-3 text-center text-sm">
                <div><p className="text-xs text-slate-500">Detección · precisión</p><p className="font-semibold tabular-nums">{pct(m.deteccion.precision)}</p></div>
                <div><p className="text-xs text-slate-500">Detección · exhaustividad</p><p className="font-semibold tabular-nums">{pct(m.deteccion.recall)}</p></div>
                <div><p className="text-xs text-slate-500">Detección · F1</p><p className="font-semibold tabular-nums">{pct(m.deteccion.f1)}</p></div>
              </div>
            </section>
          </div>

          {detalle.usa_rag && (
            <section className="card p-5">
              <h3 className="mb-3 font-semibold text-slate-900">Recuperación y citas (RAG)</h3>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-500">Casos con normas recuperadas</p>
                  <p className="text-xl font-semibold tabular-nums">{pct(m.rag.con_contexto)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Casos con al menos una cita</p>
                  <p className="text-xl font-semibold tabular-nums">{pct(m.rag.con_citas)}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Norma esperada recuperada</p>
                  <p className="text-xl font-semibold tabular-nums">{pct(m.rag.recuperacion.tasa)}</p>
                  <p className="text-xs text-slate-500">{m.rag.recuperacion.aciertos} de {m.rag.recuperacion.evaluados} casos con norma indicada</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Citas inventadas</p>
                  <p className={`text-xl font-semibold tabular-nums ${m.rag.citas_invalidas ? "text-red-700" : "text-emerald-700"}`}>{m.rag.citas_invalidas}</p>
                  <p className="text-xs text-slate-500">Números de norma que no se le enviaron</p>
                </div>
              </div>
            </section>
          )}

          <TablaResultados resultados={detalle.resultados} usaRag={detalle.usa_rag} />
        </>
      )}

      <ModalConfirmacion abierto={eliminar} titulo="Eliminar evaluación" tono="peligro" procesando={procesando}
        mensaje="La evaluación dejará de aparecer en la lista (por ejemplo, una corrida de prueba). Queda registrada en la auditoría."
        textoConfirmar="Eliminar" onConfirmar={borrar} onCancelar={() => setEliminar(false)} />
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function AdminEvaluacionPage() {
  const [pestana, setPestana] = useState<"resultados" | "casos">("resultados");
  const [opciones, setOpciones] = useState<OpcionesEvaluacion | null>(null);
  const [ejecuciones, setEjecuciones] = useState<EjecucionEvaluacion[]>([]);
  const [seleccionada, setSeleccionada] = useState<number | null>(null);
  const [detalle, setDetalle] = useState<EjecucionDetalle | null>(null);
  const [nueva, setNueva] = useState(false);
  const [error, setError] = useState("");

  const cargarOpciones = useCallback(() => {
    api.get<OpcionesEvaluacion>("/admin/evaluacion/opciones").then((r) => setOpciones(r.data)).catch((e) => setError(getErrorMessage(e)));
  }, []);
  const cargarEjecuciones = useCallback(() => {
    api.get<EjecucionEvaluacion[]>("/admin/evaluacion/ejecuciones")
      .then((r) => {
        setEjecuciones(r.data);
        setSeleccionada((actual) => actual ?? r.data[0]?.id_ejecucion ?? null);
      })
      .catch((e) => setError(getErrorMessage(e)));
  }, []);

  useEffect(() => {
    cargarOpciones();
    cargarEjecuciones();
  }, [cargarOpciones, cargarEjecuciones]);

  // Detalle de la seleccionada; mientras está en curso se consulta cada 2 segundos
  useEffect(() => {
    if (seleccionada === null) {
      setDetalle(null);
      return;
    }
    let activo = true;
    let temporizador: ReturnType<typeof setTimeout>;
    function consultar() {
      api.get<EjecucionDetalle>(`/admin/evaluacion/ejecuciones/${seleccionada}`)
        .then((r) => {
          if (!activo) return;
          setDetalle(r.data);
          if (r.data.estado.codigo === "EN_CURSO") temporizador = setTimeout(consultar, 2000);
          else cargarEjecuciones();
        })
        .catch((e) => activo && setError(getErrorMessage(e)));
    }
    consultar();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, [seleccionada, cargarEjecuciones]);

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Administración" }, { texto: "Evaluación del modelo" }]}
        titulo="Evaluación del modelo"
        descripcion="Mide qué tan bien clasifica el riesgo el sistema frente a un conjunto de cláusulas etiquetadas a mano."
        acciones={opciones && (
          <button onClick={() => setNueva(true)} disabled={opciones.casos_activos === 0} className="btn-primario"
            title={opciones.casos_activos === 0 ? "Primero agrega casos de prueba" : undefined}>
            <IconoRayo tamano={16} /> Nueva evaluación
          </button>
        )}
      />

      <div className="space-y-6 px-6 py-6">
        <div className="flex gap-1 border-b border-slate-200" role="tablist">
          {([["resultados", `Resultados (${ejecuciones.length})`], ["casos", `Casos de prueba (${opciones?.casos_activos ?? 0})`]] as const).map(([v, t]) => (
            <button key={v} role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)}
              className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${pestana === v ? "border-blue-500 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
              {t}
            </button>
          ))}
        </div>

        {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {pestana === "casos" && opciones && <CasosEvaluacion opciones={opciones} onCambio={cargarOpciones} />}

        {pestana === "resultados" && (
          ejecuciones.length === 0 ? (
            <div className="card p-10 text-center">
              <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400"><IconoChip /></span>
              <p className="font-medium text-slate-800">Todavía no hay evaluaciones</p>
              <ol className="mx-auto mt-3 max-w-md space-y-1 text-left text-sm text-slate-600">
                <li>1. En <button onClick={() => setPestana("casos")} className="text-blue-700 hover:underline">Casos de prueba</button>, importa cláusulas etiquetadas con su nivel de riesgo.</li>
                <li>2. Ejecuta una evaluación <strong>sin RAG</strong> (línea base) y otra <strong>con RAG</strong>.</li>
                <li>3. Compara las dos: la diferencia muestra lo que aporta el corpus legal.</li>
              </ol>
            </div>
          ) : (
            <div className="grid gap-6 xl:grid-cols-[18rem_1fr]">
              <aside className="card h-fit overflow-hidden">
                <p className="kicker border-b border-slate-200 px-4 py-2.5">Evaluaciones</p>
                <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
                  {ejecuciones.map((e) => (
                    <li key={e.id_ejecucion}>
                      <button onClick={() => setSeleccionada(e.id_ejecucion)}
                        className={`w-full px-4 py-3 text-left hover:bg-slate-50 ${seleccionada === e.id_ejecucion ? "bg-blue-50" : ""}`}>
                        <span className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-medium text-slate-800">#{e.id_ejecucion} · {e.descripcion}</span>
                          <InsigniaRag usaRag={e.usa_rag} />
                        </span>
                        <span className="mt-1 flex items-center justify-between gap-2 text-xs text-slate-500">
                          <span>{new Date(e.fecha_inicio).toLocaleDateString("es-EC")} · {e.total_casos} casos</span>
                          {e.metricas ? <span className="font-medium text-slate-800 tabular-nums">Exactitud {pct(e.metricas.exactitud, 0)}</span>
                            : <InsigniaEstado ejecucion={e} />}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </aside>
              {detalle && (
                <DetalleEjecucion detalle={detalle} ejecuciones={ejecuciones}
                  onEliminada={() => { setSeleccionada(null); setDetalle(null); cargarEjecuciones(); }} />
              )}
            </div>
          )
        )}
      </div>

      {nueva && opciones && (
        <ModalNuevaEvaluacion opciones={opciones} onCerrar={() => setNueva(false)}
          onCreada={(e) => { setNueva(false); setPestana("resultados"); setEjecuciones((l) => [e, ...l]); setSeleccionada(e.id_ejecucion); }} />
      )}
    </>
  );
}