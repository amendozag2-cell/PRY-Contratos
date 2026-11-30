import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, getErrorMessage } from "../api/client";
import { ESTILO_HITO, fechaCorta, textoPlazo } from "../utils/fechas";
import { IconoCalendario, IconoCheck } from "./Iconos";
import type { HitoProximo } from "../types";

/** Aviso en el panel principal: fechas clave de todos mis contratos que vencen pronto o ya vencieron. */
export default function ProximasFechas() {
  const [hitos, setHitos] = useState<HitoProximo[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<HitoProximo[]>("/hitos/proximos").then((r) => setHitos(r.data)).catch(() => {});
  }, []);

  async function cumplir(hito: HitoProximo) {
    setError("");
    try {
      await api.patch(`/contratos/${hito.id_contrato}/hitos/${hito.id_hito}`, {
        fecha_limite: hito.fecha_limite, cumplido: true,
      });
      setHitos((lista) => lista.filter((h) => h.id_hito !== hito.id_hito));
    } catch (e) {
      setError(`No se pudo marcar «${hito.descripcion}» como cumplida: ${getErrorMessage(e)}`);
    }
  }

  if (hitos.length === 0) return null;
  const vencidos = hitos.filter((h) => h.dias_restantes < 0).length;

  return (
    <section className={`card overflow-hidden border-l-[3px] ${vencidos ? "border-l-red-500" : "border-l-amber-500"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className={`grid h-8 w-8 place-items-center rounded-lg ${vencidos ? "bg-red-50 text-red-600" : "bg-amber-50 text-amber-600"}`}>
            <IconoCalendario tamano={16} />
          </span>
          <div>
            <h2 className="font-semibold text-slate-900">Próximas fechas de tus contratos</h2>
            <p className="text-xs text-slate-500">
              {hitos.length} {hitos.length === 1 ? "fecha pendiente" : "fechas pendientes"}
              {vencidos > 0 && <span className="font-medium text-red-700"> · {vencidos} vencidas</span>}
            </p>
          </div>
        </div>
      </div>
      {error && <p className="mx-5 mt-3 rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-700">{error}</p>}
      <ul className="divide-y divide-slate-100 text-sm">
        {hitos.map((h) => (
          <li key={h.id_hito} className="flex flex-wrap items-center gap-3 px-5 py-2.5 hover:bg-slate-50/80">
            <span className={`badge font-semibold ${ESTILO_HITO[h.tipo.codigo]}`}>{h.tipo.nombre}</span>
            <span className="min-w-0 flex-1 text-slate-800">
              {h.descripcion}
              <Link to={`/contratos/${h.id_contrato}`} className="ml-2 font-mono text-[11px] text-blue-700 hover:underline">{h.nombre_contrato}</Link>
            </span>
            <span className="font-mono text-xs text-slate-600">{h.fecha_limite && fechaCorta(h.fecha_limite)}</span>
            <span className={`w-32 text-right font-mono text-xs font-semibold ${h.dias_restantes < 0 ? "text-red-700" : "text-amber-700"}`}>
              {textoPlazo(h.dias_restantes)}
            </span>
            <button onClick={() => cumplir(h)} className="btn-secundario px-2.5 py-1 text-xs">
              <IconoCheck tamano={14} />Cumplido
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}