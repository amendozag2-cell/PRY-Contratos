import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { api, getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import CargaContrato from "../components/CargaContrato";
import ProximasFechas from "../components/ProximasFechas";
import { EncabezadoPagina } from "../components/Layout";
import { IconoAlerta, IconoArchivo, IconoBuscar, IconoCapas, IconoCheck } from "../components/Iconos";
import type { Contrato, EstadoAnalisis } from "../types";

const ESTADOS: Record<EstadoAnalisis, { nombre: string; punto: string; texto: string }> = {
  CARGADO: { nombre: "Cargado", punto: "bg-slate-400", texto: "text-slate-600" },
  PROCESANDO: { nombre: "Procesando", punto: "bg-blue-500 animate-pulse", texto: "text-blue-700" },
  ANALIZADO: { nombre: "Analizado", punto: "bg-emerald-500", texto: "text-emerald-700" },
  ERROR: { nombre: "Error", punto: "bg-red-500", texto: "text-red-700" },
};

/** Nivel del puntaje global: 0-33 bajo, 34-66 medio, 67-100 alto. */
function nivelPuntaje(puntaje: number) {
  if (puntaje >= 67) return { barra: "bg-red-500", texto: "text-red-700", nombre: "Alto" };
  if (puntaje >= 34) return { barra: "bg-amber-500", texto: "text-amber-700", nombre: "Medio" };
  return { barra: "bg-emerald-500", texto: "text-emerald-700", nombre: "Bajo" };
}

function Indicador({ etiqueta, valor, detalle, icono }: { etiqueta: string; valor: ReactNode; detalle?: ReactNode; icono: ReactNode }) {
  return (
    <div className="card flex items-start justify-between gap-3 p-4">
      <div className="min-w-0">
        <p className="kicker">{etiqueta}</p>
        <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 tabular-nums">{valor}</p>
        {detalle && <p className="mt-1 truncate text-xs text-slate-500">{detalle}</p>}
      </div>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500">{icono}</span>
    </div>
  );
}

export default function DashboardPage() {
  const { usuario } = useAuth();
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [busqueda, setBusqueda] = useState("");

  useEffect(() => {
    api.get<Contrato[]>("/contratos")
      .then(({ data }) => setContratos(data))
      .catch((err) => setError(getErrorMessage(err)))
      .finally(() => setCargando(false));
  }, []);

  const resumen = useMemo(() => {
    const analizados = contratos.filter((c) => c.puntaje_riesgo_global !== null);
    const puntajes = analizados.map((c) => Number(c.puntaje_riesgo_global));
    return {
      analizados: analizados.length,
      promedio: puntajes.length ? puntajes.reduce((a, b) => a + b, 0) / puntajes.length : null,
      altos: puntajes.filter((p) => p >= 67).length,
      clausulas: contratos.reduce((s, c) => s + c.numero_clausulas, 0),
    };
  }, [contratos]);

  const filtrados = contratos.filter((c) =>
    `${c.nombre_archivo} ${c.tipo_contrato ?? ""}`.toLowerCase().includes(busqueda.trim().toLowerCase()));

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Análisis" }, { texto: "Panel de contratos" }]}
        titulo={`Hola, ${usuario?.nombres.split(" ")[0] ?? ""}`}
        descripcion="Carga un contrato para detectar cláusulas riesgosas, negociar cambios y firmar la versión final."
      />

      <div className="space-y-6 px-6 py-6">
        {/* Indicadores */}
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Indicadores">
          <Indicador etiqueta="Contratos" valor={contratos.length} detalle={`${resumen.analizados} analizados`}
            icono={<IconoArchivo />} />
          <Indicador etiqueta="Riesgo promedio" icono={<IconoCapas />}
            valor={resumen.promedio === null ? "—" : <>{resumen.promedio.toFixed(0)}<span className="text-sm font-normal text-slate-400"> /100</span></>}
            detalle={resumen.promedio === null ? "Sin análisis todavía" : `Nivel ${nivelPuntaje(resumen.promedio).nombre.toLowerCase()}`} />
          <Indicador etiqueta="Riesgo alto" valor={resumen.altos} icono={<IconoAlerta />}
            detalle={resumen.altos ? "Revísalos antes de firmar" : "Ningún contrato en nivel alto"} />
          <Indicador etiqueta="Cláusulas evaluadas" valor={resumen.clausulas.toLocaleString("es-EC")} icono={<IconoCheck />}
            detalle="Segmentadas automáticamente" />
        </section>

        <ProximasFechas />

        <CargaContrato />

        {/* Historial */}
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="font-semibold text-slate-900">Historial de contratos</h2>
              <p className="text-xs text-slate-500">{contratos.length} {contratos.length === 1 ? "registro" : "registros"}</p>
            </div>
            {contratos.length > 0 && (
              <div className="relative w-full sm:w-72">
                <IconoBuscar tamano={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
                <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por archivo o tipo"
                  aria-label="Buscar contratos" className="campo py-1.5 pl-9" />
              </div>
            )}
          </div>

          {error && <p className="m-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          <div className="overflow-x-auto">
            {cargando ? (
              <p className="p-10 text-center text-sm text-slate-500">Cargando contratos...</p>
            ) : contratos.length === 0 ? (
              <div className="p-12 text-center">
                <span className="mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400"><IconoArchivo /></span>
                <p className="font-medium text-slate-700">Aún no has cargado contratos</p>
                <p className="text-sm text-slate-500">Sube tu primer PDF en el formulario de arriba.</p>
              </div>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="px-5 py-2.5">Archivo</th>
                    <th className="px-3 py-2.5">Tipo</th>
                    <th className="px-3 py-2.5 text-right">Págs.</th>
                    <th className="px-3 py-2.5 text-right">Cláusulas</th>
                    <th className="px-3 py-2.5">Estado</th>
                    <th className="px-3 py-2.5">Riesgo global</th>
                    <th className="px-5 py-2.5 text-right">Fecha</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtrados.map((c) => {
                    const estado = ESTADOS[c.estado_analisis];
                    const puntaje = c.puntaje_riesgo_global !== null ? Number(c.puntaje_riesgo_global) : null;
                    const nivel = puntaje !== null ? nivelPuntaje(puntaje) : null;
                    return (
                      <tr key={c.id_contrato} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-slate-200 bg-white text-slate-400">
                              <IconoArchivo tamano={16} />
                            </span>
                            <div className="min-w-0">
                              <Link to={`/contratos/${c.id_contrato}`} className="block truncate font-medium text-slate-900 hover:text-blue-700">
                                {c.nombre_archivo}
                              </Link>
                              <span className="font-mono text-[11px] text-slate-400">
                                ID {String(c.id_contrato).padStart(5, "0")}{c.es_escaneado && " · OCR"}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-slate-600">{c.tipo_contrato ?? "—"}</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-600">{c.numero_paginas ?? "—"}</td>
                        <td className="px-3 py-3 text-right font-mono text-slate-600">{c.numero_clausulas}</td>
                        <td className="px-3 py-3">
                          <span className={`inline-flex items-center gap-2 text-xs font-medium ${estado?.texto ?? "text-slate-600"}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${estado?.punto ?? "bg-slate-400"}`} />
                            {estado?.nombre ?? c.estado_analisis}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          {puntaje !== null && nivel ? (
                            <div className="flex items-center gap-2.5" title={`Riesgo ${nivel.nombre.toLowerCase()}`}>
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                                <div className={`h-full rounded-full ${nivel.barra}`} style={{ width: `${Math.max(4, puntaje)}%` }} />
                              </div>
                              <span className={`w-7 font-mono text-xs font-semibold ${nivel.texto}`}>{puntaje.toFixed(0)}</span>
                            </div>
                          ) : <span className="text-slate-400">—</span>}
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-xs text-slate-500">
                          {new Date(c.fecha_creacion).toLocaleDateString("es-EC")}
                        </td>
                      </tr>
                    );
                  })}
                  {filtrados.length === 0 && (
                    <tr><td colSpan={7} className="p-8 text-center text-sm text-slate-500">Ningún contrato coincide con «{busqueda}».</td></tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>
    </>
  );
}