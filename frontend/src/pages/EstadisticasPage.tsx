import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { EncabezadoPagina } from "../components/Layout";
import { BarraSegmentada, BarrasHorizontales, Dona, GraficoColumnas, GraficoLinea, type Dato } from "../components/Graficos";
import { IconoDescargar, IconoGrafico } from "../components/Iconos";
import type { ConteoCategoria, Estadisticas, PuntoSerie } from "../types";

type Periodo = "30" | "90" | "365" | "PERSONALIZADO";
type Alcance = "PROPIO" | "SISTEMA";

const PERIODOS: { valor: Periodo; texto: string }[] = [
  { valor: "30", texto: "30 días" },
  { valor: "90", texto: "90 días" },
  { valor: "365", texto: "12 meses" },
  { valor: "PERSONALIZADO", texto: "Personalizado" },
];

/** Colores de estado (reservados para el nivel de riesgo; siempre van con su nombre). */
const COLOR_NIVEL: Record<string, string> = { ALTO: "#DC2626", MEDIO: "#F59E0B", BAJO: "#16A34A" };
const COLOR_ROL: Record<string, string> = { FREELANCER: "#3B82F6", PYME: "#14B8A6", ADMINISTRADOR: "#A855F7" };
const NOMBRE_PROPUESTA: Record<string, string> = { GENERADA: "Sin respuesta" };

// --------------------------------------------------------------- fechas
function aTexto(fecha: Date) {
  const y = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, "0");
  const d = String(fecha.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** "2026-11-09" se lee como fecha local (sin desfase por zona horaria). */
function deTexto(texto: string) {
  const [y, m, d] = texto.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function restarDias(dias: number) {
  const fecha = new Date();
  fecha.setDate(fecha.getDate() - dias);
  return fecha;
}

function etiquetaBalde(p: PuntoSerie, granularidad: Estadisticas["granularidad"]) {
  const fecha = deTexto(p.inicio);
  if (granularidad === "MES") {
    return {
      corta: fecha.toLocaleDateString("es-EC", { month: "short" }).replace(".", ""),
      larga: fecha.toLocaleDateString("es-EC", { month: "long", year: "numeric" }),
    };
  }
  const corta = fecha.toLocaleDateString("es-EC", { day: "numeric", month: "short" }).replace(".", "");
  if (granularidad === "SEMANA") {
    const fin = new Date(fecha);
    fin.setDate(fin.getDate() + 6);
    return { corta, larga: `Semana del ${corta} al ${fin.toLocaleDateString("es-EC", { day: "numeric", month: "short" })}` };
  }
  return { corta, larga: fecha.toLocaleDateString("es-EC", { weekday: "long", day: "numeric", month: "long" }) };
}

const NOMBRE_PASO = { DIA: "día", SEMANA: "semana", MES: "mes" } as const;

function conteosADatos(lista: ConteoCategoria[], colores?: Record<string, string>): Dato[] {
  return lista.map((c) => ({
    clave: c.codigo,
    etiqueta: NOMBRE_PROPUESTA[c.codigo] ?? c.nombre,
    valor: c.cantidad,
    color: colores?.[c.codigo] ?? c.color ?? undefined,
  }));
}

function porcentaje(parte: number, total: number) {
  return total ? Math.round((parte / total) * 100) : 0;
}

function segundos(ms: number | null) {
  return ms === null ? "—" : `${(ms / 1000).toLocaleString("es-EC", { maximumFractionDigits: 1 })} s`;
}

// --------------------------------------------------------------- CSV
function descargarCsv(e: Estadisticas) {
  const filas: (string | number | null)[][] = [
    ["Estadísticas", e.alcance === "SISTEMA" ? "Todo el sistema" : "Mis contratos"],
    ["Período", `${e.desde} a ${e.hasta}`],
    [],
    ["Indicador", "Valor"],
    ...Object.entries(e.indicadores).map(([k, v]) => [k, v]),
    ...(e.sistema
      ? [["usuarios_nuevos", e.sistema.usuarios_nuevos], ["usuarios_con_acceso", e.sistema.usuarios_con_acceso],
         ["accesos_fallidos", e.sistema.accesos_fallidos]]
      : []),
    [],
    ["Inicio del período", "Contratos", "Analizados", "Riesgo promedio", ...(e.sistema ? ["Usuarios nuevos"] : [])],
    ...e.serie.map((p) => [p.inicio, p.contratos, p.analizados, p.riesgo_promedio, ...(e.sistema ? [p.usuarios_nuevos] : [])]),
  ];
  const secciones: [string, ConteoCategoria[]][] = [
    ["Contratos por nivel de riesgo", e.niveles_contrato],
    ["Cláusulas por nivel de riesgo", e.niveles_clausula],
    ["Temas con más riesgo", e.categorias_riesgo],
    ["Tipos de contrato", e.tipos_contrato],
    ["Propuestas de mejora", e.propuestas],
    ["Condiciones acordadas", e.cobertura_condiciones],
    ...(e.sistema ? [["Contratos por tipo de cuenta", e.sistema.contratos_por_rol] as [string, ConteoCategoria[]]] : []),
  ];
  for (const [titulo, lista] of secciones) {
    filas.push([], [titulo, "Cantidad"], ...lista.map((c) => [NOMBRE_PROPUESTA[c.codigo] ?? c.nombre, c.cantidad]));
  }
  filas.push([], ["Norma citada", "Artículo", "Citas"], ...e.normas_citadas.map((n) => [n.titulo, n.articulo, n.citas]));

  const celda = (v: string | number | null) => {
    const texto = v === null || v === undefined ? "" : String(v);
    return /[";\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
  };
  // Punto y coma y BOM: así Excel en español abre el archivo con las columnas y tildes correctas
  const contenido = "\uFEFF" + filas.map((f) => f.map(celda).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([contenido], { type: "text/csv;charset=utf-8" }));
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = `estadisticas_${e.alcance.toLowerCase()}_${e.desde}_${e.hasta}.csv`;
  enlace.click();
  URL.revokeObjectURL(url);
}

// --------------------------------------------------------------- piezas
function Indicador({ etiqueta, valor, detalle, tono }: {
  etiqueta: string;
  valor: ReactNode;
  detalle?: ReactNode;
  tono?: "alerta" | "bien";
}) {
  return (
    <div className="card p-4">
      <p className="kicker">{etiqueta}</p>
      <p className={`mt-2 text-2xl font-semibold tracking-tight tabular-nums ${
        tono === "alerta" ? "text-red-700" : tono === "bien" ? "text-emerald-700" : "text-slate-900"}`}>
        {valor}
      </p>
      {detalle && <p className="mt-1 text-xs text-slate-500">{detalle}</p>}
    </div>
  );
}

/** Tarjeta de gráfico con la opción de ver los mismos datos como tabla (accesibilidad). */
function Tarjeta({ titulo, detalle, tabla, children, className = "" }: {
  titulo: string;
  detalle?: string;
  tabla?: { columnas: string[]; filas: (string | number)[][] };
  children: ReactNode;
  className?: string;
}) {
  const [verTabla, setVerTabla] = useState(false);
  return (
    <section className={`card flex flex-col p-5 ${className}`}>
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold text-slate-900">{titulo}</h2>
          {detalle && <p className="mt-0.5 text-xs text-slate-500">{detalle}</p>}
        </div>
        {tabla && tabla.filas.length > 0 && (
          <button onClick={() => setVerTabla((v) => !v)} className="shrink-0 text-xs text-blue-700 hover:underline">
            {verTabla ? "Ver gráfico" : "Ver tabla"}
          </button>
        )}
      </header>
      {verTabla && tabla ? (
        <div className="max-h-72 overflow-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-50">
              <tr>{tabla.columnas.map((c, i) => <th key={c} className={`px-3 py-2 ${i > 0 ? "text-right" : ""}`}>{c}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {tabla.filas.map((f, i) => (
                <tr key={i}>
                  {f.map((v, j) => <td key={j} className={`px-3 py-1.5 ${j > 0 ? "text-right tabular-nums" : "text-slate-700"}`}>{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

function tablaDe(datos: Dato[], columna = "Cantidad") {
  return { columnas: ["Categoría", columna], filas: datos.map((d) => [d.etiqueta, d.valor]) };
}

// --------------------------------------------------------------- página
export default function EstadisticasPage() {
  const { usuario } = useAuth();
  const esAdmin = usuario?.rol === "ADMINISTRADOR";
  const [alcance, setAlcance] = useState<Alcance>(esAdmin ? "SISTEMA" : "PROPIO");
  const [periodo, setPeriodo] = useState<Periodo>("90");
  const [desde, setDesde] = useState(aTexto(restarDias(89)));
  const [hasta, setHasta] = useState(aTexto(new Date()));
  const [datos, setDatos] = useState<Estadisticas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");

  function elegirPeriodo(p: Periodo) {
    setPeriodo(p);
    if (p !== "PERSONALIZADO") {
      setDesde(aTexto(restarDias(Number(p) - 1)));
      setHasta(aTexto(new Date()));
    }
  }

  const rangoValido = Boolean(desde && hasta && desde <= hasta);

  useEffect(() => {
    if (!rangoValido) return;
    setCargando(true);
    api.get<Estadisticas>("/estadisticas", { params: { desde, hasta, alcance } })
      .then((r) => {
        setDatos(r.data);
        setError("");
      })
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => setCargando(false));
  }, [desde, hasta, alcance, rangoValido]);

  const graficos = useMemo(() => {
    if (!datos) return null;
    const baldes = datos.serie.map((p) => ({ p, ...etiquetaBalde(p, datos.granularidad) }));
    return {
      contratos: baldes.map(({ p, corta, larga }) => ({ clave: p.inicio, etiqueta: corta, detalle: larga, valor: p.contratos })),
      riesgo: baldes.map(({ p, corta, larga }) => ({ clave: p.inicio, etiqueta: corta, detalle: larga, valor: p.riesgo_promedio })),
      usuarios: baldes.map(({ p, corta, larga }) => ({ clave: p.inicio, etiqueta: corta, detalle: larga, valor: p.usuarios_nuevos ?? 0 })),
      nivelesClausula: conteosADatos(datos.niveles_clausula, COLOR_NIVEL),
      nivelesContrato: conteosADatos(datos.niveles_contrato, COLOR_NIVEL),
      categorias: conteosADatos(datos.categorias_riesgo).map((d) => ({ ...d, color: undefined })),
      tipos: conteosADatos(datos.tipos_contrato).map((d) => ({ ...d, color: undefined })),
      propuestas: conteosADatos(datos.propuestas),
      condiciones: conteosADatos(datos.cobertura_condiciones),
      normas: datos.normas_citadas.map((n, i) => ({
        clave: String(i),
        etiqueta: n.articulo ? `${n.titulo} · ${n.articulo}` : n.titulo,
        valor: n.citas,
      })),
      porRol: datos.sistema ? conteosADatos(datos.sistema.contratos_por_rol, COLOR_ROL) : [],
    };
  }, [datos]);

  const ind = datos?.indicadores;
  const paso = datos ? NOMBRE_PASO[datos.granularidad] : "semana";
  const vacio = ind && ind.contratos === 0;

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Análisis" }, { texto: "Estadísticas" }]}
        titulo="Estadísticas"
        descripcion={alcance === "SISTEMA"
          ? "Uso del sistema y riesgos detectados en los contratos de todos los usuarios."
          : "Cómo vienen tus contratos: riesgos detectados, negociación y firmas."}
        acciones={datos && (
          <button onClick={() => descargarCsv(datos)} className="btn-secundario">
            <IconoDescargar tamano={16} /> Exportar CSV
          </button>
        )}
      />

      <div className="space-y-6 px-6 py-6">
        {/* Filtros en una sola fila */}
        <div className="card flex flex-wrap items-center gap-3 p-3">
          <div className="flex rounded-lg border border-slate-300 p-0.5 text-sm" role="group" aria-label="Período">
            {PERIODOS.map((p) => (
              <button key={p.valor} onClick={() => elegirPeriodo(p.valor)}
                className={`rounded-md px-3 py-1.5 ${periodo === p.valor ? "bg-blue-600 font-medium text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                {p.texto}
              </button>
            ))}
          </div>
          {periodo === "PERSONALIZADO" && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <input type="date" value={desde} max={hasta} onChange={(e) => setDesde(e.target.value)}
                aria-label="Desde" className="campo w-auto py-1.5" />
              <span className="text-slate-500">a</span>
              <input type="date" value={hasta} min={desde} max={aTexto(new Date())} onChange={(e) => setHasta(e.target.value)}
                aria-label="Hasta" className="campo w-auto py-1.5" />
              {!rangoValido && <span className="text-xs text-red-700">La fecha inicial debe ser anterior a la final.</span>}
            </div>
          )}
          {esAdmin && (
            <div className="ml-auto flex rounded-lg border border-slate-300 p-0.5 text-sm" role="group" aria-label="Alcance">
              {([["SISTEMA", "Todo el sistema"], ["PROPIO", "Mis contratos"]] as const).map(([valor, texto]) => (
                <button key={valor} onClick={() => setAlcance(valor)}
                  className={`rounded-md px-3 py-1.5 ${alcance === valor ? "bg-blue-600 font-medium text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                  {texto}
                </button>
              ))}
            </div>
          )}
          {datos && (
            <span className={`text-xs text-slate-500 ${esAdmin ? "" : "ml-auto"}`}>
              {deTexto(datos.desde).toLocaleDateString("es-EC")} – {deTexto(datos.hasta).toLocaleDateString("es-EC")}
              {cargando && " · actualizando..."}
            </span>
          )}
        </div>

        {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {!datos && cargando && <p className="py-10 text-center text-sm text-slate-500">Calculando estadísticas...</p>}

        {datos && ind && graficos && (
          <div className={`space-y-6 transition-opacity ${cargando ? "opacity-60" : ""}`}>
            {/* Indicadores */}
            <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6" aria-label="Indicadores">
              <Indicador etiqueta="Contratos" valor={ind.contratos.toLocaleString("es-EC")}
                detalle={`${ind.analizados} analizados${ind.con_error ? ` · ${ind.con_error} con error` : ""}`} />
              <Indicador etiqueta="Riesgo promedio"
                valor={ind.puntaje_promedio === null ? "—" : <>{ind.puntaje_promedio.toLocaleString("es-EC")}<span className="text-sm font-normal text-slate-400"> /100</span></>}
                detalle={ind.puntaje_promedio === null ? "Sin análisis en el período"
                  : ind.puntaje_promedio >= 67 ? "Nivel alto" : ind.puntaje_promedio >= 34 ? "Nivel medio" : "Nivel bajo"}
                tono={ind.puntaje_promedio !== null && ind.puntaje_promedio >= 67 ? "alerta" : undefined} />
              <Indicador etiqueta="Cláusulas de riesgo alto" valor={ind.clausulas_alto.toLocaleString("es-EC")}
                tono={ind.clausulas_alto ? "alerta" : undefined}
                detalle={`${ind.clausulas_medio} advertencias · ${ind.clausulas.toLocaleString("es-EC")} evaluadas`} />
              <Indicador etiqueta="Respaldo normativo" valor={`${porcentaje(ind.clausulas_con_respaldo, ind.clausulas)} %`}
                detalle={`${ind.clausulas_con_respaldo} cláusulas con una norma citada`} />
              <Indicador etiqueta="Propuestas aceptadas"
                valor={ind.propuestas ? `${porcentaje(ind.propuestas_aceptadas, ind.propuestas)} %` : "—"}
                tono={ind.propuestas && ind.propuestas_aceptadas >= ind.propuestas_rechazadas ? "bien" : undefined}
                detalle={ind.propuestas
                  ? `${ind.propuestas_aceptadas} de ${ind.propuestas} · ${ind.propuestas_rechazadas} rechazadas`
                  : "Aún no hay propuestas de mejora"} />
              <Indicador etiqueta="Contratos firmados" valor={ind.contratos_firmados}
                detalle={`${ind.hitos_pendientes} fechas pendientes · ${ind.hitos_vencidos} vencidas`} />
            </section>

            {datos.sistema && (
              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores del sistema">
                <Indicador etiqueta="Usuarios nuevos" valor={datos.sistema.usuarios_nuevos} detalle="Registrados en el período" />
                <Indicador etiqueta="Usuarios con acceso" valor={datos.sistema.usuarios_con_acceso} detalle="Iniciaron sesión al menos una vez" />
                <Indicador etiqueta="Accesos fallidos" valor={datos.sistema.accesos_fallidos}
                  tono={datos.sistema.accesos_fallidos > 20 ? "alerta" : undefined}
                  detalle={<Link to="/admin/auditoria" className="text-blue-700 hover:underline">Revisar en la auditoría</Link>} />
                <Indicador etiqueta="Tiempo de análisis" valor={segundos(ind.tiempo_promedio_ms)}
                  detalle={`Promedio · el 95 % tarda menos de ${segundos(ind.tiempo_p95_ms)}`} />
              </section>
            )}

            {vacio ? (
              <div className="card p-12 text-center">
                <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400"><IconoGrafico /></span>
                <p className="font-medium text-slate-700">No hay contratos en este período</p>
                <p className="text-sm text-slate-500">
                  Elige un período más amplio{alcance === "PROPIO" && <> o <Link to="/" className="text-blue-700 hover:underline">sube un contrato</Link></>}.
                </p>
              </div>
            ) : (
              <>
                <div className="grid gap-6 lg:grid-cols-3">
                  <Tarjeta className="lg:col-span-2" titulo={`Contratos cargados por ${paso}`}
                    detalle={`${ind.contratos} en total`}
                    tabla={{ columnas: ["Período", "Contratos", "Analizados"],
                      filas: datos.serie.map((p, i) => [graficos.contratos[i].detalle, p.contratos, p.analizados]) }}>
                    <GraficoColumnas datos={graficos.contratos} />
                  </Tarjeta>
                  <Tarjeta titulo="Nivel de riesgo de las cláusulas" detalle="Cláusulas analizadas en el período"
                    tabla={tablaDe(graficos.nivelesClausula)}>
                    <Dona datos={graficos.nivelesClausula}
                      centro={graficos.nivelesClausula.reduce((s, d) => s + d.valor, 0).toLocaleString("es-EC")}
                      subtitulo="cláusulas analizadas" />
                  </Tarjeta>
                </div>

                <div className="grid gap-6 lg:grid-cols-3">
                  <Tarjeta className="lg:col-span-2" titulo={`Riesgo promedio por ${paso}`}
                    detalle="Puntaje global de 0 a 100 de los contratos analizados"
                    tabla={{ columnas: ["Período", "Riesgo promedio"],
                      filas: graficos.riesgo.filter((d) => d.valor !== null).map((d) => [d.detalle, d.valor!]) }}>
                    <GraficoLinea datos={graficos.riesgo}
                      referencias={[{ valor: 67, etiqueta: "Alto" }, { valor: 34, etiqueta: "Medio" }]} />
                  </Tarjeta>
                  <Tarjeta titulo="Contratos por nivel de riesgo" detalle="Según su puntaje global"
                    tabla={tablaDe(graficos.nivelesContrato)}>
                    <BarraSegmentada datos={graficos.nivelesContrato} vacio="Sin contratos analizados" />
                  </Tarjeta>
                </div>

                <div className="grid gap-6 lg:grid-cols-2">
                  <Tarjeta titulo="Temas con más riesgo" detalle="Cláusulas de riesgo alto o advertencia, por tema"
                    tabla={tablaDe(graficos.categorias, "Cláusulas")}>
                    <BarrasHorizontales datos={graficos.categorias} vacio="Sin cláusulas riesgosas en el período" />
                  </Tarjeta>
                  <Tarjeta titulo="Normas más citadas" detalle="Fragmentos del corpus usados como respaldo"
                    tabla={{ columnas: ["Norma", "Citas"], filas: graficos.normas.map((d) => [d.etiqueta, d.valor]) }}>
                    <BarrasHorizontales datos={graficos.normas} vacio="Ninguna norma citada en el período" />
                  </Tarjeta>
                </div>

                <div className="grid gap-6 lg:grid-cols-3">
                  <Tarjeta titulo="Negociación" detalle="Respuesta de la otra parte a las propuestas de mejora"
                    tabla={tablaDe(graficos.propuestas, "Propuestas")}>
                    <BarraSegmentada datos={graficos.propuestas} vacio="Aún no hay propuestas de mejora" />
                  </Tarjeta>
                  <Tarjeta titulo="Lo acordado frente al contrato" detalle="Condiciones que el usuario describió"
                    tabla={tablaDe(graficos.condiciones, "Condiciones")}>
                    <BarraSegmentada datos={graficos.condiciones} vacio="No se describieron condiciones" />
                  </Tarjeta>
                  <Tarjeta titulo="Tipos de contrato" tabla={tablaDe(graficos.tipos, "Contratos")}>
                    <BarrasHorizontales datos={graficos.tipos} />
                  </Tarjeta>
                </div>
              </>
            )}

            {datos.sistema && (
              <div className="grid gap-6 lg:grid-cols-3">
                <Tarjeta className="lg:col-span-2" titulo={`Usuarios nuevos por ${paso}`}
                  detalle={`${datos.sistema.usuarios_nuevos} registros en el período`}
                  tabla={{ columnas: ["Período", "Usuarios nuevos"], filas: graficos.usuarios.map((d) => [d.detalle, d.valor]) }}>
                  <GraficoColumnas datos={graficos.usuarios} color="#14B8A6" />
                </Tarjeta>
                <Tarjeta titulo="Contratos por tipo de cuenta" tabla={tablaDe(graficos.porRol, "Contratos")}>
                  <BarraSegmentada datos={graficos.porRol} vacio="Sin contratos en el período" />
                </Tarjeta>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}