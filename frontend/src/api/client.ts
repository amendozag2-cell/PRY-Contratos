import axios from "axios";

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL,
});

/** Aviso que la pantalla de inicio de sesión muestra al llegar (por ejemplo, cuando la sesión expiró). */
export const CLAVE_AVISO_SESION = "aviso_sesion";

// Adjunta el token JWT a cada petición
api.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    // En las descargas (PDF, calendario) el error llega como Blob: se convierte a JSON para leer el mensaje
    const datos = error.response?.data;
    if (datos instanceof Blob && datos.type.includes("json")) {
      try {
        error.response.data = JSON.parse(await datos.text());
      } catch {
        /* se usa el mensaje según el código de estado */
      }
    }
    // Si el token expiró, cierra la sesión y lo explica en la pantalla de inicio
    if (error.response?.status === 401 && window.location.pathname !== "/login") {
      localStorage.removeItem("token");
      sessionStorage.setItem(CLAVE_AVISO_SESION, "Tu sesión expiró o se cerró. Vuelve a iniciar sesión para continuar.");
      window.location.href = "/login";
    }
    return Promise.reject(error);
  },
);

/** Mensaje por código de estado, cuando el servidor no explicó el error. */
const MENSAJES_ESTADO: Record<number, string> = {
  400: "La solicitud no es válida. Revisa los datos e inténtalo de nuevo.",
  401: "Tu sesión no está iniciada o expiró. Vuelve a iniciar sesión.",
  403: "No tienes permiso para realizar esta acción.",
  404: "No se encontró lo que buscas. Puede que se haya eliminado.",
  409: "La acción entra en conflicto con datos que ya existen.",
  413: "El archivo es demasiado grande. Prueba con uno más liviano.",
  415: "El tipo de archivo no es compatible.",
  422: "Algunos datos no son válidos. Revísalos e inténtalo de nuevo.",
  429: "Hiciste demasiados intentos seguidos. Espera un momento y vuelve a intentarlo.",
  500: "Ocurrió un error interno en el servidor y la acción no se completó. Inténtalo de nuevo.",
  502: "El servicio de inteligencia artificial no respondió. Inténtalo de nuevo en unos minutos.",
  503: "El servidor no está disponible en este momento. Inténtalo de nuevo en unos minutos.",
  504: "El servidor tardó demasiado en responder. Inténtalo de nuevo.",
};

function conPunto(texto: string) {
  const limpio = texto.trim();
  return /[.!?]$/.test(limpio) ? limpio : `${limpio}.`;
}

/** Explica al usuario, en una frase, qué salió mal. */
export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    if (!err.response) {
      if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT") {
        return "El servidor tardó demasiado en responder y la acción se canceló. Inténtalo de nuevo.";
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        return "No tienes conexión a internet. Revisa tu conexión e inténtalo de nuevo.";
      }
      return "No se pudo conectar con el servidor. Puede estar apagado o en mantenimiento; inténtalo de nuevo en unos minutos.";
    }
    const detail = err.response.data?.detail;
    if (typeof detail === "string" && detail.trim()) return conPunto(detail);
    if (detail && typeof detail.mensaje === "string") return conPunto(detail.mensaje);
    if (Array.isArray(detail) && detail.length) {
      return detail
        .map((d: { msg?: string }) => conPunto((d.msg ?? "Dato no válido").replace(/^Value error, /, "")))
        .join(" ");
    }
    const estado = err.response.status;
    return MENSAJES_ESTADO[estado] ?? `El servidor respondió con un error (código ${estado}). Inténtalo de nuevo.`;
  }
  if (err instanceof Error && err.message) return conPunto(err.message);
  return "Ocurrió un error inesperado. Inténtalo de nuevo.";
}