import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../context/AuthContext";
import { CLAVE_AVISO_SESION, getErrorMessage } from "../api/client";
import PantallaAcceso, { AvisoAcceso } from "../components/PantallaAcceso";
import AccesoExterno from "../components/AccesoExterno";
import CompletarRegistro from "../components/CompletarRegistro";
import { CampoClave, CampoCorreo } from "../components/CamposAcceso";
import { IconoChevronDerecha } from "../components/Iconos";
import { validarCorreo } from "../utils/correo";
import type { AccesoExterno as RespuestaAcceso } from "../types";

export default function LoginPage() {
  const { iniciarSesion, entrarConToken } = useAuth();
  const navigate = useNavigate();
  const [correo, setCorreo] = useState("");
  const [clave, setClave] = useState("");
  const [intento, setIntento] = useState(false);
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [registroGoogle, setRegistroGoogle] = useState<RespuestaAcceso | null>(null);
  // Aviso que dejó el sistema al cerrar la sesión (por ejemplo, porque expiró)
  const [aviso] = useState(() => sessionStorage.getItem(CLAVE_AVISO_SESION) ?? "");

  useEffect(() => {
    sessionStorage.removeItem(CLAVE_AVISO_SESION);
  }, []);

  async function entrar(e: FormEvent) {
    e.preventDefault();
    setIntento(true);
    setError("");
    if (!validarCorreo(correo).valido || !clave) return;
    setEnviando(true);
    try {
      await iniciarSesion(correo.trim().toLowerCase(), clave);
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
    <PantallaAcceso pestana="login" titulo="Bienvenido de nuevo"
      descripcion="Ingresa para revisar tus contratos, tus análisis y las fechas pendientes.">
      <div className="space-y-5">
        {aviso && !error && <AvisoAcceso tipo="aviso">{aviso}</AvisoAcceso>}
        {error && <AvisoAcceso tipo="error">{error}</AvisoAcceso>}

        <AccesoExterno onSesion={sesionGoogle} onRegistro={setRegistroGoogle} onError={setError} />

        <form onSubmit={entrar} className="space-y-5" noValidate>
          <CampoCorreo valor={correo} onCambio={setCorreo} mostrarError={intento} autoComplete="username" />
          <CampoClave valor={clave} onCambio={setClave} mostrarError={intento} />

          <button disabled={enviando} className="btn-primario group w-full py-3 text-[15px]">
            {enviando ? (
              <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />Verificando credenciales...</>
            ) : (
              <>Iniciar sesión<IconoChevronDerecha tamano={16} className="transition-transform group-hover:translate-x-0.5" /></>
            )}
          </button>
        </form>

        <p className="text-center text-sm text-slate-400">
          ¿Todavía no tienes cuenta?{" "}
          <Link to="/register" className="font-medium text-blue-300 hover:text-blue-200 hover:underline">Crea una gratis</Link>
        </p>
      </div>
    </PantallaAcceso>
  );
}