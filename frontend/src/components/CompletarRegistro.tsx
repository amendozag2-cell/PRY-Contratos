import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { api, getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { AvisoAcceso } from "./PantallaAcceso";
import { SelectorCuenta } from "./CamposAcceso";
import type { AccesoExterno } from "../types";

/** Último paso para quien entra por primera vez con Google: elegir el tipo de cuenta. */
export default function CompletarRegistro({ datos, onCancelar }: { datos: AccesoExterno; onCancelar: () => void }) {
  const { entrarConToken } = useAuth();
  const navigate = useNavigate();
  const [rol, setRol] = useState<"FREELANCER" | "PYME">("FREELANCER");
  const [empresa, setEmpresa] = useState("");
  const [ruc, setRuc] = useState("");
  const [intento, setIntento] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function crear(e: FormEvent) {
    e.preventDefault();
    setIntento(true);
    setError("");
    if (rol === "PYME" && !empresa.trim()) return;
    if (ruc && !/^\d{13}$/.test(ruc)) return;
    setEnviando(true);
    try {
      const { data } = await api.post<{ access_token: string }>("/auth/externo/registro", {
        token_registro: datos.token_registro, rol, nombre_empresa: empresa, ruc_empresa: ruc,
      });
      await entrarConToken(data.access_token);
      navigate("/");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  const nombreCompleto = `${datos.nombres ?? ""} ${datos.apellidos ?? ""}`.trim();
  const inicial = (nombreCompleto || datos.correo || "?")[0].toUpperCase();

  return (
    <form onSubmit={crear} className="aparecer space-y-5" noValidate>
      {error && <AvisoAcceso tipo="error">{error}</AvisoAcceso>}
      <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-blue-600 font-semibold text-white">{inicial}</span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-100">{nombreCompleto || datos.correo}</p>
          <p className="truncate font-mono text-xs text-slate-400">{datos.correo}</p>
        </div>
        <span className="ml-auto rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
          Verificado por Google
        </span>
      </div>

      <SelectorCuenta rol={rol} onRol={setRol} empresa={empresa} onEmpresa={setEmpresa} ruc={ruc} onRuc={setRuc}
        mostrarError={intento} />

      <button disabled={enviando} className="btn-primario w-full py-3 text-[15px]">
        {enviando ? "Creando tu cuenta..." : "Crear cuenta y entrar"}
      </button>
      <button type="button" onClick={onCancelar} className="w-full text-center text-sm text-slate-400 hover:text-slate-200">
        Usar otra cuenta
      </button>
    </form>
  );
}