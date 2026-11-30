import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../api/client";
import { validarCorreo } from "../utils/correo";
import type { CodigoTonoCorreo, CorreoNegociacion } from "../types";

type Servicio = "GMAIL" | "OUTLOOK";
type CuentaOutlook = "PERSONAL" | "TRABAJO";

const CLAVE_CUENTA_OUTLOOK = "cuenta_outlook";
/** Largo máximo prudente de la dirección web; si el mensaje no cabe, se pega desde el portapapeles. */
const MAX_URL = 7500;

const SERVICIOS: Record<Servicio, { nombre: string; color: string; fondo: string }> = {
  GMAIL: { nombre: "Gmail", color: "#ea4335", fondo: "rgb(234 67 53 / 0.1)" },
  OUTLOOK: { nombre: "Outlook", color: "#0f6cbd", fondo: "rgb(15 108 189 / 0.12)" },
};

/** Sobre con el color del servicio (ícono genérico, no el logotipo oficial). */
function IconoServicio({ servicio, tamano = 22 }: { servicio: Servicio; tamano?: number }) {
  const { color, fondo } = SERVICIOS[servicio];
  return (
    <span className="grid shrink-0 place-items-center rounded-lg" style={{ width: tamano + 14, height: tamano + 14, backgroundColor: fondo }}>
      <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9}
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        {servicio === "GMAIL" ? <path d="M3.5 6.5l8.5 6.5 8.5-6.5" /> : <><path d="M3.5 7l8.5 6 8.5-6" /><path d="M3 16.5l6-4.5M21 16.5l-6-4.5" /></>}
      </svg>
    </span>
  );
}

/** Dirección web que abre la ventana de «Redactar» del servicio con el correo ya escrito. */
function urlRedactar(servicio: Servicio, cuenta: CuentaOutlook, para: string, asunto: string, cuerpo: string) {
  const e = encodeURIComponent;
  if (servicio === "GMAIL") {
    return `https://mail.google.com/mail/?view=cm&fs=1&to=${e(para)}&su=${e(asunto)}&body=${e(cuerpo)}`;
  }
  const base = cuenta === "PERSONAL"
    ? "https://outlook.live.com/mail/0/deeplink/compose"
    : "https://outlook.office.com/mail/deeplink/compose";
  return `${base}?to=${e(para)}&subject=${e(asunto)}&body=${e(cuerpo)}`;
}

interface Props {
  abierto: boolean;
  idContrato: number;
  /** Hay condiciones acordadas que el contrato no recoge del todo. */
  hayCondiciones: boolean;
  onCerrar: () => void;
}

/** Redacta el correo para pedir a la otra parte los cambios del contrato. El usuario lo copia y lo envía. */
export default function ModalCorreo({ abierto, idContrato, hayCondiciones, onCerrar }: Props) {
  const [destinatario, setDestinatario] = useState("");
  const [tono, setTono] = useState<CodigoTonoCorreo>("FORMAL");
  const [advertencias, setAdvertencias] = useState(false);
  const [condiciones, setCondiciones] = useState(true);
  const [redactando, setRedactando] = useState(false);
  const [correo, setCorreo] = useState<CorreoNegociacion | null>(null);
  const [anteriores, setAnteriores] = useState<CorreoNegociacion[]>([]);
  const [copiado, setCopiado] = useState("");
  // Envío por Gmail u Outlook en la web
  const [correoPara, setCorreoPara] = useState("");
  const [servicio, setServicio] = useState<Servicio | null>(null);
  const [cuentaOutlook, setCuentaOutlook] = useState<CuentaOutlook>(() => {
    try {
      return localStorage.getItem(CLAVE_CUENTA_OUTLOOK) === "TRABAJO" ? "TRABAJO" : "PERSONAL";
    } catch {
      return "PERSONAL";
    }
  });
  const [error, setError] = useState("");
  const cerrar = useRef(onCerrar);
  const servicioActual = useRef<Servicio | null>(null);
  useEffect(() => {
    cerrar.current = onCerrar;
    servicioActual.current = servicio;
  });

  useEffect(() => {
    if (!abierto) return;
    setError("");
    api.get<CorreoNegociacion[]>(`/contratos/${idContrato}/correos`)
      .then((r) => {
        setAnteriores(r.data);
        setCorreo((actual) => actual ?? r.data[0] ?? null);
      })
      .catch(() => {});
  }, [abierto, idContrato]);

  useEffect(() => {
    if (!abierto) return;
    function alPresionar(e: KeyboardEvent) {
      if (e.key !== "Escape" || redactando) return;
      // Escape cierra primero la confirmación de envío y luego el modal del correo
      if (servicioActual.current) setServicio(null);
      else cerrar.current();
    }
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, [abierto, redactando]);

  if (!abierto) return null;

  async function redactar() {
    setError("");
    setRedactando(true);
    try {
      const { data } = await api.post<CorreoNegociacion>(`/contratos/${idContrato}/correos`, {
        destinatario: destinatario.trim() || null,
        tono,
        incluir_advertencias: advertencias,
        incluir_condiciones: condiciones,
      });
      setCorreo(data);
      setAnteriores((lista) => [data, ...lista]);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setRedactando(false);
    }
  }

  async function copiar(texto: string, que: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(que);
      setTimeout(() => setCopiado(""), 2000);
    } catch {
      setError("No se pudo copiar. Selecciona el texto y cópialo manualmente.");
    }
  }

  const paraValido = correoPara.trim() === "" || validarCorreo(correoPara).valido;
  const resultadoPara = validarCorreo(correoPara);

  /** Abre Gmail u Outlook en una pestaña nueva con el correo listo y deja el mensaje copiado por si acaso. */
  async function abrirServicio() {
    if (!correo || !servicio) return;
    const para = correoPara.trim().toLowerCase();
    let url = urlRedactar(servicio, cuentaOutlook, para, correo.asunto, correo.cuerpo);
    const largo = url.length > MAX_URL;
    if (largo) url = urlRedactar(servicio, cuentaOutlook, para, correo.asunto, "");
    // Se abre primero (dentro del clic) para que el navegador no lo bloquee como ventana emergente
    window.open(url, "_blank", "noopener,noreferrer");
    try {
      await navigator.clipboard.writeText(correo.cuerpo);
    } catch {
      /* si no se puede copiar, el mensaje igual va en la dirección (salvo que sea muy largo) */
    }
    if (servicio === "OUTLOOK") {
      try {
        localStorage.setItem(CLAVE_CUENTA_OUTLOOK, cuentaOutlook);
      } catch {
        /* sin almacenamiento */
      }
    }
    setServicio(null);
    setCopiado(largo ? "largo" : "enviado");
    setTimeout(() => setCopiado(""), 6000);
  }

  const largoActual = correo
    ? urlRedactar(servicio ?? "GMAIL", cuentaOutlook, correoPara.trim(), correo.asunto, correo.cuerpo).length > MAX_URL
    : false;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !redactando) onCerrar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="correo-titulo"
        className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-6 py-4">
          <h2 id="correo-titulo" className="text-lg font-semibold text-slate-800">Correo para negociar el contrato</h2>
          <button onClick={onCerrar} disabled={redactando} aria-label="Cerrar"
            className="rounded-lg px-2 py-1 text-slate-500 hover:bg-slate-100">✕</button>
        </div>

        <div className="space-y-5 overflow-y-auto px-6 py-5">
          {/* Opciones */}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="font-medium text-slate-700">Dirigido a (opcional)</span>
              <input value={destinatario} onChange={(e) => setDestinatario(e.target.value)} maxLength={150}
                placeholder="Ej.: Ing. Carlos Pérez, gerente de Comercial XYZ"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none" />
            </label>
            <fieldset className="text-sm">
              <legend className="font-medium text-slate-700">Tono</legend>
              <div className="mt-1 flex gap-2">
                {(["FORMAL", "CORDIAL"] as const).map((t) => (
                  <button key={t} type="button" onClick={() => setTono(t)}
                    className={`flex-1 rounded-lg border px-3 py-2 ${tono === t ? "border-blue-600 bg-blue-50 text-blue-800" : "border-slate-300 hover:bg-slate-50"}`}>
                    {t === "FORMAL" ? "Formal" : "Cordial"}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="space-y-2 text-sm text-slate-700">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={advertencias} onChange={(e) => setAdvertencias(e.target.checked)} />
              Incluir también las cláusulas con advertencia (riesgo medio)
            </label>
            {hayCondiciones && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={condiciones} onChange={(e) => setCondiciones(e.target.checked)} />
                Pedir que se incluyan las condiciones acordadas que faltan en el contrato
              </label>
            )}
            <p className="text-xs text-slate-500">
              Se piden los cambios de las cláusulas de riesgo alto con su propuesta de mejora (o el texto acordado).
              Las que la otra parte ya rechazó no se vuelven a pedir.
            </p>
          </div>
          <button onClick={redactar} disabled={redactando}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-60">
            {redactando ? "Redactando correo..." : correo ? "Redactar otra versión" : "Redactar correo"}
          </button>
          {error && <p className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}

          {/* Resultado */}
          {correo && (
            <div className="space-y-3 rounded-xl border bg-slate-50 p-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Asunto</span>
                  <button onClick={() => copiar(correo.asunto, "asunto")} className="text-xs text-blue-700 hover:underline">
                    {copiado === "asunto" ? "¡Copiado!" : "Copiar asunto"}
                  </button>
                </div>
                <p className="mt-1 font-medium text-slate-800">{correo.asunto}</p>
              </div>
              <div>
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Mensaje</span>
                <p className="mt-1 max-h-80 overflow-y-auto whitespace-pre-line rounded-lg bg-white p-3 text-sm text-slate-800">
                  {correo.cuerpo}
                </p>
              </div>
              {/* Envío */}
              <div className="space-y-3 border-t border-slate-200 pt-3">
                <label className="block text-sm">
                  <span className="font-medium text-slate-700">Correo de la otra parte <span className="font-normal text-slate-400">(opcional)</span></span>
                  <input type="email" value={correoPara} onChange={(e) => setCorreoPara(e.target.value)}
                    onBlur={() => setCorreoPara((v) => v.trim())} placeholder="nombre@empresa.com" maxLength={254}
                    aria-invalid={!paraValido}
                    className={`mt-1 w-full rounded-lg border bg-white px-3 py-2 focus:outline-none ${
                      paraValido ? "border-slate-300 focus:border-blue-500" : "border-red-400"}`} />
                  {!paraValido && (
                    <span className="mt-1 flex flex-wrap gap-x-1.5 text-xs text-red-700">
                      {resultadoPara.mensaje}
                      {resultadoPara.sugerencia && (
                        <button type="button" onClick={() => setCorreoPara(resultadoPara.sugerencia!)} className="font-medium underline">
                          ¿Quisiste decir {resultadoPara.sugerencia}?
                        </button>
                      )}
                    </span>
                  )}
                </label>

                <div>
                  <p className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Enviar con</p>
                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    {(["GMAIL", "OUTLOOK"] as const).map((sv) => (
                      <button key={sv} onClick={() => setServicio(sv)} disabled={!paraValido}
                        className="group flex items-center gap-3 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-slate-400 hover:shadow-md disabled:opacity-50">
                        <IconoServicio servicio={sv} />
                        <span>
                          <span className="block text-sm font-semibold text-slate-800">{SERVICIOS[sv].nombre}</span>
                          <span className="block text-xs text-slate-500">Abrir con el correo listo</span>
                        </span>
                        <span className="ml-auto text-slate-400 transition-transform group-hover:translate-x-0.5">→</span>
                      </button>
                    ))}
                    <button onClick={() => copiar(correo.cuerpo, "cuerpo")}
                      className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                      {copiado === "cuerpo" ? "¡Copiado!" : "Copiar mensaje"}
                    </button>
                  </div>
                </div>

                {copiado === "enviado" && (
                  <p className="rounded-lg bg-green-50 p-2.5 text-xs text-green-800">
                    Se abrió una pestaña nueva con el correo listo. Revísalo y pulsa «Enviar». El mensaje también quedó copiado.
                  </p>
                )}
                {copiado === "largo" && (
                  <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-800">
                    El mensaje es muy largo para enviarlo en la dirección web: se abrió el correo con el asunto y el mensaje
                    quedó copiado. Haz clic en el cuerpo del correo y pega con Ctrl + V.
                  </p>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Revisa y ajusta el texto antes de enviarlo. Es una ayuda para negociar y no constituye asesoría legal.
              </p>
            </div>
          )}

          {/* Historial */}
          {anteriores.length > 1 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-slate-600">Correos anteriores ({anteriores.length})</summary>
              <ul className="mt-2 divide-y rounded-lg border">
                {anteriores.map((c) => (
                  <li key={c.id_correo}>
                    <button onClick={() => setCorreo(c)}
                      className={`w-full px-3 py-2 text-left hover:bg-slate-50 ${correo?.id_correo === c.id_correo ? "bg-blue-50" : ""}`}>
                      <span className="block truncate font-medium text-slate-800">{c.asunto}</span>
                      <span className="text-xs text-slate-500">
                        {new Date(c.fecha_creacion).toLocaleString("es-EC")} · {c.tono.nombre}
                        {c.destinatario && ` · ${c.destinatario}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>

      {/* Confirmación antes de abrir Gmail u Outlook */}
      {servicio && correo && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setServicio(null); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="envio-titulo"
            className="aparecer w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center gap-3">
              <IconoServicio servicio={servicio} tamano={24} />
              <div>
                <h3 id="envio-titulo" className="font-semibold text-slate-900">Abrir en {SERVICIOS[servicio].nombre}</h3>
                <p className="text-xs text-slate-500">Se abrirá en una pestaña nueva de tu navegador</p>
              </div>
            </div>

            <dl className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-slate-500">Para</dt>
                <dd className="min-w-0 truncate font-medium text-slate-800">{correoPara.trim() || "Lo escribes en el correo"}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-slate-500">Asunto</dt>
                <dd className="min-w-0 truncate font-medium text-slate-800">{correo.asunto}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-slate-500">Mensaje</dt>
                <dd className="text-slate-700">{correo.cuerpo.length.toLocaleString("es-EC")} caracteres{largoActual ? " · se pegará con Ctrl + V" : ""}</dd>
              </div>
            </dl>

            {servicio === "OUTLOOK" && (
              <fieldset className="mt-4">
                <legend className="mb-2 text-sm font-medium text-slate-700">¿Qué cuenta de Outlook usas?</legend>
                <div className="grid gap-2">
                  {([
                    ["PERSONAL", "Personal", "Hotmail, Outlook.com o Live"],
                    ["TRABAJO", "Trabajo o universidad", "Microsoft 365 (por ejemplo, @unemi.edu.ec)"],
                  ] as const).map(([valor, titulo, detalle]) => (
                    <label key={valor}
                      className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm ${
                        cuentaOutlook === valor ? "border-blue-500 bg-blue-50" : "border-slate-300 hover:bg-slate-50"}`}>
                      <input type="radio" name="cuenta_outlook" checked={cuentaOutlook === valor} onChange={() => setCuentaOutlook(valor)} />
                      <span>
                        <span className="block font-medium text-slate-800">{titulo}</span>
                        <span className="block text-xs text-slate-500">{detalle}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <p className="mt-4 text-xs leading-relaxed text-slate-500">
              El asunto y el mensaje se escriben solos; tú solo revisas y pulsas «Enviar». Si no has iniciado sesión,
              {" "}{SERVICIOS[servicio].nombre} te la pedirá primero. Además, el mensaje queda copiado por si lo necesitas.
            </p>

            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setServicio(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                Cancelar
              </button>
              <button onClick={abrirServicio} autoFocus
                className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white hover:brightness-110"
                style={{ backgroundColor: SERVICIOS[servicio].color }}>
                Abrir {SERVICIOS[servicio].nombre}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}