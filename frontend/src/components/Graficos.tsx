import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";

/**
 * Gráficos ligeros en SVG/HTML para el panel de estadísticas (sin librerías externas).
 * Reglas: marcas finas, cuadrícula tenue, un solo eje Y por gráfico, etiquetas en tinta de texto
 * (nunca del color de la serie) y un tooltip al pasar el cursor.
 */

const TINTA_SUAVE = "var(--color-slate-500)";
const CUADRICULA = "var(--color-slate-200)";
const SUPERFICIE = "var(--superficie)";
export const COLOR_SERIE = "var(--color-blue-500)";

export interface Dato {
  clave: string;
  etiqueta: string;
  valor: number;
  color?: string;
  detalle?: string;
}

/** Ancho real del contenedor, para dibujar el SVG sin deformar el texto. */
function useAncho<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const observador = new ResizeObserver(([entrada]) => setAncho(Math.floor(entrada.contentRect.width)));
    observador.observe(ref.current);
    return () => observador.disconnect();
  }, []);
  return [ref, ancho] as const;
}

/** Marcas "redondas" del eje: 0, 5, 10, 20, 50... */
function maximoEje(valor: number) {
  if (valor <= 4) return 4;
  const potencia = 10 ** Math.floor(Math.log10(valor));
  for (const m of [1, 2, 2.5, 5, 10]) {
    if (m * potencia >= valor) return m * potencia;
  }
  return 10 * potencia;
}

function Tooltip({ x, y, ancho, children }: { x: number; y: number; ancho: number; children: ReactNode }) {
  const izquierda = Math.min(Math.max(x, 70), Math.max(70, ancho - 70));
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg"
      style={{ left: izquierda, top: y - 8, backgroundColor: SUPERFICIE }}>
      {children}
    </div>
  );
}

function SinDatos({ alto, texto = "Sin datos en este período" }: { alto: number; texto?: string }) {
  return (
    <div className="grid place-items-center rounded-lg border border-dashed border-slate-200 text-sm text-slate-500" style={{ height: alto }}>
      {texto}
    </div>
  );
}

// ------------------------------------------------------------ columnas
export function GraficoColumnas({ datos, alto = 200, color = COLOR_SERIE, unidad = "" }: {
  datos: Dato[];
  alto?: number;
  color?: string;
  unidad?: string;
}) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const margen = { izq: 32, der: 8, arr: 10, aba: 24 };
  const maximo = maximoEje(Math.max(0, ...datos.map((d) => d.valor)));
  const anchoUtil = Math.max(0, ancho - margen.izq - margen.der);
  const altoUtil = alto - margen.arr - margen.aba;
  const paso = datos.length ? anchoUtil / datos.length : 0;
  const anchoBarra = Math.max(2, Math.min(36, paso - 2));
  const cadaCuanto = Math.max(1, Math.ceil(datos.length / Math.max(1, Math.floor(anchoUtil / 64))));
  const y = (v: number) => margen.arr + altoUtil - (v / maximo) * altoUtil;
  const total = datos.reduce((s, d) => s + d.valor, 0);

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setActivo(null)}>
      {total === 0 ? <SinDatos alto={alto} /> : ancho > 0 && (
        <svg width={ancho} height={alto} role="img" aria-label={datos.map((d) => `${d.etiqueta}: ${d.valor}`).join(", ")}>
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={margen.izq} x2={ancho - margen.der} y1={y(maximo * f)} y2={y(maximo * f)}
                style={{ stroke: CUADRICULA }} strokeDasharray={f === 0 ? undefined : "3 4"} />
              <text x={margen.izq - 6} y={y(maximo * f) + 4} textAnchor="end" fontSize="10" style={{ fill: TINTA_SUAVE }}>
                {(maximo * f).toLocaleString("es-EC")}
              </text>
            </g>
          ))}
          {datos.map((d, i) => {
            const x = margen.izq + paso * i + (paso - anchoBarra) / 2;
            const altoBarra = Math.max(d.valor > 0 ? 2 : 0, y(0) - y(d.valor));
            const radio = Math.min(4, anchoBarra / 2, altoBarra);
            return (
              <g key={d.clave}>
                {/* Zona de cursor más grande que la barra */}
                <rect x={margen.izq + paso * i} y={margen.arr} width={paso} height={altoUtil} fill="transparent"
                  onMouseEnter={() => setActivo(i)} />
                {altoBarra > 0 && (
                  <path
                    d={`M${x},${y(0)} V${y(0) - altoBarra + radio} Q${x},${y(0) - altoBarra} ${x + radio},${y(0) - altoBarra}
                       H${x + anchoBarra - radio} Q${x + anchoBarra},${y(0) - altoBarra} ${x + anchoBarra},${y(0) - altoBarra + radio} V${y(0)} Z`}
                    style={{ fill: d.color ?? color, opacity: activo === null || activo === i ? 1 : 0.45 }}
                    className="pointer-events-none transition-opacity" />
                )}
                {i % cadaCuanto === 0 && (
                  <text x={margen.izq + paso * i + paso / 2} y={alto - 6} textAnchor="middle" fontSize="10" style={{ fill: TINTA_SUAVE }}>
                    {d.etiqueta}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      )}
      {activo !== null && datos[activo] && (
        <Tooltip x={margen.izq + paso * activo + paso / 2} y={y(datos[activo].valor)} ancho={ancho}>
          <p className="text-slate-500">{datos[activo].detalle ?? datos[activo].etiqueta}</p>
          <p className="font-semibold text-slate-900 tabular-nums">{datos[activo].valor.toLocaleString("es-EC")}{unidad}</p>
        </Tooltip>
      )}
    </div>
  );
}

// ------------------------------------------------------------ línea 0-100
export function GraficoLinea({ datos, alto = 200, color = COLOR_SERIE, referencias = [] }: {
  datos: { clave: string; etiqueta: string; detalle?: string; valor: number | null }[];
  alto?: number;
  color?: string;
  referencias?: { valor: number; etiqueta: string }[];
}) {
  const [ref, ancho] = useAncho<HTMLDivElement>();
  const [activo, setActivo] = useState<number | null>(null);
  const margen = { izq: 32, der: 44, arr: 10, aba: 24 };
  const anchoUtil = Math.max(0, ancho - margen.izq - margen.der);
  const altoUtil = alto - margen.arr - margen.aba;
  const paso = datos.length > 1 ? anchoUtil / (datos.length - 1) : 0;
  const x = (i: number) => margen.izq + (datos.length > 1 ? paso * i : anchoUtil / 2);
  const y = (v: number) => margen.arr + altoUtil - (v / 100) * altoUtil;
  const cadaCuanto = Math.max(1, Math.ceil(datos.length / Math.max(1, Math.floor(anchoUtil / 64))));

  // Tramos continuos: los períodos sin análisis cortan la línea en lugar de inventar un valor
  const tramos: { i: number; v: number }[][] = [];
  datos.forEach((d, i) => {
    if (d.valor === null) return;
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo[ultimo.length - 1].i === i - 1) ultimo.push({ i, v: d.valor });
    else tramos.push([{ i, v: d.valor }]);
  });
  const hayDatos = tramos.length > 0;

  function alMover(e: MouseEvent<SVGSVGElement>) {
    const caja = e.currentTarget.getBoundingClientRect();
    const posicion = e.clientX - caja.left - margen.izq;
    const indice = datos.length > 1 ? Math.round(posicion / paso) : 0;
    setActivo(Math.min(datos.length - 1, Math.max(0, indice)));
  }

  return (
    <div ref={ref} className="relative" onMouseLeave={() => setActivo(null)}>
      {!hayDatos ? <SinDatos alto={alto} texto="Sin contratos analizados en este período" /> : ancho > 0 && (
        <svg width={ancho} height={alto} onMouseMove={alMover} role="img"
          aria-label={datos.filter((d) => d.valor !== null).map((d) => `${d.etiqueta}: ${d.valor}`).join(", ")}>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={margen.izq} x2={ancho - margen.der} y1={y(v)} y2={y(v)} style={{ stroke: CUADRICULA }}
                strokeDasharray={v === 0 ? undefined : "3 4"} />
              <text x={margen.izq - 6} y={y(v) + 4} textAnchor="end" fontSize="10" style={{ fill: TINTA_SUAVE }}>{v}</text>
            </g>
          ))}
          {referencias.map((r) => (
            <g key={r.valor}>
              <line x1={margen.izq} x2={ancho - margen.der} y1={y(r.valor)} y2={y(r.valor)}
                style={{ stroke: "var(--color-slate-400)" }} strokeDasharray="1 4" strokeWidth={1.5} />
              <text x={ancho - margen.der + 4} y={y(r.valor) + 3} fontSize="10" style={{ fill: TINTA_SUAVE }}>{r.etiqueta}</text>
            </g>
          ))}
          {datos.map((d, i) => i % cadaCuanto === 0 && (
            <text key={d.clave} x={x(i)} y={alto - 6} textAnchor="middle" fontSize="10" style={{ fill: TINTA_SUAVE }}>{d.etiqueta}</text>
          ))}
          {activo !== null && (
            <line x1={x(activo)} x2={x(activo)} y1={margen.arr} y2={margen.arr + altoUtil} style={{ stroke: "var(--color-slate-300)" }} />
          )}
          {tramos.map((t, k) => (
            <g key={k}>
              {t.length > 1 && (
                <polyline points={t.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none"
                  style={{ stroke: color }} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              )}
              {t.map((p) => (
                <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r={activo === p.i ? 5 : t.length === 1 ? 4 : 2.5}
                  style={{ fill: color, stroke: SUPERFICIE }} strokeWidth={2} />
              ))}
            </g>
          ))}
        </svg>
      )}
      {activo !== null && datos[activo] && hayDatos && (
        <Tooltip x={x(activo)} y={datos[activo].valor !== null ? y(datos[activo].valor!) : margen.arr + altoUtil / 2} ancho={ancho}>
          <p className="text-slate-500">{datos[activo].detalle ?? datos[activo].etiqueta}</p>
          <p className="font-semibold text-slate-900 tabular-nums">
            {datos[activo].valor !== null ? `${datos[activo].valor!.toLocaleString("es-EC")} / 100` : "Sin análisis"}
          </p>
        </Tooltip>
      )}
    </div>
  );
}

// ------------------------------------------------------------ ranking horizontal
export function BarrasHorizontales({ datos, color = COLOR_SERIE, vacio, unidad = "" }: {
  datos: Dato[];
  color?: string;
  vacio?: string;
  unidad?: string;
}) {
  const maximo = Math.max(1, ...datos.map((d) => d.valor));
  if (datos.length === 0) return <SinDatos alto={120} texto={vacio} />;
  return (
    <ul className="space-y-2.5">
      {datos.map((d) => (
        <li key={d.clave} title={`${d.detalle ?? d.etiqueta}: ${d.valor}${unidad}`} className="group">
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-slate-700">{d.etiqueta}</span>
            <span className="shrink-0 font-medium text-slate-900 tabular-nums">{d.valor.toLocaleString("es-EC")}{unidad}</span>
          </div>
          <div className="h-2 rounded-full bg-slate-100">
            <div className="h-2 rounded-full transition-[width,opacity] duration-500 group-hover:opacity-80"
              style={{ width: `${Math.max(2, (d.valor / maximo) * 100)}%`, backgroundColor: d.color ?? color }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------ barra segmentada (partes de un todo)
export function BarraSegmentada({ datos, vacio }: { datos: Dato[]; vacio?: string }) {
  const [activo, setActivo] = useState<string | null>(null);
  const total = datos.reduce((s, d) => s + d.valor, 0);
  if (total === 0) return <SinDatos alto={88} texto={vacio} />;
  const visibles = datos.filter((d) => d.valor > 0);
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img"
        aria-label={datos.map((d) => `${d.etiqueta}: ${d.valor}`).join(", ")}>
        {visibles.map((d) => (
          <div key={d.clave} title={`${d.etiqueta}: ${d.valor} (${Math.round((d.valor / total) * 100)} %)`}
            onMouseEnter={() => setActivo(d.clave)} onMouseLeave={() => setActivo(null)}
            className="h-full transition-opacity first:rounded-l-full last:rounded-r-full"
            style={{ flexGrow: d.valor, backgroundColor: d.color, opacity: activo === null || activo === d.clave ? 1 : 0.4 }} />
        ))}
      </div>
      <ul className="mt-3 grid gap-1.5 text-sm">
        {datos.map((d) => (
          <li key={d.clave} onMouseEnter={() => setActivo(d.clave)} onMouseLeave={() => setActivo(null)}
            className={`flex items-center gap-2 rounded-md px-1.5 py-0.5 ${activo === d.clave ? "bg-slate-50" : ""}`}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: d.color }} />
            <span className="min-w-0 flex-1 truncate text-slate-700">{d.etiqueta}</span>
            <span className="font-medium text-slate-900 tabular-nums">{d.valor.toLocaleString("es-EC")}</span>
            <span className="w-10 text-right text-xs text-slate-500 tabular-nums">{Math.round((d.valor / total) * 100)} %</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------ dona
export function Dona({ datos, centro, subtitulo }: { datos: Dato[]; centro: ReactNode; subtitulo: string }) {
  const [activo, setActivo] = useState<string | null>(null);
  const radio = 42;
  const circunferencia = 2 * Math.PI * radio;
  const total = datos.reduce((s, d) => s + d.valor, 0);
  const visibles = datos.filter((d) => d.valor > 0);
  const separacion = visibles.length > 1 ? 2.5 : 0;
  const enFoco = datos.find((d) => d.clave === activo);
  let acumulado = 0;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
      <div className="relative aspect-square w-40 shrink-0">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" role="img"
          aria-label={datos.map((d) => `${d.etiqueta}: ${d.valor}`).join(", ")}>
          <circle cx="50" cy="50" r={radio} fill="none" style={{ stroke: "var(--color-slate-100)" }} strokeWidth="11" />
          {total > 0 && visibles.map((d) => {
            const largo = (d.valor / total) * circunferencia;
            const trazo = Math.max(0.5, largo - separacion);
            const desplazamiento = -acumulado;
            acumulado += largo;
            return (
              <circle key={d.clave} cx="50" cy="50" r={radio} fill="none" stroke={d.color}
                strokeWidth={activo === d.clave ? 14 : 11} strokeDasharray={`${trazo} ${circunferencia - trazo}`}
                strokeDashoffset={desplazamiento} className="transition-all duration-200"
                style={{ opacity: activo === null || activo === d.clave ? 1 : 0.3 }}
                onMouseEnter={() => setActivo(d.clave)} onMouseLeave={() => setActivo(null)}>
                <title>{`${d.etiqueta}: ${d.valor} (${Math.round((d.valor / total) * 100)} %)`}</title>
              </circle>
            );
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xl leading-none font-semibold text-slate-900 tabular-nums">
            {enFoco ? enFoco.valor.toLocaleString("es-EC") : centro}
          </span>
          <span className="mt-1 max-w-[6.5rem] text-[11px] leading-tight text-slate-500">
            {enFoco ? enFoco.etiqueta : subtitulo}
          </span>
        </div>
      </div>
      <ul className="w-full space-y-1.5 text-sm">
        {datos.map((d) => (
          <li key={d.clave} onMouseEnter={() => setActivo(d.clave)} onMouseLeave={() => setActivo(null)}
            className={`flex items-center gap-2 rounded-md px-1.5 py-0.5 ${activo === d.clave ? "bg-slate-50" : ""}`}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: d.color }} />
            <span className="min-w-0 flex-1 truncate text-slate-700">{d.etiqueta}</span>
            <span className="font-medium text-slate-900 tabular-nums">{d.valor.toLocaleString("es-EC")}</span>
            <span className="w-10 text-right text-xs text-slate-500 tabular-nums">
              {total ? Math.round((d.valor / total) * 100) : 0} %
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}