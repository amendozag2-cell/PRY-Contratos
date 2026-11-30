import { useEffect, useState } from "react";
import { IconoBaseDatos, IconoChip, IconoRecargar } from "./Iconos";

/** Ejemplos ilustrativos de lo que muestra el análisis (no corresponden a un contrato real). */
const EJEMPLOS = [
  {
    numero: "7",
    titulo: "Penalidad por retraso",
    nivel: "ALTO",
    texto: "El Prestador pagará una multa equivalente al 50 % del valor total del contrato por cada día de retraso en cualquier entrega.",
    observacion: "La multa es desproporcionada frente al valor del servicio y no tiene tope ni plazo de gracia.",
    norma: "Código Civil · cláusula penal",
    propuesta: "Multa del 1 % diario sobre el entregable atrasado, con un tope del 10 % del contrato.",
  },
  {
    numero: "6",
    titulo: "Forma de pago",
    nivel: "MEDIO",
    texto: "El Contratante cancelará los honorarios dentro de los 120 días posteriores a la aprobación de la entrega final.",
    observacion: "Plazo de pago extenso para un trabajador independiente y sin anticipo.",
    norma: "Criterio general de equilibrio contractual",
    propuesta: "Anticipo del 50 % al firmar y saldo dentro de 15 días tras la entrega final.",
  },
  {
    numero: "14",
    titulo: "Solución de controversias",
    nivel: "BAJO",
    texto: "Las partes intentarán una negociación directa de 10 días; de no lograrla, acudirán a mediación en Guayaquil.",
    observacion: "Cláusula habitual y equilibrada: da un plazo razonable para negociar.",
    norma: "COGEP · competencia y mediación",
    propuesta: null,
  },
] as const;

const NIVEL = {
  ALTO: { nombre: "Riesgo alto", clase: "text-red-300 bg-red-500/10 ring-red-500/30", punto: "bg-red-400", borde: "border-red-500/40" },
  MEDIO: { nombre: "Advertencia", clase: "text-amber-200 bg-amber-500/10 ring-amber-500/30", punto: "bg-amber-400", borde: "border-amber-500/40" },
  BAJO: { nombre: "Segura", clase: "text-emerald-200 bg-emerald-500/10 ring-emerald-500/30", punto: "bg-emerald-400", borde: "border-emerald-500/40" },
} as const;

/** Vista previa animada del diagnóstico por cláusula, para las pantallas de acceso. */
export default function DemoAnalisis() {
  const [activo, setActivo] = useState(0);
  const [pausado, setPausado] = useState(false);

  useEffect(() => {
    if (pausado) return;
    const intervalo = setInterval(() => setActivo((i) => (i + 1) % EJEMPLOS.length), 5000);
    return () => clearInterval(intervalo);
  }, [pausado]);

  const ejemplo = EJEMPLOS[activo];
  const nivel = NIVEL[ejemplo.nivel];

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950/50 shadow-2xl shadow-black/40 backdrop-blur"
      onMouseEnter={() => setPausado(true)} onMouseLeave={() => setPausado(false)}>
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-3">
        <div className="flex items-center gap-2.5">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
          <span className="font-mono text-[11px] font-medium tracking-[0.14em] text-slate-300 uppercase">Vista previa del diagnóstico</span>
        </div>
        <button type="button" onClick={() => setActivo((i) => (i + 1) % EJEMPLOS.length)}
          className="flex items-center gap-1.5 rounded-md border border-white/10 px-2 py-1 font-mono text-[11px] text-slate-400 hover:border-white/20 hover:text-slate-200">
          <IconoRecargar tamano={13} />Siguiente
        </button>
      </div>

      <div className="grid gap-4 p-4 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        {/* Lista de cláusulas */}
        <ul className="space-y-2">
          {EJEMPLOS.map((e, i) => {
            const n = NIVEL[e.nivel];
            const seleccionado = i === activo;
            return (
              <li key={e.numero}>
                <button type="button" onClick={() => setActivo(i)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition-colors ${
                    seleccionado ? `${n.borde} bg-white/[0.05]` : "border-white/5 hover:border-white/15"}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-slate-100">Cláusula {e.numero}</span>
                    <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wide uppercase ring-1 ${n.clase}`}>
                      {n.nombre}
                    </span>
                  </span>
                  <span className="mt-0.5 block truncate text-xs text-slate-400">{e.titulo}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {/* Detalle */}
        <div key={activo} className="aparecer relative overflow-hidden rounded-lg border border-white/10 bg-white/[0.02] p-4">
          <div className="linea-escaneo pointer-events-none absolute inset-x-0 top-0 h-full bg-linear-to-b from-transparent via-blue-400/[0.07] to-transparent" />
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-100">Cláusula {ejemplo.numero}: {ejemplo.titulo}</p>
            <span className={`h-2 w-2 shrink-0 rounded-full ${nivel.punto}`} />
          </div>
          <p className="rounded-md border border-white/5 bg-black/30 p-3 font-mono text-[11.5px] leading-relaxed text-slate-300 italic">
            “{ejemplo.texto}”
          </p>
          <p className="mt-3 text-[13px] leading-relaxed text-slate-300">
            <span className="font-semibold text-slate-100">Observación: </span>{ejemplo.observacion}
          </p>
          <p className="mt-2 flex items-center gap-2 text-xs text-blue-300">
            <IconoBaseDatos tamano={14} className="shrink-0" />{ejemplo.norma}
          </p>
          {ejemplo.propuesta && (
            <p className="mt-2 flex gap-2 text-xs leading-relaxed text-emerald-200">
              <IconoChip tamano={14} className="mt-0.5 shrink-0" />
              <span><span className="font-semibold">Propuesta de mejora: </span>{ejemplo.propuesta}</span>
            </p>
          )}
        </div>
      </div>

      <p className="border-t border-white/5 px-5 py-2.5 font-mono text-[10.5px] text-slate-500">
        Ejemplo ilustrativo · no corresponde a un contrato real
      </p>
    </div>
  );
}