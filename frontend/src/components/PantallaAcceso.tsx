import type { ReactNode } from "react";
import { Link } from "react-router";
import DemoAnalisis from "./DemoAnalisis";
import { IconoActividad, IconoCandado, IconoEscudo, IconoRayo } from "./Iconos";

/** Logotipo para fondo oscuro. */
function MarcaAcceso() {
  return (
    <div className="flex items-center gap-3">
      <span className="grid h-11 w-11 place-items-center rounded-xl bg-linear-to-br from-blue-500 to-indigo-700 text-white shadow-lg shadow-blue-900/40 ring-1 ring-white/15">
        <IconoEscudo tamano={22} />
      </span>
      <span className="leading-tight">
        <span className="flex items-center gap-2 text-lg font-semibold tracking-tight text-white">
          Riesgo Contractual
          <span className="rounded border border-blue-400/30 bg-blue-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-300">RAG + LLM</span>
        </span>
        <span className="block font-mono text-[10.5px] tracking-[0.16em] text-slate-500">ANÁLISIS DE CONTRATOS · ECUADOR</span>
      </span>
    </div>
  );
}

/**
 * Pantallas de inicio de sesión y registro: a la izquierda la presentación del sistema con una
 * vista previa del diagnóstico; a la derecha el formulario con pestañas.
 */
export default function PantallaAcceso({ pestana, titulo, descripcion, children }: {
  pestana: "login" | "registro" | null;
  titulo: string;
  descripcion: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#070d1a] text-slate-300">
      <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* Presentación */}
        <aside className="reticula relative hidden overflow-hidden border-r border-white/5 lg:flex lg:flex-col lg:justify-between lg:gap-10 lg:px-12 lg:py-10 xl:px-16">
          <div className="pointer-events-none absolute -top-48 -left-40 h-[34rem] w-[34rem] rounded-full bg-blue-600/15 blur-3xl" />
          <div className="pointer-events-none absolute right-0 bottom-0 h-80 w-80 rounded-full bg-indigo-600/10 blur-3xl" />

          <MarcaAcceso />

          <div className="relative max-w-2xl">
            <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-blue-400/20 bg-blue-500/10 px-3 py-1 text-xs font-medium text-blue-300">
              <IconoRayo tamano={13} />Inteligencia artificial aplicada a contratos de servicios
            </span>
            <h2 className="text-4xl leading-[1.08] font-semibold tracking-tight text-white xl:text-5xl">
              Revisa tus contratos con la{" "}
              <span className="bg-linear-to-r from-blue-400 via-indigo-300 to-violet-300 bg-clip-text text-transparent">normativa ecuatoriana.</span>
            </h2>
            <p className="mt-5 max-w-xl text-[15px] leading-relaxed text-slate-400">
              Detecta cláusulas riesgosas, verifica que el contrato recoja lo que acordaste y negocia los cambios antes de
              firmar. Cada observación se apoya en las normas del corpus legal.
            </p>
          </div>

          <div className="relative max-w-2xl">
            <DemoAnalisis />
          </div>

          <p className="relative font-mono text-[10.5px] tracking-wider text-slate-600">
            HERRAMIENTA DE APOYO · NO CONSTITUYE ASESORÍA LEGAL
          </p>
        </aside>

        {/* Formulario */}
        <main className="relative flex flex-col justify-center px-6 py-10 sm:px-10 xl:px-16">
          <div className="mx-auto w-full max-w-[440px]">
            <div className="mb-8 lg:hidden"><MarcaAcceso /></div>

            {pestana && (
              <nav className="mb-8 grid grid-cols-2 rounded-xl border border-white/10 bg-white/[0.03] p-1" aria-label="Acceso">
                {([["login", "/login", "Iniciar sesión"], ["registro", "/register", "Crear cuenta"]] as const).map(([clave, ruta, texto]) => (
                  <Link key={clave} to={ruta} aria-current={pestana === clave ? "page" : undefined}
                    className={`rounded-lg py-2 text-center text-sm font-semibold transition-colors ${
                      pestana === clave ? "bg-blue-600 text-white shadow-md shadow-blue-900/40" : "text-slate-400 hover:text-slate-200"}`}>
                    {texto}
                  </Link>
                ))}
              </nav>
            )}

            <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-white">{titulo}</h1>
            <p className="mt-1.5 mb-7 text-sm text-slate-400">{descripcion}</p>

            {children}

            <ul className="mt-8 grid grid-cols-3 gap-2 border-t border-white/10 pt-5 text-[11.5px] text-slate-500">
              <li className="flex items-center gap-1.5"><IconoCandado tamano={14} className="text-emerald-400" />Contraseñas con bcrypt</li>
              <li className="flex items-center gap-1.5"><IconoEscudo tamano={14} className="text-emerald-400" />Sesión con token JWT</li>
              <li className="flex items-center gap-1.5"><IconoActividad tamano={14} className="text-emerald-400" />Accesos auditados</li>
            </ul>
          </div>
        </main>
      </div>
    </div>
  );
}

/** Mensaje de error o aviso sobre fondo oscuro. */
export function AvisoAcceso({ tipo, children }: { tipo: "error" | "aviso"; children: ReactNode }) {
  return (
    <p role={tipo === "error" ? "alert" : "status"}
      className={`rounded-lg border p-3 text-sm ${
        tipo === "error" ? "border-red-500/30 bg-red-500/10 text-red-200" : "border-amber-500/30 bg-amber-500/10 text-amber-100"}`}>
      {children}
    </p>
  );
}