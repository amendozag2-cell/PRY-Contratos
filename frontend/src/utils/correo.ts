/**
 * Validación de correos en el navegador (la misma regla que aplica el backend).
 * No basta con la «@»: revisa la estructura completa, la extensión del dominio y los errores
 * de escritura más comunes en los proveedores conocidos (gmial.com, hotmail.con...).
 */

const DOMINIOS_CONOCIDOS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.es", "outlook.com", "outlook.es", "live.com",
  "live.com.mx", "msn.com", "yahoo.com", "yahoo.es", "ymail.com", "icloud.com", "me.com", "proton.me",
  "protonmail.com", "aol.com", "mail.com", "gmx.com", "zoho.com", "yandex.com",
]);
const PROVEEDORES: Record<string, string> = {
  gmail: "gmail.com", hotmail: "hotmail.com", outlook: "outlook.com", yahoo: "yahoo.com", icloud: "icloud.com", live: "live.com",
};
const DOMINIO_UNICO = new Set(["gmail", "icloud"]);
const EXTENSIONES_ERRADAS = new Set(["con", "co", "cm", "cmo", "ocm", "om", "vom", "xom", "cpm", "coom", "comm", "comn", "clm"]);
const NOMBRES_VALIDOS = new Set(["mail", "gmx", "aol", "msn", "me", "proton", "protonmail", "zoho", "yandex", "ymail", "googlemail"]);

/** Parecido entre dos textos (0 a 1), igual que difflib.SequenceMatcher de Python para palabras cortas. */
function parecido(a: string, b: string): number {
  const filas = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  // Subsecuencia común más larga: buena aproximación para nombres de dominio cortos
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      filas[i][j] = a[i - 1] === b[j - 1] ? filas[i - 1][j - 1] + 1 : Math.max(filas[i - 1][j], filas[i][j - 1]);
    }
  }
  return (2 * filas[a.length][b.length]) / (a.length + b.length);
}

export function sugerirDominio(dominio: string): string | null {
  if (DOMINIOS_CONOCIDOS.has(dominio)) return null;
  const partes = dominio.split(".");
  const nombre = partes[0];
  if (nombre in PROVEEDORES) {
    return DOMINIO_UNICO.has(nombre) || EXTENSIONES_ERRADAS.has(partes[partes.length - 1]) ? PROVEEDORES[nombre] : null;
  }
  if (NOMBRES_VALIDOS.has(nombre) || partes.length !== 2) return null;
  let mejor: string | null = null;
  let puntaje = 0.75;
  for (const p of Object.keys(PROVEEDORES)) {
    const valor = parecido(nombre, p);
    if (valor >= puntaje) {
      puntaje = valor;
      mejor = p;
    }
  }
  return mejor ? PROVEEDORES[mejor] : null;
}

export interface ResultadoCorreo {
  valido: boolean;
  mensaje?: string;
  /** Correo corregido que se le puede ofrecer al usuario con un clic. */
  sugerencia?: string;
}

const LOCAL = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const ETIQUETA = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export function validarCorreo(entrada: string): ResultadoCorreo {
  const correo = entrada.trim().toLowerCase();
  if (!correo) return { valido: false, mensaje: "Escribe tu correo electrónico" };
  if (/\s/.test(correo)) return { valido: false, mensaje: "El correo no puede tener espacios" };
  const arrobas = correo.split("@").length - 1;
  if (arrobas !== 1) return { valido: false, mensaje: "El correo debe tener exactamente una @, por ejemplo nombre@dominio.com" };

  const [local, dominio] = correo.split("@");
  if (!local) return { valido: false, mensaje: "Falta el nombre antes de la @" };
  if (!dominio) return { valido: false, mensaje: "Falta el dominio después de la @ (por ejemplo gmail.com)" };
  if (local.length > 64 || correo.length > 254) return { valido: false, mensaje: "El correo es demasiado largo" };
  if (local.startsWith(".") || local.endsWith(".") || local.includes("..")) {
    return { valido: false, mensaje: "El correo no puede empezar ni terminar en punto, ni tener dos puntos seguidos" };
  }
  if (!LOCAL.test(local)) {
    return { valido: false, mensaje: "El correo tiene caracteres no permitidos (como tildes, ñ, comas o paréntesis)" };
  }
  if (!dominio.includes(".")) return { valido: false, mensaje: "Al dominio le falta la extensión, por ejemplo .com o .ec" };

  const etiquetas = dominio.split(".");
  if (etiquetas.some((e) => !ETIQUETA.test(e))) {
    return { valido: false, mensaje: "El dominio del correo (lo que va después de la @) no es válido" };
  }
  const extension = etiquetas[etiquetas.length - 1];
  if (!/^[a-z]{2,}$/.test(extension)) {
    return { valido: false, mensaje: `La extensión «.${extension}» no es válida (por ejemplo .com, .ec, .es)` };
  }
  const sugerido = sugerirDominio(dominio);
  if (sugerido) {
    return {
      valido: false,
      mensaje: `El dominio «${dominio}» parece mal escrito.`,
      sugerencia: `${local}@${sugerido}`,
    };
  }
  return { valido: true };
}