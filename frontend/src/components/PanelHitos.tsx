import { useEffect, useState } from "react";
import { api, getErrorMessage } from "../api/client";
import { ESTILO_HITO, diasHasta, enlaceGoogleCalendar, textoPlazo } from "../utils/fechas";
import type { Hito, HitosContrato } from "../types";

interface Props {
  idContrato: number;
  nombreContrato: string;
  onIrAClausula: (idClausula: number) => void;
}

/** Fechas clave del contrato: extracción con IA, corrección de fechas, cumplimiento y calendario (Avance 9.1). */
export default function PanelHitos({ idContrato, nombreContrato, onIrAClausula }: Props) {
  const [datos, setDatos] = useState<HitosContrato | null>(null);
  const [extrayendo, setExtrayendo] = useState(false);
  const [guardando, setGuardando] = useState<number | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<HitosContrato>(`/contratos/${idContrato}/hitos`)
      .then((r) => setDatos(r.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, [idContrato]);

  async function extraer() {
    setError("");
    setExtrayendo(true);
    try {
      const { data } = await api.post<HitosContrato>(`/contratos/${idContrato}/hitos`);
      setDatos(data);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setExtrayendo(false);
    }
  }

  async function actualizar(hito: Hito, cambios: Partial<Pick<Hito, "fecha_limite" | "cumplido">>) {
    setError("");
    setGuardando(hito.id_hito);
    try {
      const { data } = await api.patch<Hito>(`/contratos/${idContrato}/hitos/${hito.id_hito}`, {
        fecha_limite: cambios.fecha_limite !== undefined ? cambios.fecha_limite : hito.fecha_limite,
        cumplido: cambios.cumplido ?? hito.cumplido,
      });
      setDatos((d) => d && { ...d, hitos: d.hitos.map((h) => (h.id_hito === data.id_hito ? data : h)) });
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setGuardando(null);
    }
  }

  async function descargarCalendario() {
    try {
      const { data } = await api.get<Blob>(`/contratos/${idContrato}/hitos/calendario.ics`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `${nombreContrato.replace(/\.pdf$/i, "")} - fechas.ics`;
      enlace.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(getErrorMessage(e));
    }
  }

  const hitos = datos?.hitos ?? [];
  const conFecha = hitos.filter((h) => h.fecha_limite).length;

  return (
      <section className="card mx-6 mt-6 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-800">Fechas clave</h2>
        <div className="flex flex-wrap gap-2 text-sm">
          {conFecha > 0 && (
            <button onClick={descargarCalendario}
              className="rounded-lg px-3 py-1 text-slate-600 hover:bg-slate-50"
              title="Descarga un archivo .ics con todas las fechas para Outlook o el calendario del celular">
              Outlook / otro calendario
            </button>
          )}
          <button onClick={extraer} disabled={extrayendo}
            className="rounded-lg border border-blue-300 px-3 py-1 text-blue-700 hover:bg-blue-50 disabled:opacity-60"
            title={hitos.length ? "Vuelve a leer el contrato (reemplaza las fechas actuales)" : undefined}>
            {extrayendo ? "Buscando fechas..." : hitos.length ? "Volver a buscar" : "Buscar fechas clave"}
          </button>
        </div>
      </div>

      {error && <p className="mb-3 rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {!datos ? (
        <p className="text-sm text-slate-500">Cargando...</p>
      ) : hitos.length === 0 ? (
        <p className="text-sm text-slate-500">
          El sistema puede leer el contrato y listar los pagos, entregas, vencimientos y renovaciones, para avisarte antes de
          cada fecha.
        </p>
      ) : (
        <>
          <ul className="divide-y rounded-lg border text-sm">
            {hitos.map((h) => {
              const dias = h.fecha_limite ? diasHasta(h.fecha_limite) : null;
              const urgente = !h.cumplido && dias !== null && dias <= datos.dias_alerta;
              return (
                <li key={h.id_hito} className={`flex flex-wrap items-center gap-3 px-3 py-2 ${h.cumplido ? "opacity-60" : ""}`}>
                  <input type="checkbox" checked={h.cumplido} disabled={guardando === h.id_hito}
                    onChange={(e) => actualizar(h, { cumplido: e.target.checked })}
                    aria-label="Marcar como cumplido" title="Marcar como cumplido" />
                  <span className={`rounded px-2 py-0.5 text-xs font-semibold ${ESTILO_HITO[h.tipo.codigo]}`}>{h.tipo.nombre}</span>
                  <span className={`min-w-0 flex-1 ${h.cumplido ? "line-through" : "text-slate-800"}`}>
                    {h.descripcion}
                    <button onClick={() => onIrAClausula(h.id_clausula)} className="ml-2 text-xs text-blue-700 hover:underline">
                      cláusula #{h.numero_clausula}
                    </button>
                  </span>
                  <input type="date" value={h.fecha_limite ?? ""} disabled={guardando === h.id_hito}
                    onChange={(e) => actualizar(h, { fecha_limite: e.target.value || null })}
                    className="rounded border border-slate-300 px-2 py-1 text-sm tabular-nums" aria-label="Fecha límite" />
                  {h.fecha_limite && !h.cumplido ? (
                    <a href={enlaceGoogleCalendar({ ...h, fecha_limite: h.fecha_limite }, nombreContrato)}
                      target="_blank" rel="noopener noreferrer"
                      className="w-[124px] rounded border border-slate-300 py-1 text-center text-xs text-slate-700 hover:bg-slate-50"
                      title="Abre Google Calendar con este evento ya lleno; solo pulsa Guardar">
                      + Google Calendar
                    </a>
                  ) : (
                    <span className="w-[124px]" aria-hidden />
                  )}
                  <span className={`w-36 text-right text-xs tabular-nums ${urgente ? "font-semibold text-red-700" : "text-slate-500"}`}>
                    {h.cumplido ? "Cumplido" : dias === null ? "Sin fecha exacta" : textoPlazo(dias)}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-slate-500">
            Las fechas relativas ("30 días después de la entrega") quedan sin fecha: complétalas para recibir el aviso
            {` ${datos.dias_alerta}`} días antes. Con "+ Google Calendar" el evento se abre ya lleno en tu calendario de
            Google; solo pulsa Guardar. Revisa siempre las fechas contra el contrato.
          </p>
        </>
      )}
    </section>
  );
}