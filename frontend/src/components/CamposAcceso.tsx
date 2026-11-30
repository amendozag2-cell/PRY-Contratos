import { useState, type ReactNode } from "react";
import { validarCorreo } from "../utils/correo";
import { IconoAlerta, IconoCandado, IconoCheck, IconoCorreo, IconoEdificio, IconoOjo, IconoOjoCerrado, IconoUsuario } from "./Iconos";

function ConIcono({ icono, children }: { icono: ReactNode; children: ReactNode }) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-500">{icono}</span>
      {children}
    </div>
  );
}

/**
 * Correo con validación completa: muestra el error al salir del campo (o al intentar enviar)
 * y, si el dominio parece mal escrito, ofrece la corrección con un clic.
 */
export function CampoCorreo({ valor, onCambio, mostrarError, autoComplete = "email" }: {
  valor: string;
  onCambio: (correo: string) => void;
  /** true después de intentar enviar el formulario. */
  mostrarError: boolean;
  autoComplete?: string;
}) {
  const [tocado, setTocado] = useState(false);
  const resultado = validarCorreo(valor);
  const visible = (tocado || mostrarError) && !resultado.valido && valor.trim() !== "";
  const vacio = mostrarError && valor.trim() === "";

  return (
    <div>
      <label htmlFor="correo" className="etiqueta-oscura">Correo electrónico</label>
      <ConIcono icono={<IconoCorreo tamano={16} />}>
        <input id="correo" type="email" inputMode="email" autoComplete={autoComplete} spellCheck={false}
          placeholder="nombre@dominio.com" value={valor}
          onChange={(e) => onCambio(e.target.value)} onBlur={() => { setTocado(true); onCambio(valor.trim()); }}
          aria-invalid={visible || vacio} aria-describedby="correo-ayuda"
          className="campo-oscuro pr-9 pl-9" />
        {resultado.valido && (
          <span className="absolute top-1/2 right-3 -translate-y-1/2 text-emerald-400" title="Correo válido"><IconoCheck tamano={16} /></span>
        )}
      </ConIcono>
      <div id="correo-ayuda" aria-live="polite">
        {(visible || vacio) && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-1.5 text-xs text-red-300">
            <IconoAlerta tamano={13} className="shrink-0" />
            {vacio ? "Escribe tu correo electrónico" : resultado.mensaje}
            {resultado.sugerencia && (
              <button type="button" onClick={() => onCambio(resultado.sugerencia!)}
                className="font-medium text-blue-300 underline underline-offset-2 hover:text-blue-200">
                ¿Quisiste decir {resultado.sugerencia}?
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

export function CampoClave({ valor, onCambio, nueva = false, mostrarError, extra }: {
  valor: string;
  onCambio: (clave: string) => void;
  /** true en el registro: exige 8 caracteres y lo indica. */
  nueva?: boolean;
  mostrarError: boolean;
  extra?: ReactNode;
}) {
  const [ver, setVer] = useState(false);
  const corta = nueva && valor.length > 0 && valor.length < 8;
  const vacia = mostrarError && !valor;
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <label htmlFor="clave" className="etiqueta-oscura">Contraseña</label>
        {nueva ? (
          <span className={`font-mono text-[11px] ${valor.length >= 8 ? "text-emerald-400" : "text-slate-500"}`}>{valor.length}/8 mín.</span>
        ) : extra}
      </div>
      <ConIcono icono={<IconoCandado tamano={16} />}>
        <input id="clave" type={ver ? "text" : "password"} autoComplete={nueva ? "new-password" : "current-password"}
          placeholder={nueva ? "Mínimo 8 caracteres" : "••••••••"} value={valor} maxLength={64}
          onChange={(e) => onCambio(e.target.value)} aria-invalid={vacia || (mostrarError && corta)}
          className="campo-oscuro pr-10 pl-9" />
        <button type="button" onClick={() => setVer((v) => !v)} aria-label={ver ? "Ocultar contraseña" : "Mostrar contraseña"}
          className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-slate-200">
          {ver ? <IconoOjoCerrado tamano={16} /> : <IconoOjo tamano={16} />}
        </button>
      </ConIcono>
      {(vacia || (mostrarError && corta)) && (
        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-red-300">
          <IconoAlerta tamano={13} />{vacia ? "Escribe tu contraseña" : "La contraseña debe tener al menos 8 caracteres"}
        </p>
      )}
    </div>
  );
}

/** Tipo de cuenta (Freelancer o PYME) con los datos de la empresa cuando corresponde. */
export function SelectorCuenta({ rol, onRol, empresa, onEmpresa, ruc, onRuc, mostrarError }: {
  rol: "FREELANCER" | "PYME";
  onRol: (rol: "FREELANCER" | "PYME") => void;
  empresa: string;
  onEmpresa: (v: string) => void;
  ruc: string;
  onRuc: (v: string) => void;
  mostrarError: boolean;
}) {
  const tipos = [
    { codigo: "FREELANCER", titulo: "Freelancer", texto: "Presto servicios de forma independiente", icono: <IconoUsuario tamano={18} /> },
    { codigo: "PYME", titulo: "PYME", texto: "Contrato o presto servicios como empresa", icono: <IconoEdificio tamano={18} /> },
  ] as const;
  const rucInvalido = ruc !== "" && !/^\d{13}$/.test(ruc);
  return (
    <div className="space-y-3">
      <fieldset>
        <legend className="etiqueta-oscura">Tipo de cuenta</legend>
        <div className="grid grid-cols-2 gap-3">
          {tipos.map((t) => {
            const activo = rol === t.codigo;
            return (
              <button type="button" key={t.codigo} onClick={() => onRol(t.codigo)} aria-pressed={activo}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  activo ? "border-blue-500 bg-blue-500/10 ring-1 ring-blue-500" : "border-white/10 hover:border-white/20"}`}>
                <span className={`mb-2 block ${activo ? "text-blue-300" : "text-slate-500"}`}>{t.icono}</span>
                <span className="block text-sm font-semibold text-slate-100">{t.titulo}</span>
                <span className="block text-xs text-slate-400">{t.texto}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      {rol === "PYME" && (
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div>
            <label htmlFor="nombre_empresa" className="etiqueta-oscura">Nombre de la empresa</label>
            <input id="nombre_empresa" className="campo-oscuro" maxLength={150} autoComplete="organization"
              value={empresa} onChange={(e) => onEmpresa(e.target.value)} aria-invalid={mostrarError && !empresa.trim()} />
          </div>
          <div>
            <label htmlFor="ruc_empresa" className="etiqueta-oscura">RUC <span className="font-normal text-slate-500">(opcional)</span></label>
            <input id="ruc_empresa" className="campo-oscuro font-mono" placeholder="0000000000001" inputMode="numeric" maxLength={13}
              value={ruc} onChange={(e) => onRuc(e.target.value.replace(/\D/g, ""))} aria-invalid={rucInvalido} />
          </div>
          {(mostrarError && !empresa.trim()) && <p className="text-xs text-red-300 sm:col-span-2">Escribe el nombre de la empresa.</p>}
          {rucInvalido && <p className="text-xs text-red-300 sm:col-span-2">El RUC debe tener 13 dígitos.</p>}
        </div>
      )}
    </div>
  );
}