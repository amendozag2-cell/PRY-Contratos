import { useState, type ReactNode } from "react";
import { conAlfa } from "../utils/colores";
import type { CodigoNivel, ContratoDetalle } from "../types";

/* ------------------------------------------------------------------ piezas */

interface Segmento {
  clave: string;
  etiqueta: string;
  valor: number;
  color: string;
}

/** Gráfico de dona en SVG: cada segmento se resalta al pasar el mouse y puede ser clicable. */
function Dona({ segmentos, centro, subtitulo, activo, onActivo, onClic, seleccionado }: {
  segmentos: Segmento[];
  centro: ReactNode;
  subtitulo: string;
  activo: string | null;
  onActivo: (clave: string | null) => void;
  onClic?: (clave: string) => void;
  seleccionado?: string;
}) {
  const radio = 42;
  const circunferencia = 2 * Math.PI * radio;
  const total = segmentos.reduce((s, x) => s + x.valor, 0);
  const visibles = segmentos.filter((s) => s.valor > 0);
  const separacion = visibles.length > 1 ? 2.5 : 0;
  let acumulado = 0;
  const enFoco = segmentos.find((s) => s.clave === activo);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[168px]">
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img"
        aria-label={segmentos.map((s) => `${s.etiqueta}: ${s.valor}`).join(", ")}>
        <circle cx="50" cy="50" r={radio} fill="none" stroke="#eef1f5" strokeWidth="11" />
        {total > 0 && visibles.map((s) => {
          const largo = (s.valor / total) * circunferencia;
          const trazo = Math.max(0.5, largo - separacion);
          const desplazamiento = -acumulado;
          acumulado += largo;
          const resaltado = activo === s.clave || seleccionado === s.clave;
          const atenuado = (activo !== null && activo !== s.clave) || (seleccionado && seleccionado !== s.clave);
          return (
            <circle key={s.clave} cx="50" cy="50" r={radio} fill="none" stroke={s.color}
              strokeWidth={resaltado ? 14 : 11} strokeDasharray={`${trazo} ${circunferencia - trazo}`}
              strokeDashoffset={desplazamiento}
              className={`transition-all duration-200 ${onClic ? "cursor-pointer" : ""}`}
              style={{ opacity: atenuado ? 0.3 : 1 }}
              onMouseEnter={() => onActivo(s.clave)} onMouseLeave={() => onActivo(null)}
              onClick={() => onClic?.(s.clave)}>
              <title>{`${s.etiqueta}: ${s.valor} (${Math.round((s.valor / total) * 100)} %)`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        {enFoco ? (
          <>
            <span className="text-3xl leading-none font-semibold text-slate-900 tabular-nums">{enFoco.valor}</span>
            <span className="mt-1 max-w-[96px] text-[11px] leading-tight font-medium" style={{ color: enFoco.color }}>
              {enFoco.etiqueta} · {total ? Math.round((enFoco.valor / total) * 100) : 0} %
            </span>
          </>
        ) : (
          <>
            <span className="text-3xl leading-none font-semibold text-slate-900 tabular-nums">{centro}</span>
            <span className="mt-1 font-mono text-[10px] tracking-wider text-slate-500 uppercase">{subtitulo}</span>
          </>
        )}
      </div>
    </div>
  );
}

/** Leyenda de una dona: cada fila resalta su segmento y opcionalmente filtra. */
function Leyenda({ segmentos, activo, onActivo, onClic, seleccionado }: {
  segmentos: Segmento[];
  activo: string | null;
  onActivo: (clave: string | null) => void;
  onClic?: (clave: string) => void;
  seleccionado?: string;
}) {
  const total = segmentos.reduce((s, x) => s + x.valor, 0) || 1;
  return (
    <ul className="space-y-1">
      {segmentos.map((s) => {
        const marcado = seleccionado === s.clave;
        return (
          <li key={s.clave}>
            <button type="button" onClick={onClic ? () => onClic(s.clave) : undefined}
              onMouseEnter={() => onActivo(s.clave)} onMouseLeave={() => onActivo(null)}
              className={`flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-[13px] transition-colors ${
                onClic ? "" : "cursor-default"} ${activo === s.clave || marcado ? "bg-slate-100" : onClic ? "hover:bg-slate-50" : ""}`}>
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: s.color }} />
              <span className={`flex-1 truncate ${marcado ? "font-semibold text-slate-900" : "text-slate-700"}`}>{s.etiqueta}</span>
              <span className="font-mono text-xs font-semibold text-slate-900">{s.valor}</span>
              <span className="w-9 text-right font-mono text-[11px] text-slate-400">{Math.round((s.valor / total) * 100)}%</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Tarjeta({ titulo, detalle, children, className = "" }: {
  titulo: string;
  detalle?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card flex flex-col p-4 ${className}`}>
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h3 className="kicker">{titulo}</h3>
        {detalle && <span className="font-mono text-[11px] text-slate-400">{detalle}</span>}
      </div>
      <div className="flex flex-1 flex-col justify-center">{children}</div>
    </section>
  );
}

/** Medidor semicircular del puntaje global (0 a 100). */
function Medidor({ puntaje }: { puntaje: number | null }) {
  const valor = Math.min(100, Math.max(0, puntaje ?? 0));
  const color = valor >= 67 ? "#dc2626" : valor >= 34 ? "#d97706" : "#059669";
  const nivel = valor >= 67 ? "alto" : valor >= 34 ? "medio" : "bajo";
  const largo = Math.PI * 52;
  return (
    <div className="relative mx-auto w-full max-w-[200px]">
      <svg viewBox="0 0 120 70" className="w-full" role="img" aria-label={`Puntaje de riesgo ${valor.toFixed(0)} de 100`}>
        <defs>
          <linearGradient id="escala-riesgo" x1="0" x2="1">
            <stop offset="0%" stopColor="#059669" />
            <stop offset="50%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#dc2626" />
          </linearGradient>
        </defs>
        <path d="M8 62a52 52 0 01104 0" fill="none" stroke="url(#escala-riesgo)" strokeOpacity="0.16" strokeWidth="10" strokeLinecap="round" />
        <path d="M8 62a52 52 0 01104 0" fill="none" stroke={color} strokeWidth="10" strokeLinecap="round"
          strokeDasharray={`${(largo * valor) / 100} ${largo}`} className="transition-all duration-700" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 text-center">
        <p className="text-4xl leading-none font-semibold tracking-tight text-slate-900 tabular-nums">
          {puntaje === null ? "—" : valor.toFixed(0)}<span className="text-sm font-normal text-slate-400">/100</span>
        </p>
        <p className="mt-1 font-mono text-[11px] font-medium tracking-wider uppercase" style={{ color }}>Riesgo {nivel}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ tablero */

const NOMBRE_ESTADO_PROPUESTA: Record<string, string> = {
  GENERADA: "Sin respuesta",
  ACEPTADA: "Aceptada",
  MODIFICADA: "Aceptada con cambios",
  RECHAZADA: "Rechazada",
};

interface Props {
  contrato: ContratoDetalle;
  filtro: CodigoNivel | "";
  onFiltro: (codigo: CodigoNivel | "") => void;
  onSeleccionar: (idClausula: number) => void;
  seleccionada: number | null;
}

/** Panel visual del diagnóstico: puntaje, distribución del riesgo, condiciones, negociación y mapa de cláusulas. */
export default function TableroContrato({ contrato, filtro, onFiltro, onSeleccionar, seleccionada }: Props) {
  const [activoRiesgo, setActivoRiesgo] = useState<string | null>(null);
  const [activoCondicion, setActivoCondicion] = useState<string | null>(null);
  const [verResumen, setVerResumen] = useState(false);

  const puntaje = contrato.puntaje_riesgo_global !== null ? Number(contrato.puntaje_riesgo_global) : null;
  const clausulas = contrato.clausulas;
  const respaldadas = clausulas.filter((c) => c.fundamentos.length > 0).length;

  // Distribución del riesgo
  const riesgo: Segmento[] = contrato.niveles.map((n) => ({
    clave: n.codigo, etiqueta: n.nombre, color: n.color_hex,
    valor: clausulas.filter((c) => c.nivel_riesgo?.codigo === n.codigo).length,
  }));
  const alternarFiltro = (codigo: string) => onFiltro(filtro === codigo ? "" : (codigo as CodigoNivel));

  // Condiciones acordadas
  const coberturas = new Map<string, Segmento>();
  for (const k of contrato.condiciones) {
    const actual = coberturas.get(k.cobertura.codigo);
    if (actual) actual.valor += 1;
    else coberturas.set(k.cobertura.codigo, { clave: k.cobertura.codigo, etiqueta: k.cobertura.nombre, color: k.cobertura.color_hex, valor: 1 });
  }
  const condiciones = [...coberturas.values()];
  const cubiertas = coberturas.get("CUBIERTA")?.valor ?? 0;
  const porcentajeCubiertas = contrato.condiciones.length ? Math.round((cubiertas / contrato.condiciones.length) * 100) : 0;

  // Negociación
  const riesgosas = clausulas.filter((c) => c.nivel_riesgo && c.nivel_riesgo.codigo !== "BAJO");
  const conPropuesta = riesgosas.filter((c) => c.contrapropuesta);
  const estados = new Map<string, { nombre: string; color: string; valor: number }>();
  for (const c of conPropuesta) {
    const e = c.contrapropuesta!.estado;
    const actual = estados.get(e.codigo);
    if (actual) actual.valor += 1;
    else estados.set(e.codigo, { nombre: NOMBRE_ESTADO_PROPUESTA[e.codigo] ?? e.nombre, color: e.color_hex, valor: 1 });
  }
  const resueltas = conPropuesta.filter((c) => c.contrapropuesta!.estado.codigo !== "GENERADA").length;
  const avance = conPropuesta.length ? resueltas / conPropuesta.length : 0;

  // Riesgo por categoría (solo cláusulas con riesgo alto o advertencia)
  const categorias = new Map<string, { nombre: string; alto: number; medio: number }>();
  for (const c of riesgosas) {
    const nombre = c.categoria_riesgo?.nombre ?? "Sin categoría";
    const actual = categorias.get(nombre) ?? { nombre, alto: 0, medio: 0 };
    if (c.nivel_riesgo?.codigo === "ALTO") actual.alto += 1;
    else actual.medio += 1;
    categorias.set(nombre, actual);
  }
  const listaCategorias = [...categorias.values()].sort((a, b) => b.alto * 10 + b.medio - (a.alto * 10 + a.medio));
  const maxCategoria = Math.max(1, ...listaCategorias.map((c) => c.alto + c.medio));
  const colorNivel = (codigo: CodigoNivel) => contrato.niveles.find((n) => n.codigo === codigo)?.color_hex ?? "#64748b";

  return (
    <div className="space-y-4">
      {/* Fila 1: indicadores principales */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Tarjeta titulo="Puntaje de riesgo" detalle={`${respaldadas}/${clausulas.length} con norma`}>
          <Medidor puntaje={puntaje} />
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100" title="Cláusulas evaluadas con respaldo normativo">
            <div className="h-full rounded-full bg-blue-600 transition-all duration-700"
              style={{ width: `${clausulas.length ? (respaldadas / clausulas.length) * 100 : 0}%` }} />
          </div>
          <p className="mt-1.5 text-center text-[11px] text-slate-500">Respaldo normativo del diagnóstico</p>
        </Tarjeta>

        <Tarjeta titulo="Distribución del riesgo" detalle={filtro ? "filtro activo" : "clic para filtrar"}>
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-3">
            <Dona segmentos={riesgo} centro={clausulas.length} subtitulo="cláusulas" activo={activoRiesgo}
              onActivo={setActivoRiesgo} onClic={alternarFiltro} seleccionado={filtro || undefined} />
            <Leyenda segmentos={riesgo} activo={activoRiesgo} onActivo={setActivoRiesgo}
              onClic={alternarFiltro} seleccionado={filtro || undefined} />
          </div>
          {filtro && (
            <button onClick={() => onFiltro("")} className="mt-2 self-center text-xs font-medium text-blue-700 hover:underline">
              Quitar filtro
            </button>
          )}
        </Tarjeta>

        <Tarjeta titulo="Lo que acordaste" detalle={contrato.condiciones.length ? `${contrato.condiciones.length} condiciones` : undefined}>
          {contrato.condiciones.length === 0 ? (
            <p className="text-center text-sm text-slate-500">
              No indicaste condiciones. Escríbelas en «Tu contexto» y vuelve a analizar para compararlas con el contrato.
            </p>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] items-center gap-3">
              <Dona segmentos={condiciones} centro={`${porcentajeCubiertas}%`} subtitulo="cubiertas"
                activo={activoCondicion} onActivo={setActivoCondicion} />
              <Leyenda segmentos={condiciones} activo={activoCondicion} onActivo={setActivoCondicion} />
            </div>
          )}
        </Tarjeta>

        <Tarjeta titulo="Negociación" detalle={conPropuesta.length ? `${resueltas}/${conPropuesta.length} respondidas` : undefined}>
          {riesgosas.length === 0 ? (
            <div className="text-center">
              <span className="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-full bg-emerald-50 text-xl text-emerald-600">✓</span>
              <p className="text-sm text-slate-600">No hay cláusulas que negociar.</p>
            </div>
          ) : conPropuesta.length === 0 ? (
            <div className="text-center">
              <p className="text-3xl font-semibold text-slate-900 tabular-nums">{riesgosas.length}</p>
              <p className="text-sm text-slate-600">
                {riesgosas.length === 1 ? "cláusula necesita" : "cláusulas necesitan"} una propuesta de mejora.
              </p>
              <p className="mt-1 text-xs text-slate-400">Usa «Generar propuestas de mejora» arriba.</p>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <div className="relative h-24 w-24 shrink-0">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                  <circle cx="50" cy="50" r="42" fill="none" stroke="#eef1f5" strokeWidth="10" />
                  <circle cx="50" cy="50" r="42" fill="none" stroke="#1f4bd8" strokeWidth="10" strokeLinecap="round"
                    strokeDasharray={`${avance * 2 * Math.PI * 42} ${2 * Math.PI * 42}`} className="transition-all duration-700" />
                </svg>
                <span className="absolute inset-0 grid place-items-center text-lg font-semibold text-slate-900 tabular-nums">
                  {Math.round(avance * 100)}%
                </span>
              </div>
              <ul className="min-w-0 flex-1 space-y-1.5 text-[13px]">
                {[...estados.values()].map((e) => (
                  <li key={e.nombre} className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: e.color }} />
                    <span className="flex-1 truncate text-slate-700">{e.nombre}</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">{e.valor}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Tarjeta>
      </div>

      {/* Fila 2: mapa del contrato y riesgo por tema */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Tarjeta titulo="Mapa del contrato" detalle="cada cuadro es una cláusula · clic para abrirla">
          <div className="grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1.5">
            {clausulas.map((c) => {
              const color = c.nivel_riesgo?.color_hex ?? "#94a3b8";
              const atenuada = filtro && c.nivel_riesgo?.codigo !== filtro;
              const activa = seleccionada === c.id_clausula;
              return (
                <button key={c.id_clausula} onClick={() => onSeleccionar(c.id_clausula)}
                  title={`#${c.numero_orden} ${c.titulo ?? "Encabezado"} — ${c.nivel_riesgo?.nombre ?? "Sin evaluar"}`}
                  className={`group relative flex h-12 flex-col items-center justify-center rounded-md border text-xs font-semibold transition-all hover:-translate-y-0.5 hover:shadow-md ${
                    activa ? "ring-2 ring-slate-900 ring-offset-1" : ""}`}
                  style={{
                    backgroundColor: conAlfa(color, atenuada ? 0.04 : 0.14),
                    borderColor: conAlfa(color, atenuada ? 0.15 : 0.45),
                    color: atenuada ? "#94a3b8" : color,
                  }}>
                  <span className="font-mono">{String(c.numero_orden).padStart(2, "0")}</span>
                  <span className="mt-0.5 flex gap-0.5">
                    {c.fundamentos.length > 0 && <span className="h-1 w-1 rounded-full bg-current opacity-70" title="Con norma" />}
                    {c.contrapropuesta && <span className="h-1 w-3 rounded-full bg-current opacity-70" title="Con propuesta de mejora" />}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500">
            {contrato.niveles.map((n) => (
              <span key={n.codigo} className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: n.color_hex }} />{n.nombre}
              </span>
            ))}
            <span className="flex items-center gap-1.5"><span className="h-1 w-1 rounded-full bg-slate-500" />con norma</span>
            <span className="flex items-center gap-1.5"><span className="h-1 w-3 rounded-full bg-slate-500" />con propuesta</span>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Temas con riesgo" detalle={`${riesgosas.length} cláusulas`}>
          {listaCategorias.length === 0 ? (
            <p className="text-center text-sm text-slate-500">Ninguna cláusula con riesgo alto o advertencia.</p>
          ) : (
            <ul className="space-y-2.5">
              {listaCategorias.slice(0, 6).map((c) => (
                <li key={c.nombre}>
                  <div className="mb-1 flex items-center justify-between text-[13px]">
                    <span className="truncate text-slate-700">{c.nombre}</span>
                    <span className="font-mono text-xs font-semibold text-slate-900">{c.alto + c.medio}</span>
                  </div>
                  <div className="flex h-2 overflow-hidden rounded-full bg-slate-100">
                    {c.alto > 0 && <div className="h-full transition-all duration-700" title={`${c.alto} de riesgo alto`}
                      style={{ width: `${(c.alto / maxCategoria) * 100}%`, backgroundColor: colorNivel("ALTO") }} />}
                    {c.medio > 0 && <div className="h-full transition-all duration-700" title={`${c.medio} con advertencia`}
                      style={{ width: `${(c.medio / maxCategoria) * 100}%`, backgroundColor: colorNivel("MEDIO") }} />}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>

      {/* Resumen escrito, plegado para no saturar */}
      {contrato.resumen && (
        <div className="card px-4 py-3">
          <button onClick={() => setVerResumen((v) => !v)} className="flex w-full items-center justify-between gap-3 text-left">
            <span className="text-sm font-medium text-slate-800">Resumen escrito del análisis</span>
            <span className="font-mono text-[11px] text-slate-500">
              {contrato.fecha_analisis && new Date(contrato.fecha_analisis).toLocaleString("es-EC", { dateStyle: "short", timeStyle: "short" })}
              {contrato.tiempo_procesamiento_ms !== null && ` · ${(contrato.tiempo_procesamiento_ms / 1000).toFixed(1)} s`}
              <span className="ml-2 text-blue-700">{verResumen ? "Ocultar ▲" : "Ver ▼"}</span>
            </span>
          </button>
          {verResumen && (
            <p className="aparecer mt-2 border-t border-slate-100 pt-2 text-sm leading-relaxed text-slate-600">
              {contrato.resumen}
              <span className="mt-2 block text-xs text-slate-400">Herramienta de apoyo: no reemplaza la asesoría de un abogado.</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}