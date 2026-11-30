import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { api } from "../api/client";
import { useAuth } from "../context/AuthContext";
import {
  IconoActividad, IconoBarraLateral, IconoBaseDatos, IconoCalendario, IconoCerrar, IconoChevronDerecha, IconoEscudo,
  IconoAjustes, IconoLibro, IconoLuna, IconoMas, IconoMenu, IconoPanel, IconoSalir, IconoSol, IconoUsuarios, IconoGrafico,IconoChip,
} from "./Iconos";
import type { Contrato, Rol } from "../types";

export const ETIQUETA_ROL: Record<Rol, string> = {
  FREELANCER: "Freelancer",
  PYME: "PYME",
  ADMINISTRADOR: "Administrador",
};

const CLAVE_COMPACTO = "barra_lateral_compacta";
const CLAVE_TEMA = "tema_aplicacion";

export type Tema = "oscuro" | "claro";

/** Tema guardado en el navegador; si no hay, se usa la preferencia del sistema operativo. */
function temaInicial(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE_TEMA);
    if (guardado === "oscuro" || guardado === "claro") return guardado;
  } catch {
    /* sin almacenamiento */
  }
  return window.matchMedia?.("(prefers-color-scheme: light)").matches ? "claro" : "oscuro";
}

/** Interruptor animado entre tema oscuro y claro. */
function SelectorTema({ tema, onCambiar, compacta }: { tema: Tema; onCambiar: () => void; compacta: boolean }) {
  const oscuro = tema === "oscuro";
  const texto = oscuro ? "Cambiar a tema claro" : "Cambiar a tema oscuro";
  if (compacta) {
    return (
      <button onClick={onCambiar} title={texto} aria-label={texto}
        className="mx-auto grid h-9 w-9 place-items-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-slate-300 transition-colors hover:text-white">
        {oscuro ? <IconoLuna tamano={16} /> : <IconoSol tamano={16} />}
      </button>
    );
  }
  return (
    <button onClick={onCambiar} role="switch" aria-checked={!oscuro} aria-label={texto} title={texto}
      className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-xs text-slate-300 transition-colors hover:border-white/15">
      <span className="flex items-center gap-2">
        {oscuro ? <IconoLuna tamano={15} className="text-blue-300" /> : <IconoSol tamano={15} className="text-amber-300" />}
        Tema {oscuro ? "oscuro" : "claro"}
      </span>
      <span className={`relative h-5 w-9 rounded-full transition-colors ${oscuro ? "bg-blue-500/40" : "bg-amber-400/50"}`}>
        <span className={`absolute top-0.5 grid h-4 w-4 place-items-center rounded-full bg-white shadow transition-all duration-300 ${
          oscuro ? "left-0.5" : "left-[18px]"}`} />
      </span>
    </button>
  );
}

/** Logotipo del sistema (también se usa en las pantallas de acceso). */
export function Marca({ compacta = false }: { compacta?: boolean }) {
  return (
    <div className="flex items-center gap-3">
      <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-linear-to-br from-blue-500 to-indigo-700 text-white shadow-[0_0_20px_-4px_rgb(77_123_255/0.7)] ring-1 ring-white/15">
        <IconoEscudo tamano={20} />
      </span>
      {!compacta && (
        <span className="leading-tight">
          <span className="block text-[15px] font-semibold tracking-tight text-white">Riesgo Contractual</span>
          <span className="block font-mono text-[10px] tracking-[0.16em] text-cyan-300/70">RAG · LLM · ECUADOR</span>
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ datos de la barra */

interface Salud {
  ok: boolean;
  pgvector?: string | null;
}

/** Comprueba cada minuto que la API y la base de datos respondan. */
function useSaludSistema() {
  const [salud, setSalud] = useState<Salud | null>(null);
  useEffect(() => {
    let activo = true;
    const consultar = () =>
      api.get<{ status: string; pgvector: string | null }>("/health")
        .then((r) => activo && setSalud({ ok: r.data.status === "ok", pgvector: r.data.pgvector }))
        .catch(() => activo && setSalud({ ok: false }));
    void consultar();
    const intervalo = setInterval(consultar, 60_000);
    return () => {
      activo = false;
      clearInterval(intervalo);
    };
  }, []);
  return salud;
}

/** Contratos y fechas pendientes del usuario; se actualiza al cambiar de pantalla. */
function useActividad(ruta: string) {
  const [contratos, setContratos] = useState<Contrato[] | null>(null);
  const [fechas, setFechas] = useState<number | null>(null);
  useEffect(() => {
    let activo = true;
    api.get<Contrato[]>("/contratos").then((r) => activo && setContratos(r.data)).catch(() => {});
    api.get<unknown[]>("/hitos/proximos").then((r) => activo && setFechas(r.data.length)).catch(() => {});
    return () => {
      activo = false;
    };
  }, [ruta]);
  return { contratos, fechas };
}

function colorPuntaje(puntaje: number | null) {
  if (puntaje === null) return { punto: "bg-slate-500", texto: "text-slate-400", borde: "border-slate-600/40" };
  if (puntaje >= 67) return { punto: "bg-red-400", texto: "text-red-300", borde: "border-red-400/30" };
  if (puntaje >= 34) return { punto: "bg-amber-400", texto: "text-amber-200", borde: "border-amber-400/30" };
  return { punto: "bg-emerald-400", texto: "text-emerald-300", borde: "border-emerald-400/30" };
}

/* ------------------------------------------------------------------- piezas */

function Seccion({ titulo, compacta, children }: { titulo: string; compacta: boolean; children: ReactNode }) {
  return (
    <div className="space-y-1">
      {compacta
        ? <div className="mx-auto mb-2 h-px w-6 bg-white/10" />
        : <p className="px-3 pb-1 font-mono text-[10px] tracking-[0.16em] text-slate-500 uppercase">{titulo}</p>}
      {children}
    </div>
  );
}

function EnlaceMenu({ to, icono, children, compacta, fin = false, extra }: {
  to: string;
  icono: ReactNode;
  children: ReactNode;
  compacta: boolean;
  fin?: boolean;
  extra?: ReactNode;
}) {
  return (
    <NavLink to={to} end={fin} title={compacta ? String(children) : undefined}
      className={({ isActive }) =>
        `group relative flex items-center gap-3 rounded-lg py-2 text-sm font-medium transition-all ${compacta ? "justify-center px-0" : "px-3"} ${
          isActive
            ? "bg-linear-to-r from-blue-500/20 to-transparent text-white"
            : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100"
        }`}>
      {({ isActive }) => (
        <>
          {isActive && <span className="absolute top-1.5 bottom-1.5 left-0 w-[3px] rounded-full bg-blue-400 shadow-[0_0_10px_rgb(96_165_250)]" />}
          <span className={isActive ? "text-blue-300" : "text-slate-500 group-hover:text-slate-300"}>{icono}</span>
          {!compacta && <span className="flex-1 truncate">{children}</span>}
          {!compacta && extra}
        </>
      )}
    </NavLink>
  );
}

function BarraLateral({ compacta, onCompactar, onNavegar, tema, onCambiarTema }: {
  compacta: boolean;
  onCompactar?: () => void;
  onNavegar?: () => void;
  tema: Tema;
  onCambiarTema: () => void;
}) {
  const { usuario, cerrarSesion } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const salud = useSaludSistema();
  const esAdmin = usuario?.rol === "ADMINISTRADOR";
  const { contratos, fechas } = useActividad(pathname);
  const iniciales = usuario ? `${usuario.nombres[0] ?? ""}${usuario.apellidos[0] ?? ""}`.toUpperCase() : "";

  const lista = contratos ?? [];
  const analizados = lista.filter((c) => c.puntaje_riesgo_global !== null);
  const altos = analizados.filter((c) => Number(c.puntaje_riesgo_global) >= 67).length;
  const recientes = [...lista].sort((a, b) => b.fecha_creacion.localeCompare(a.fecha_creacion)).slice(0, 5);

  function nuevoAnalisis() {
    onNavegar?.();
    navigate("/");
    setTimeout(() => document.getElementById("nuevo-analisis")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }

  return (
    <div className="relative flex h-full flex-col overflow-hidden border-r border-white/[0.06] bg-[#1a2130] text-slate-300"
      onClick={(e) => { if ((e.target as HTMLElement).closest("a")) onNavegar?.(); }}>
      {/* Brillos de fondo */}
      <div className="pointer-events-none absolute -top-24 -left-24 h-64 w-64 rounded-full bg-blue-500/12 blur-3xl" />
      <div className="pointer-events-none absolute bottom-24 -right-24 h-56 w-56 rounded-full bg-violet-500/8 blur-3xl" />
      <div className="reticula pointer-events-none absolute inset-0 opacity-60" />

      {/* Marca */}
      <div className={`relative flex h-16 shrink-0 items-center border-b border-white/[0.06] ${compacta ? "justify-center px-2" : "justify-between px-4"}`}>
        <Link to="/"><Marca compacta={compacta} /></Link>
        {!compacta && onCompactar && (
          <button onClick={onCompactar} title="Contraer menú" aria-label="Contraer menú"
            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-white/[0.06] hover:text-slate-200">
            <IconoBarraLateral tamano={17} />
          </button>
        )}
      </div>

      <div className="relative flex-1 space-y-5 overflow-y-auto px-3 py-4">
        {/* Acción principal */}
        <button onClick={nuevoAnalisis} title="Nuevo análisis"
          className={`group relative flex w-full items-center gap-2 overflow-hidden rounded-lg bg-linear-to-r from-blue-600 to-indigo-600 py-2.5 text-sm font-semibold text-white shadow-[0_8px_24px_-10px_rgb(77_123_255/0.9)] ring-1 ring-white/10 transition-all hover:brightness-110 ${
            compacta ? "justify-center px-0" : "justify-center px-3"}`}>
          <span className="absolute inset-0 -translate-x-full bg-linear-to-r from-transparent via-white/20 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
          <IconoMas tamano={17} />
          {!compacta && "Nuevo análisis"}
        </button>

        {/* Indicadores rápidos */}
        {!compacta && contratos && (
          <div className="grid grid-cols-3 gap-1.5">
            {[
              { valor: lista.length, etiqueta: "Contratos", color: "text-blue-300" },
              { valor: altos, etiqueta: "Riesgo alto", color: altos ? "text-red-300" : "text-emerald-300" },
              { valor: fechas ?? "—", etiqueta: "Fechas", color: fechas ? "text-amber-200" : "text-slate-300" },
            ].map((k) => (
              <div key={k.etiqueta} className="rounded-lg border border-white/[0.06] bg-white/[0.025] px-2 py-2 text-center">
                <p className={`font-mono text-lg leading-none font-semibold ${k.color}`}>{k.valor}</p>
                <p className="mt-1 text-[10px] leading-tight text-slate-500">{k.etiqueta}</p>
              </div>
            ))}
          </div>
        )}

        <Seccion titulo="Análisis" compacta={compacta}>
          <EnlaceMenu to="/" fin compacta={compacta} icono={<IconoPanel />}
            extra={fechas ? (
              <span className="flex items-center gap-1 rounded-full bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-200" title="Fechas próximas">
                <IconoCalendario tamano={11} />{fechas}
              </span>
            ) : null}>
            Panel de contratos
          </EnlaceMenu>
          <EnlaceMenu to="/estadisticas" compacta={compacta} icono={<IconoGrafico />}>Estadísticas</EnlaceMenu>
        </Seccion>

        {/* Contratos recientes */}
        {recientes.length > 0 && (
          <Seccion titulo="Recientes" compacta={compacta}>
            <ul className={compacta ? "flex flex-col items-center gap-1.5" : "space-y-0.5"}>
              {recientes.map((c) => {
                const puntaje = c.puntaje_riesgo_global !== null ? Number(c.puntaje_riesgo_global) : null;
                const color = colorPuntaje(puntaje);
                const activo = pathname === `/contratos/${c.id_contrato}`;
                return (
                  <li key={c.id_contrato} className={compacta ? "" : "w-full"}>
                    <Link to={`/contratos/${c.id_contrato}`} title={`${c.nombre_archivo}${puntaje !== null ? ` · riesgo ${puntaje.toFixed(0)}` : ""}`}
                      className={`flex items-center gap-2.5 rounded-lg text-[13px] transition-colors ${
                        compacta ? "h-8 w-8 justify-center" : "px-3 py-1.5"} ${
                        activo ? "bg-white/[0.07] text-white" : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-200"}`}>
                      <span className={`h-2 w-2 shrink-0 rounded-full ${color.punto} ${activo ? "shadow-[0_0_8px_currentColor]" : ""}`} />
                      {!compacta && (
                        <>
                          <span className="min-w-0 flex-1 truncate">{c.nombre_archivo.replace(/\.pdf$/i, "")}</span>
                          <span className={`rounded border px-1 font-mono text-[10px] ${color.texto} ${color.borde}`}>
                            {puntaje !== null ? puntaje.toFixed(0) : "—"}
                          </span>
                        </>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Seccion>
        )}

        {esAdmin && (
          <Seccion titulo="Administración" compacta={compacta}>
            <EnlaceMenu to="/admin/usuarios" compacta={compacta} icono={<IconoUsuarios />}>Usuarios</EnlaceMenu>
            <EnlaceMenu to="/admin/parametros" compacta={compacta} icono={<IconoAjustes />}>Parámetros</EnlaceMenu>
            <EnlaceMenu to="/admin/corpus" compacta={compacta} icono={<IconoLibro />}>Corpus legal</EnlaceMenu>
            <EnlaceMenu to="/admin/evaluacion" compacta={compacta} icono={<IconoChip />}>Evaluación del modelo</EnlaceMenu>
            <EnlaceMenu to="/admin/auditoria" compacta={compacta} icono={<IconoActividad />}>Auditoría</EnlaceMenu>
          </Seccion>
        )}
      </div>

      {/* Tema claro / oscuro */}
      <div className="relative mx-3 mb-2">
        <SelectorTema tema={tema} onCambiar={onCambiarTema} compacta={compacta} />
      </div>

      {/* Estado del sistema */}
      <div className={`relative mx-3 mb-3 rounded-lg border border-white/[0.06] bg-black/30 ${compacta ? "grid place-items-center py-2.5" : "px-3 py-2"}`}
        title={salud?.ok ? `API operativa · PostgreSQL · pgvector ${salud.pgvector ?? ""}` : "Estado del sistema"}>
        <div className="flex items-center gap-2 text-xs">
          <span className="relative flex h-2 w-2">
            {salud?.ok && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-50" />}
            <span className={`relative inline-flex h-2 w-2 rounded-full ${salud === null ? "bg-slate-500" : salud.ok ? "bg-emerald-400" : "bg-red-400"}`} />
          </span>
          {!compacta && (
            <span className="text-slate-300">{salud === null ? "Comprobando..." : salud.ok ? "Sistema operativo" : "API sin conexión"}</span>
          )}
        </div>
        {!compacta && salud?.ok && (
          <div className="mt-1 flex items-center gap-1.5 font-mono text-[10.5px] text-slate-500">
            <IconoBaseDatos tamano={12} />pgvector {salud.pgvector ?? "—"} · RAG listo
          </div>
        )}
      </div>

      {/* Usuario */}
      {usuario && (
        <div className={`relative flex items-center gap-3 border-t border-white/[0.06] py-3 ${compacta ? "flex-col px-2" : "px-4"}`}>
          <span className="relative grid h-9 w-9 shrink-0 place-items-center rounded-full bg-linear-to-br from-slate-600 to-slate-800 text-xs font-semibold text-white ring-2 ring-blue-500/30"
            title={compacta ? `${usuario.nombres} ${usuario.apellidos}` : undefined}>
            {iniciales}
            <span className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#1a2130] bg-emerald-400" />
          </span>
          {!compacta && (
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-sm font-medium text-slate-100">{usuario.nombres} {usuario.apellidos}</p>
              <p className="truncate text-xs text-slate-500">
                {ETIQUETA_ROL[usuario.rol]}{usuario.nombre_empresa && ` · ${usuario.nombre_empresa}`}
              </p>
            </div>
          )}
          <button onClick={cerrarSesion} title="Cerrar sesión" aria-label="Cerrar sesión"
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-red-500/10 hover:text-red-300">
            <IconoSalir />
          </button>
        </div>
      )}

      {compacta && onCompactar && (
        <button onClick={onCompactar} title="Expandir menú" aria-label="Expandir menú"
          className="relative mx-auto mb-3 rounded-md p-1.5 text-slate-500 hover:bg-white/[0.06] hover:text-slate-200">
          <IconoChevronDerecha tamano={16} />
        </button>
      )}
    </div>
  );
}

/** Estructura de las pantallas internas: barra lateral fija (contraíble) y área de contenido con el tema elegido. */
export default function Layout() {
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [compacta, setCompacta] = useState(() => {
    try {
      return localStorage.getItem(CLAVE_COMPACTO) === "1";
    } catch {
      return false;
    }
  });
  const [tema, setTema] = useState<Tema>(temaInicial);
  const { pathname } = useLocation();

  useEffect(() => setMenuAbierto(false), [pathname]);

  function cambiarTema() {
    setTema((t) => {
      const nuevo: Tema = t === "oscuro" ? "claro" : "oscuro";
      try {
        localStorage.setItem(CLAVE_TEMA, nuevo);
      } catch {
        /* sin almacenamiento: solo dura en esta visita */
      }
      return nuevo;
    });
  }

  function alternar() {
    setCompacta((c) => {
      try {
        localStorage.setItem(CLAVE_COMPACTO, c ? "0" : "1");
      } catch {
        /* sin almacenamiento: solo dura en esta visita */
      }
      return !c;
    });
  }

  return (
    <div className={`min-h-screen ${tema === "oscuro" ? "bg-[#1d2432]" : "bg-[#e9edf3]"}`}>
      {/* Escritorio */}
      <aside className={`fixed inset-y-0 left-0 z-30 hidden transition-[width] duration-300 lg:block ${compacta ? "w-[76px]" : "w-64"}`}>
        <BarraLateral compacta={compacta} onCompactar={alternar} tema={tema} onCambiarTema={cambiarTema} />
      </aside>

      {/* Móvil */}
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-white/[0.06] bg-[#1a2130] px-4 lg:hidden">
        <Marca />
        <button onClick={() => setMenuAbierto(true)} aria-label="Abrir menú" className="rounded-md p-2 text-slate-300 hover:bg-white/10">
          <IconoMenu />
        </button>
      </div>
      {menuAbierto && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setMenuAbierto(false)} />
          <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw]">
            <BarraLateral compacta={false} onNavegar={() => setMenuAbierto(false)} tema={tema} onCambiarTema={cambiarTema} />
            <button onClick={() => setMenuAbierto(false)} aria-label="Cerrar menú"
              className="absolute top-4 -right-12 rounded-md bg-[#1a2130] p-2 text-slate-300">
              <IconoCerrar />
            </button>
          </aside>
        </div>
      )}

      {/* Contenido con el tema elegido (oscuro suave o claro suave) */}
      <div className={`${tema === "oscuro" ? "tema-app" : "tema-claro"} transition-[padding] duration-300 ${compacta ? "lg:pl-[76px]" : "lg:pl-64"}`}>
        <Outlet />
      </div>
    </div>
  );
}

interface Miga {
  texto: string;
  to?: string;
}

/** Encabezado de cada pantalla: ruta, título, descripción y acciones. */
export function EncabezadoPagina({ migas = [], titulo, descripcion, acciones }: {
  migas?: Miga[];
  titulo: ReactNode;
  descripcion?: ReactNode;
  acciones?: ReactNode;
}) {
  return (
    <header className="sticky top-14 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-xl lg:top-0">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-6 py-4">
        <div className="min-w-0">
          {migas.length > 0 && (
            <nav aria-label="Ruta" className="mb-1 flex flex-wrap items-center gap-1 font-mono text-[11px] tracking-wide text-slate-500 uppercase">
              {migas.map((m, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <IconoChevronDerecha tamano={12} className="text-slate-400" />}
                  {m.to ? <Link to={m.to} className="hover:text-blue-700">{m.texto}</Link> : <span className="text-slate-600">{m.texto}</span>}
                </span>
              ))}
            </nav>
          )}
          <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{titulo}</h1>
          {descripcion && <div className="mt-0.5 text-sm text-slate-500">{descripcion}</div>}
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </div>
    </header>
  );
}