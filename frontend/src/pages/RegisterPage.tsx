import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext";
import { getErrorMessage } from "../api/client";
import PantallaAcceso, { AvisoAcceso } from "../components/PantallaAcceso";
import AccesoExterno from "../components/AccesoExterno";
import CompletarRegistro from "../components/CompletarRegistro";
import { CampoClave, CampoCorreo, SelectorCuenta } from "../components/CamposAcceso";
import { validarCorreo } from "../utils/correo";
import type { AccesoExterno as RespuestaAcceso } from "../types";

function nombreValido(texto: string) {
  return texto.trim().length >= 2;
}

export default function RegisterPage() {
  const { registrarse, entrarConToken } = useAuth();
  const navigate = useNavigate();
  const [rol, setRol] = useState<"FREELANCER" | "PYME">("FREELANCER");
  const [empresa, setEmpresa] = useState("");
  const [ruc, setRuc] = useState("");
  const [nombres, setNombres] = useState("");
  const [apellidos, setApellidos] = useState("");
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [intento, setIntento] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [registroGoogle, setRegistroGoogle] = useState<RespuestaAcceso | null>(null);

  async function crear(e: FormEvent) {
    e.preventDefault();
    setIntento(true);
    setError("");
    const valido = nombreValido(nombres) && nombreValido(apellidos) && validarCorreo(correo).valido && clave.length >= 8
      && (rol !== "PYME" || empresa.trim() !== "") && (ruc === "" || /^\d{13}$/.test(ruc));
    if (!valido) {
      setError("Revisa los campos marcados en rojo.");
      return;
    }
    setEnviando(true);
    try {
      await registrarse({
        correo: correo.trim().toLowerCase(), nombres: nombres.trim(), apellidos: apellidos.trim(), clave,
        rol, nombre_empresa: empresa.trim(), ruc_empresa: ruc,
      });
      navigate("/");
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setEnviando(false);
    }
  }

  async function sesionGoogle(token: string) {
    await entrarConToken(token);
    navigate("/");
  }

  if (registroGoogle) {
    return (
      <PantallaAcceso pestana={null} titulo="Completa tu registro"
        descripcion="Tu cuenta de Google está verificada. Solo falta indicar qué tipo de cuenta necesitas.">
        <CompletarRegistro datos={registroGoogle} onCancelar={() => setRegistroGoogle(null)} />
      </PantallaAcceso>
    );
  }

  return (
    <PantallaAcceso pestana="registro" titulo="Crea tu cuenta"
      descripcion="Analiza tus contratos de servicios antes de firmarlos.">
      <div className="space-y-5">
        {error && <AvisoAcceso tipo="error">{error}</AvisoAcceso>}

        <AccesoExterno texto="signup_with" onSesion={sesionGoogle} onRegistro={setRegistroGoogle} onError={setError} />

        <form onSubmit={crear} className="space-y-5" noValidate>
          <SelectorCuenta rol={rol} onRol={setRol} empresa={empresa} onEmpresa={setEmpresa} ruc={ruc} onRuc={setRuc}
            mostrarError={intento} />

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="nombres" className="etiqueta-oscura">Nombres</label>
              <input id="nombres" className="campo-oscuro" maxLength={80} autoComplete="given-name"
                value={nombres} onChange={(e) => setNombres(e.target.value)} aria-invalid={intento && !nombreValido(nombres)} />
              {intento && !nombreValido(nombres) && <p className="mt-1.5 text-xs text-red-300">Escribe al menos 2 letras.</p>}
            </div>
            <div>
              <label htmlFor="apellidos" className="etiqueta-oscura">Apellidos</label>
              <input id="apellidos" className="campo-oscuro" maxLength={80} autoComplete="family-name"
                value={apellidos} onChange={(e) => setApellidos(e.target.value)} aria-invalid={intento && !nombreValido(apellidos)} />
              {intento && !nombreValido(apellidos) && <p className="mt-1.5 text-xs text-red-300">Escribe al menos 2 letras.</p>}
            </div>
          </div>

          <CampoCorreo valor={correo} onCambio={setCorreo} mostrarError={intento} />
          <CampoClave valor={clave} onCambio={setClave} nueva mostrarError={intento} />

          <button disabled={enviando} className="btn-primario w-full py-3 text-[15px]">
            {enviando ? (
              <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />Creando tu cuenta...</>
            ) : "Crear cuenta"}
          </button>
        </form>

        <p className="text-center text-sm text-slate-400">
          ¿Ya tienes cuenta?{" "}
          <Link to="/login" className="font-medium text-blue-300 hover:text-blue-200 hover:underline">Inicia sesión</Link>
        </p>
      </div>
    </PantallaAcceso>
  );
}