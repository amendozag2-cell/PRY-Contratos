import { useState } from "react";
import { COLOR_NEUTRO, conAlfa } from "../utils/colores";
import type { ClausulaContrato, CodigoNivel, Condicion } from "../types";

/** Qué significa cada nivel del semáforo para el usuario. */
const SIGNIFICADO: Record<CodigoNivel, string> = {
  ALTO: "Puede perjudicarte de forma grave. Conviene negociarla antes de firmar.",
  MEDIO: "Es ambigua o algo desfavorable. Conviene aclararla.",
  BAJO: "Es equilibrada o meramente formal.",
};

interface Props {
  clausula: ClausulaContrato;
  /** Condiciones que el usuario dijo haber acordado y que el análisis relacionó con esta cláusula. */
  condiciones: Condicion[];
  analizado: boolean;
  onRedactarCorreo: () => void;
}

/** Observación del análisis y siguiente paso sugerido para la cláusula seleccionada. */
export default function DetalleClausula({ clausula, condiciones, analizado, onRedactarCorreo }: Props) {
  const [copiado, setCopiado] = useState(false);
  const nivel = clausula.nivel_riesgo;
  const color = nivel?.color_hex ?? COLOR_NEUTRO;
  const cp = clausula.contrapropuesta;

  async function copiar() {
    if (!clausula.explicacion) return;
    try {
      await navigator.clipboard.writeText(clausula.explicacion);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* el usuario puede seleccionar el texto */
    }
  }

  // Siguiente paso según en qué punto de la negociación está la cláusula
  let paso: { texto: string; accion?: { etiqueta: string; onClick: () => void } } | null = null;
  if (analizado && nivel) {
    if (nivel.codigo === "BAJO") paso = { texto: "No requiere acciones." };
    else if (!cp) paso = { texto: "Pide una redacción alternativa con el botón de abajo y propónsela a la otra parte." };
    else if (cp.estado.codigo === "GENERADA")
      paso = { texto: "Envía la propuesta a la otra parte y registra aquí lo que responda.",
               accion: { etiqueta: "Redactar correo", onClick: onRedactarCorreo } };
    else if (cp.estado.codigo === "RECHAZADA")
      paso = { texto: "La otra parte no aceptó el cambio. Evalúa si puedes firmar asumiendo este riesgo." };
    else paso = { texto: "Cambio acordado. Al firmar, el sistema comprobará que esté en la versión final." };
  }

  return (
    <div className="space-y-3 px-4 pb-4">
      {/* Observación */}
      {clausula.explicacion && (
        <div className="rounded-lg border p-3" style={{ borderColor: conAlfa(color, 0.35), backgroundColor: conAlfa(color, 0.05) }}>
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide" style={{ color }}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8h.01M11 12h1v4h1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Observación del análisis
            </p>
            <button onClick={copiar} className="text-xs text-slate-500 hover:text-blue-700">
              {copiado ? "¡Copiada!" : "Copiar"}
            </button>
          </div>
          <p className="text-sm text-slate-800">{clausula.explicacion}</p>
          {nivel && (
            <p className="mt-2 text-xs text-slate-600">
              <span className="font-semibold" style={{ color }}>{nivel.nombre}:</span> {SIGNIFICADO[nivel.codigo]}
              {clausula.categoria_riesgo && <> Tema: <span className="font-medium">{clausula.categoria_riesgo.nombre}</span>.</>}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-500">
            {clausula.fundamentos.length > 0
              ? `Respaldada en ${clausula.fundamentos.length} ${clausula.fundamentos.length === 1 ? "norma" : "normas"} del corpus legal (detalle abajo).`
              : "Evaluada con criterios generales de equidad: el corpus legal no tiene normas sobre este tema."}
          </p>
        </div>
      )}

      {/* Siguiente paso */}
      {paso && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Siguiente paso</span>
          <span className="min-w-0 flex-1 text-slate-700">{paso.texto}</span>
          {paso.accion && (
            <button onClick={paso.accion.onClick}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs hover:bg-slate-50">
              {paso.accion.etiqueta}
            </button>
          )}
        </div>
      )}

      {/* Lo que el usuario dijo que acordaron sobre esta cláusula */}
      {condiciones.length > 0 && (
        <div className="rounded-lg border p-3 text-sm">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Lo que acordaste sobre este punto</p>
          <ul className="space-y-2">
            {condiciones.map((k) => (
              <li key={k.numero_orden}>
                <span className="mr-2 rounded-full px-2 py-0.5 text-xs font-semibold text-white" style={{ backgroundColor: k.cobertura.color_hex }}>
                  {k.cobertura.nombre}
                </span>
                <span className="font-medium text-slate-800">{k.descripcion}</span>
                {k.explicacion && <p className="mt-0.5 text-slate-600">{k.explicacion}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      <p className="hidden text-xs text-slate-400 lg:block">
        El texto de la cláusula está resaltado en la página {clausula.numero_pagina} del contrato, a la derecha →
      </p>
    </div>
  );
}