import { MAX_CONTEXTO, type OpcionCatalogo } from "../types";

interface Props {
  roles: OpcionCatalogo[];
  rol: string;
  onRol: (codigo: string) => void;
  contexto: string;
  onContexto: (texto: string) => void;
}

const EJEMPLO =
  "Ej.: Servicio de asistente administrativa para la urbanización. Horario de 08:00 a 17:00, " +
  "de lunes a viernes; no incluye fines de semana. Cualquier actividad adicional se paga aparte. " +
  "Pago mensual de $600 los primeros 5 días de cada mes.";

/** Papel del usuario en el contrato y lo que dice que acordaron con la otra parte. */
export default function CampoContexto({ roles, rol, onRol, contexto, onContexto }: Props) {
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="etiqueta">Mi papel en el contrato</legend>
        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-50 p-0.5">
          {roles.map((r) => {
            const activo = rol === r.codigo;
            return (
              <label key={r.codigo}
                className={`cursor-pointer rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                  activo ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900"
                }`}>
                <input type="radio" name="rol_parte" value={r.codigo} checked={activo}
                  onChange={() => onRol(r.codigo)} className="sr-only" />
                {r.nombre}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div>
        <label htmlFor="contexto_usuario" className="etiqueta">
          Lo que acordaron <span className="font-normal text-slate-400">(opcional, en tus palabras)</span>
        </label>
        <textarea id="contexto_usuario" rows={4} maxLength={MAX_CONTEXTO} value={contexto}
          onChange={(e) => onContexto(e.target.value)} placeholder={EJEMPLO}
          className="campo resize-y leading-relaxed" />
        <p className="mt-1 flex justify-between text-xs text-slate-500">
          <span>El sistema revisará si cada condición está en el contrato.</span>
          <span className="font-mono">{contexto.length}/{MAX_CONTEXTO}</span>
        </p>
      </div>
    </div>
  );
}