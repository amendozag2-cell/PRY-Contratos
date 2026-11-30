import type { CodigoTipoHito } from "../types";

/** Colores por tipo de fecha clave. */
export const ESTILO_HITO: Record<CodigoTipoHito, string> = {
  PAGO: "bg-green-100 text-green-800",
  ENTREGA: "bg-blue-100 text-blue-800",
  VENCIMIENTO: "bg-red-100 text-red-800",
  RENOVACION: "bg-purple-100 text-purple-800",
  OBLIGACION: "bg-slate-100 text-slate-700",
};

/** "2026-12-15" -> "15/12/2026" sin desfase de zona horaria. */
export function fechaCorta(iso: string) {
  const [anio, mes, dia] = iso.split("-");
  return `${dia}/${mes}/${anio}`;
}

/** Días que faltan desde hoy hasta la fecha (negativo si ya pasó). */
export function diasHasta(iso: string) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  const hoy = new Date();
  const inicio = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.round((Date.UTC(anio, mes - 1, dia) - inicio) / 86_400_000);
}

export function textoPlazo(dias: number) {
  if (dias < 0) return `Venció hace ${-dias} ${dias === -1 ? "día" : "días"}`;
  if (dias === 0) return "Vence hoy";
  if (dias === 1) return "Vence mañana";
  return `En ${dias} días`;
}
/** "2026-12-15" -> "20261215"; con sumarDias > 0 avanza la fecha (sin desfase de zona horaria). */
function fechaCompacta(iso: string, sumarDias = 0) {
  const [anio, mes, dia] = iso.split("-").map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia + sumarDias)).toISOString().slice(0, 10).replace(/-/g, "");
}

/**
 * Enlace que abre Google Calendar con el evento ya lleno (día completo); el usuario solo pulsa "Guardar".
 * No descarga archivos ni pide permisos a la cuenta de Google.
 */
export function enlaceGoogleCalendar(
  hito: { tipo: { nombre: string }; descripcion: string; fecha_limite: string; numero_clausula: number },
  nombreContrato: string,
) {
  const parametros = new URLSearchParams({
    action: "TEMPLATE",
    text: `${hito.tipo.nombre}: ${hito.descripcion}`,
    dates: `${fechaCompacta(hito.fecha_limite)}/${fechaCompacta(hito.fecha_limite, 1)}`,
    details: `Contrato: ${nombreContrato}\nCláusula ${hito.numero_clausula}\n\nRegistrado desde el sistema de detección de riesgos contractuales.`,
  });
  return `https://calendar.google.com/calendar/render?${parametros.toString()}`;
}