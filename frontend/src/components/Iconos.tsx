import type { SVGProps } from "react";

/** Íconos de línea (24×24, trazo de 1.75) usados en toda la interfaz. */
type Props = SVGProps<SVGSVGElement> & { tamano?: number };

function Base({ tamano = 18, children, ...resto }: Props) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...resto}>
      {children}
    </svg>
  );
}

export const IconoEscudo = (p: Props) => (
  <Base {...p}><path d="M12 3l7 3v5.5c0 4.4-3 8.2-7 9.5-4-1.3-7-5.1-7-9.5V6l7-3z" /><path d="M9 12l2 2 4-4" /></Base>
);
export const IconoPanel = (p: Props) => (
  <Base {...p}><rect x="3.5" y="3.5" width="7" height="7" rx="1.5" /><rect x="13.5" y="3.5" width="7" height="4.5" rx="1.5" /><rect x="13.5" y="11" width="7" height="9.5" rx="1.5" /><rect x="3.5" y="13.5" width="7" height="7" rx="1.5" /></Base>
);
export const IconoLibro = (p: Props) => (
  <Base {...p}><path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5v-15z" /><path d="M4 20.5A2.5 2.5 0 016.5 23H20v-5" /><path d="M8 7.5h8M8 11h6" /></Base>
);
export const IconoActividad = (p: Props) => (
  <Base {...p}><path d="M3 12h4l3-8 4 16 3-8h4" /></Base>
);
export const IconoSalir = (p: Props) => (
  <Base {...p}><path d="M15 4h3a2 2 0 012 2v12a2 2 0 01-2 2h-3" /><path d="M10 16l-4-4 4-4" /><path d="M6 12h10" /></Base>
);
export const IconoCorreo = (p: Props) => (
  <Base {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3.5 6.5l8.5 6 8.5-6" /></Base>
);
export const IconoCandado = (p: Props) => (
  <Base {...p}><rect x="4.5" y="10.5" width="15" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 018 0v3" /></Base>
);
export const IconoUsuario = (p: Props) => (
  <Base {...p}><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" /></Base>
);
export const IconoEdificio = (p: Props) => (
  <Base {...p}><path d="M4 21V5a2 2 0 012-2h8a2 2 0 012 2v16" /><path d="M16 9h2a2 2 0 012 2v10" /><path d="M8 7h4M8 11h4M8 15h4M3 21h18" /></Base>
);
export const IconoOjo = (p: Props) => (
  <Base {...p}><path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" /><circle cx="12" cy="12" r="3" /></Base>
);
export const IconoOjoCerrado = (p: Props) => (
  <Base {...p}><path d="M3 3l18 18" /><path d="M10.6 5.1A9.8 9.8 0 0112 5c6 0 9.5 7 9.5 7a17 17 0 01-2.6 3.5M6.4 6.4C3.9 8.1 2.5 12 2.5 12s3.5 7 9.5 7a9.6 9.6 0 004.9-1.3" /><path d="M9.9 9.9a3 3 0 004.2 4.2" /></Base>
);
export const IconoSubir = (p: Props) => (
  <Base {...p}><path d="M12 16V4" /><path d="M7 9l5-5 5 5" /><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" /></Base>
);
export const IconoDescargar = (p: Props) => (
  <Base {...p}><path d="M12 4v12" /><path d="M7 11l5 5 5-5" /><path d="M4 16v3a2 2 0 002 2h12a2 2 0 002-2v-3" /></Base>
);
export const IconoArchivo = (p: Props) => (
  <Base {...p}><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></Base>
);
export const IconoFlechaIzquierda = (p: Props) => (
  <Base {...p}><path d="M19 12H5" /><path d="M11 6l-6 6 6 6" /></Base>
);
export const IconoChevronDerecha = (p: Props) => (
  <Base {...p}><path d="M9 6l6 6-6 6" /></Base>
);
export const IconoRayo = (p: Props) => (
  <Base {...p}><path d="M13 3L5 13.5h6L10 21l8-10.5h-6L13 3z" /></Base>
);
export const IconoBaseDatos = (p: Props) => (
  <Base {...p}><ellipse cx="12" cy="5.5" rx="7.5" ry="2.5" /><path d="M4.5 5.5v6c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-6" /><path d="M4.5 11.5v6c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-6" /></Base>
);
export const IconoChip = (p: Props) => (
  <Base {...p}><rect x="6" y="6" width="12" height="12" rx="2" /><path d="M9.5 9.5h5v5h-5z" /><path d="M9 2.5V6M15 2.5V6M9 18v3.5M15 18v3.5M2.5 9H6M2.5 15H6M18 9h3.5M18 15h3.5" /></Base>
);
export const IconoAlerta = (p: Props) => (
  <Base {...p}><path d="M10.3 4.2L2.6 17.5A2 2 0 004.3 20.5h15.4a2 2 0 001.7-3L13.7 4.2a2 2 0 00-3.4 0z" /><path d="M12 9.5v4M12 17h.01" /></Base>
);
export const IconoCheck = (p: Props) => (
  <Base {...p}><path d="M5 12.5l4.5 4.5L19 7.5" /></Base>
);
export const IconoCalendario = (p: Props) => (
  <Base {...p}><rect x="3.5" y="5" width="17" height="15.5" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Base>
);
export const IconoFirma = (p: Props) => (
  <Base {...p}><path d="M3 19c3-1 4.5-6 6.5-6S11 17 13 17s2.5-3 4-3 2 2 4 2" /><path d="M14.5 4.5l3 3L9 16l-3.5.5.5-3.5 8.5-8.5z" /></Base>
);
export const IconoMenu = (p: Props) => (
  <Base {...p}><path d="M4 6h16M4 12h16M4 18h16" /></Base>
);
export const IconoCerrar = (p: Props) => (
  <Base {...p}><path d="M6 6l12 12M18 6L6 18" /></Base>
);
export const IconoRecargar = (p: Props) => (
  <Base {...p}><path d="M20 11a8 8 0 10-2.3 5.7" /><path d="M20 4v7h-7" /></Base>
);
export const IconoPapelera = (p: Props) => (
  <Base {...p}><path d="M4 7h16M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3" /></Base>
);
export const IconoBuscar = (p: Props) => (
  <Base {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></Base>
);
export const IconoCapas = (p: Props) => (
  <Base {...p}><path d="M12 3l9 5-9 5-9-5 9-5z" /><path d="M3 13l9 5 9-5" /></Base>
);
export const IconoMas = (p: Props) => (
  <Base {...p}><path d="M12 5v14M5 12h14" /></Base>
);
export const IconoBarraLateral = (p: Props) => (
  <Base {...p}><rect x="3.5" y="4" width="17" height="16" rx="2" /><path d="M9.5 4v16" /><path d="M15.5 10l-2 2 2 2" /></Base>
);
export const IconoSol = (p: Props) => (
  <Base {...p}><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" /></Base>
);
export const IconoLuna = (p: Props) => (
  <Base {...p}><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" /></Base>
);
export const IconoUsuarios = (p: Props) => (
  <Base {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.9-3.3 3.4-5 6.5-5s5.6 1.7 6.5 5" /><path d="M15.5 4.8a3.5 3.5 0 010 6.4M18 15.3c1.7.7 2.9 2.3 3.5 4.7" /></Base>
);
export const IconoAjustes = (p: Props) => (
  <Base {...p}><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" /><circle cx="15" cy="6" r="2" /><circle cx="9" cy="12" r="2" /><circle cx="17" cy="18" r="2" /></Base>
);
export const IconoGrafico = (p: Props) => (
  <Base {...p}><path d="M4 4v16h16" /><path d="M8 16v-4M12 16V8M16 16v-6" /></Base>
);