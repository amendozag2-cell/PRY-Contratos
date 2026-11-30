import { useEffect, useRef, useState } from "react";
import { api, getErrorMessage } from "../api/client";
import type { AccesoExterno as RespuestaAcceso, ProveedoresAcceso } from "../types";

/* Google Identity Services: el botón oficial de Google devuelve un «ID token» (JWT) que el backend
   verifica con las claves públicas de Google antes de confiar en el correo. */
interface RespuestaGoogle {
  credential: string;
}
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (opciones: Record<string, unknown>) => void;
          renderButton: (elemento: HTMLElement, opciones: Record<string, unknown>) => void;
        };
      };
    };
  }
}

let scriptGoogle: Promise<void> | null = null;
function cargarGoogle(): Promise<void> {
  scriptGoogle ??= new Promise((resolver, rechazar) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onload = () => resolver();
    script.onerror = () => {
      scriptGoogle = null;
      rechazar(new Error("No se pudo cargar el servicio de Google. Revisa tu conexión a internet."));
    };
    document.head.appendChild(script);
  });
  return scriptGoogle;
}

interface Props {
  /** La cuenta ya existía: se entrega el token de sesión del sistema. */
  onSesion: (token: string) => Promise<void> | void;
  /** Persona nueva: falta elegir el tipo de cuenta. */
  onRegistro: (datos: RespuestaAcceso) => void;
  onError: (mensaje: string) => void;
  /** Texto del botón: «Continuar con Google» o «Registrarse con Google». */
  texto?: "continue_with" | "signup_with" | "signin_with";
}

/** Botón «Continuar con Google». Solo aparece si el servidor tiene configurado el ID de cliente de Google. */
export default function AccesoExterno({ onSesion, onRegistro, onError, texto = "continue_with" }: Props) {
  const [clientId, setClientId] = useState<string | null | undefined>(undefined);
  const [procesando, setProcesando] = useState(false);
  const contenedor = useRef<HTMLDivElement | null>(null);
  // Las funciones se guardan en una referencia para que el callback de Google use siempre las vigentes
  const acciones = useRef({ onSesion, onRegistro, onError });
  useEffect(() => {
    acciones.current = { onSesion, onRegistro, onError };
  });

  useEffect(() => {
    api.get<ProveedoresAcceso>("/auth/proveedores")
      .then((r) => setClientId(r.data.google_client_id))
      .catch(() => setClientId(null));
  }, []);

  async function enviar(token: string) {
    setProcesando(true);
    try {
      const { data } = await api.post<RespuestaAcceso>("/auth/externo", { proveedor: "GOOGLE", token });
      if (data.estado === "SESION" && data.access_token) await acciones.current.onSesion(data.access_token);
      else acciones.current.onRegistro(data);
    } catch (e) {
      acciones.current.onError(getErrorMessage(e));
    } finally {
      setProcesando(false);
    }
  }

  useEffect(() => {
    if (!clientId || !contenedor.current) return;
    let activo = true;
    cargarGoogle()
      .then(() => {
        if (!activo || !window.google || !contenedor.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (r: RespuestaGoogle) => void enviar(r.credential),
          ux_mode: "popup",
          auto_select: false,
          cancel_on_tap_outside: true,
        });
        const ancho = Math.min(400, Math.max(220, Math.round(contenedor.current.offsetWidth)));
        window.google.accounts.id.renderButton(contenedor.current, {
          type: "standard", theme: "filled_black", size: "large", text: texto,
          shape: "rectangular", logo_alignment: "center", width: ancho, locale: "es",
        });
      })
      .catch((e: Error) => acciones.current.onError(e.message));
    return () => {
      activo = false;
    };
  }, [clientId, texto]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!clientId) return null;

  return (
    <div className="space-y-4">
      <div className="relative flex h-11 justify-center overflow-hidden rounded-lg">
        <div ref={contenedor} className="h-11 w-full" aria-label="Continuar con Google" />
        {procesando && (
          <div className="absolute inset-0 flex items-center justify-center gap-2 rounded-lg bg-[#131314]/95 text-sm text-slate-200">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
            Verificando tu cuenta de Google...
          </div>
        )}
      </div>
      <div className="flex items-center gap-3">
        <span className="h-px flex-1 bg-white/10" />
        <span className="font-mono text-[11px] tracking-[0.12em] text-slate-500 uppercase">o con tu correo</span>
        <span className="h-px flex-1 bg-white/10" />
      </div>
    </div>
  );
}