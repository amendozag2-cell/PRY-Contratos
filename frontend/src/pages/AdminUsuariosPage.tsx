import { useEffect, useRef, useState } from "react";
import { EncabezadoPagina, ETIQUETA_ROL } from "../components/Layout";
import { api, getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import ModalConfirmacion from "../components/ModalConfirmacion";
import { IconoBuscar, IconoCerrar, IconoChevronDerecha, IconoUsuarios } from "../components/Iconos";
import type { PaginaUsuarios, Rol, UsuarioAdmin, UsuarioAdminDetalle } from "../types";

const TAMANIO = 15;
const ROLES: Rol[] = ["FREELANCER", "PYME", "ADMINISTRADOR"];

const COLOR_ROL: Record<Rol, string> = {
  FREELANCER: "bg-blue-100 text-blue-800",
  PYME: "bg-teal-100 text-teal-800",
  ADMINISTRADOR: "bg-purple-100 text-purple-800",
};

/** "hace 5 min", "hace 3 días"... o la fecha si pasó más de un mes. */
function haceTiempo(fecha: string | null) {
  if (!fecha) return "Nunca";
  const segundos = Math.round((Date.now() - new Date(fecha).getTime()) / 1000);
  if (segundos < 60) return "Hace un momento";
  const minutos = Math.round(segundos / 60);
  if (minutos < 60) return `Hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `Hace ${horas} h`;
  const dias = Math.round(horas / 24);
  if (dias < 30) return dias === 1 ? "Ayer" : `Hace ${dias} días`;
  return new Date(fecha).toLocaleDateString("es-EC", { day: "2-digit", month: "short", year: "numeric" });
}

function Iniciales({ usuario, grande = false }: { usuario: UsuarioAdmin; grande?: boolean }) {
  const texto = `${usuario.nombres[0] ?? ""}${usuario.apellidos[0] ?? ""}`.toUpperCase();
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-semibold ${
      usuario.estado === "A" ? "bg-blue-100 text-blue-800" : "bg-slate-200 text-slate-500"} ${
      grande ? "h-12 w-12 text-base" : "h-9 w-9 text-xs"}`}>
      {texto || "?"}
    </span>
  );
}

function InsigniaEstado({ estado }: { estado: "A" | "I" }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${
      estado === "A" ? "bg-green-100 text-green-800" : "bg-slate-200 text-slate-600"}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${estado === "A" ? "bg-green-500" : "bg-slate-400"}`} />
      {estado === "A" ? "Activo" : "Inactivo"}
    </span>
  );
}

// --------------------------------------------------------- modal con motivo
function ModalDesactivar({ usuario, procesando, onConfirmar, onCancelar }: {
  usuario: UsuarioAdmin;
  procesando: boolean;
  onConfirmar: (motivo: string) => void;
  onCancelar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const valido = motivo.trim().length >= 5;
  const campo = useRef<HTMLTextAreaElement | null>(null);
  useEffect(() => campo.current?.focus(), []);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !procesando) onCancelar(); }}
      onKeyDown={(e) => { if (e.key === "Escape" && !procesando) onCancelar(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="desactivar-titulo"
        className="aparecer w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="desactivar-titulo" className="text-lg font-semibold text-slate-800">Desactivar cuenta</h2>
        <p className="mt-1 text-sm text-slate-600">
          <strong>{usuario.nombres} {usuario.apellidos}</strong> ({usuario.correo}) perderá el acceso de inmediato,
          incluso si tiene la sesión abierta. Sus contratos y su historial se conservan y puedes reactivarla cuando quieras.
        </p>
        <label className="mt-4 block text-sm">
          <span className="font-medium text-slate-700">Motivo <span className="text-red-600">*</span></span>
          <textarea ref={campo} value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={3} maxLength={255}
            placeholder="Ej.: Solicitud del propio usuario, uso indebido del sistema..."
            className="mt-1 w-full resize-none rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
          <span className="mt-1 flex justify-between text-xs text-slate-500">
            <span>Queda registrado en la auditoría.</span>
            <span className="tabular-nums">{motivo.length}/255</span>
          </span>
        </label>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button onClick={onCancelar} disabled={procesando}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60">
            Cancelar
          </button>
          <button onClick={() => onConfirmar(motivo.trim())} disabled={!valido || procesando}
            className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:opacity-50">
            {procesando ? "Desactivando..." : "Desactivar cuenta"}
          </button>
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------- panel de detalle
function PanelUsuario({ id, propio, onCerrar, onCambio }: {
  id: number;
  propio: boolean;
  onCerrar: () => void;
  onCambio: (u: UsuarioAdmin) => void;
}) {
  const [detalle, setDetalle] = useState<UsuarioAdminDetalle | null>(null);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [rol, setRol] = useState<Rol>("FREELANCER");
  const [empresa, setEmpresa] = useState("");
  const [ruc, setRuc] = useState("");
  const [confirmarRol, setConfirmarRol] = useState(false);
  const [desactivar, setDesactivar] = useState(false);
  const [reactivar, setReactivar] = useState(false);
  const [procesando, setProcesando] = useState(false);

  useEffect(() => {
    setDetalle(null);
    setError("");
    setAviso("");
    api.get<UsuarioAdminDetalle>(`/admin/usuarios/${id}`)
      .then((r) => {
        setDetalle(r.data);
        setRol(r.data.rol.codigo);
      })
      .catch((e) => setError(getErrorMessage(e)));
  }, [id]);

  // Escape cierra el panel (si no hay un modal abierto encima)
  const hayModal = confirmarRol || desactivar || reactivar;
  useEffect(() => {
    function alPresionar(e: KeyboardEvent) {
      if (e.key === "Escape" && !hayModal) onCerrar();
    }
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, [hayModal, onCerrar]);

  function aplicar(datos: UsuarioAdminDetalle, mensaje: string) {
    setDetalle(datos);
    setRol(datos.rol.codigo);
    setEmpresa("");
    setRuc("");
    onCambio(datos);
    setAviso(mensaje);
    setTimeout(() => setAviso(""), 4000);
  }

  async function guardarRol() {
    setProcesando(true);
    setError("");
    try {
      const { data } = await api.patch<UsuarioAdminDetalle>(`/admin/usuarios/${id}/rol`, {
        rol, nombre_empresa: empresa || null, ruc_empresa: ruc || null,
      });
      aplicar(data, `Ahora es ${ETIQUETA_ROL[data.rol.codigo]}.`);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(false);
      setConfirmarRol(false);
    }
  }

  async function cambiarEstado(estado: "A" | "I", motivo?: string) {
    setProcesando(true);
    setError("");
    try {
      const { data } = await api.patch<UsuarioAdminDetalle>(`/admin/usuarios/${id}/estado`, { estado, motivo });
      aplicar(data, estado === "A" ? "La cuenta fue reactivada." : "La cuenta fue desactivada.");
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(false);
      setDesactivar(false);
      setReactivar(false);
    }
  }

  const necesitaEmpresa = rol === "PYME" && !detalle?.nombre_empresa;
  const rolCambiado = detalle && rol !== detalle.rol.codigo;
  const rucValido = ruc === "" || /^\d{13}$/.test(ruc);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[2px]"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !hayModal) onCerrar(); }}>
      <aside role="dialog" aria-modal="true" aria-label="Detalle del usuario"
        className="flex h-full w-full max-w-lg flex-col overflow-hidden bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <span className="font-mono text-[11px] tracking-wide text-slate-500 uppercase">Usuario #{id}</span>
          <button onClick={onCerrar} aria-label="Cerrar" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <IconoCerrar />
          </button>
        </div>

        {!detalle && !error && <p className="p-6 text-sm text-slate-500">Cargando...</p>}

        {detalle && (
          <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5">
            {/* Cabecera */}
            <div className="flex items-start gap-4">
              <Iniciales usuario={detalle} grande />
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-lg font-semibold text-slate-900">{detalle.nombres} {detalle.apellidos}</h2>
                <p className="truncate text-sm text-slate-500">{detalle.correo}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_ROL[detalle.rol.codigo]}`}>
                    {ETIQUETA_ROL[detalle.rol.codigo]}
                  </span>
                  <InsigniaEstado estado={detalle.estado} />
                  {detalle.acceso_google && (
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">Google vinculado</span>
                  )}
                </div>
              </div>
            </div>

            {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            {aviso && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{aviso}</p>}

            {/* Cifras */}
            <div className="grid grid-cols-3 gap-2">
              {[
                ["Contratos", detalle.contratos],
                ["Analizados", detalle.contratos_analizados],
                ["Firmados", detalle.contratos_firmados],
              ].map(([etiqueta, valor]) => (
                <div key={etiqueta} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
                  <p className="text-xl font-semibold tabular-nums text-slate-900">{valor}</p>
                  <p className="text-xs text-slate-500">{etiqueta}</p>
                </div>
              ))}
            </div>

            {/* Datos */}
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
              <dt className="text-slate-500">Registro</dt>
              <dd className="text-slate-800">{new Date(detalle.fecha_creacion).toLocaleString("es-EC")}</dd>
              <dt className="text-slate-500">Último acceso</dt>
              <dd className="text-slate-800">
                {detalle.fecha_ultimo_acceso ? new Date(detalle.fecha_ultimo_acceso).toLocaleString("es-EC") : "Nunca"}
              </dd>
              <dt className="text-slate-500">Acceso</dt>
              <dd className="text-slate-800">{detalle.acceso_google ? "Google (y contraseña si la creó)" : "Correo y contraseña"}</dd>
              {detalle.nombre_empresa && (
                <>
                  <dt className="text-slate-500">Empresa</dt>
                  <dd className="text-slate-800">{detalle.nombre_empresa}</dd>
                </>
              )}
              {detalle.ruc_empresa && (
                <>
                  <dt className="text-slate-500">RUC</dt>
                  <dd className="font-mono text-slate-800">{detalle.ruc_empresa}</dd>
                </>
              )}
            </dl>

            {/* Gestión */}
            <section className="space-y-4 rounded-xl border border-slate-200 p-4">
              <h3 className="text-xs font-semibold tracking-wide text-slate-500 uppercase">Gestión de la cuenta</h3>
              {propio ? (
                <p className="text-sm text-slate-600">
                  Esta es tu propia cuenta: no puedes cambiar tu rol ni desactivarla. Otro administrador puede hacerlo.
                </p>
              ) : (
                <>
                  <div>
                    <label htmlFor="rol_usuario" className="text-sm font-medium text-slate-700">Rol</label>
                    <div className="mt-1 flex gap-2">
                      <select id="rol_usuario" value={rol} onChange={(e) => setRol(e.target.value as Rol)}
                        className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
                        {ROLES.map((r) => <option key={r} value={r}>{ETIQUETA_ROL[r]}</option>)}
                      </select>
                      <button onClick={() => setConfirmarRol(true)}
                        disabled={!rolCambiado || procesando || (necesitaEmpresa && !empresa.trim()) || !rucValido}
                        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40">
                        Guardar
                      </button>
                    </div>
                    {rol === "ADMINISTRADOR" && rolCambiado && (
                      <p className="mt-1.5 text-xs text-amber-700">
                        Tendrá acceso a la auditoría, el corpus legal, los usuarios y los parámetros del sistema.
                      </p>
                    )}
                    {necesitaEmpresa && (
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        <input value={empresa} onChange={(e) => setEmpresa(e.target.value)} maxLength={150}
                          placeholder="Nombre de la empresa *"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none" />
                        <input value={ruc} onChange={(e) => setRuc(e.target.value.replace(/\D/g, ""))} maxLength={13}
                          inputMode="numeric" placeholder="RUC (opcional)"
                          className={`rounded-lg border bg-white px-3 py-2 font-mono text-sm focus:outline-none ${
                            rucValido ? "border-slate-300 focus:border-blue-500" : "border-red-400"}`} />
                        {!rucValido && <p className="text-xs text-red-700 sm:col-span-2">El RUC debe tener 13 dígitos.</p>}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                    <p className="text-sm text-slate-600">
                      {detalle.estado === "A"
                        ? "La cuenta está activa."
                        : "La cuenta está desactivada: no puede iniciar sesión."}
                    </p>
                    {detalle.estado === "A" ? (
                      <button onClick={() => setDesactivar(true)} disabled={procesando}
                        className="rounded-lg border border-red-300 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50">
                        Desactivar cuenta
                      </button>
                    ) : (
                      <button onClick={() => setReactivar(true)} disabled={procesando}
                        className="rounded-lg border border-green-300 px-4 py-2 text-sm font-medium text-green-700 hover:bg-green-50">
                        Reactivar cuenta
                      </button>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Actividad */}
            <section>
              <h3 className="mb-2 text-xs font-semibold tracking-wide text-slate-500 uppercase">Actividad reciente</h3>
              {detalle.actividad.length === 0 ? (
                <p className="text-sm text-slate-500">Sin actividad registrada.</p>
              ) : (
                <ol className="relative space-y-3 border-l border-slate-200 pl-4">
                  {detalle.actividad.map((ev) => (
                    <li key={ev.id_auditoria} className="relative">
                      <span className={`absolute top-1.5 -left-[21px] h-2.5 w-2.5 rounded-full ring-4 ring-white ${
                        ev.resultado === "EXITO" ? "bg-blue-500" : "bg-red-500"}`} />
                      <p className="text-sm font-medium text-slate-800">{ev.accion_nombre}</p>
                      <p className="text-xs text-slate-500">
                        {new Date(ev.fecha_evento).toLocaleString("es-EC")}
                        {ev.correo_usuario && ev.correo_usuario !== detalle.correo && ` · por ${ev.correo_usuario}`}
                      </p>
                      {ev.observacion && <p className="mt-0.5 text-xs text-slate-600">{ev.observacion}</p>}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
        {!detalle && error && <p className="m-5 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </aside>

      {detalle && (
        <>
          <ModalConfirmacion
            abierto={confirmarRol}
            titulo="Cambiar rol"
            mensaje={`${detalle.nombres} ${detalle.apellidos} pasará de ${ETIQUETA_ROL[detalle.rol.codigo]} a ${ETIQUETA_ROL[rol]}. El cambio se aplica de inmediato y queda en la auditoría.`}
            textoConfirmar="Cambiar rol"
            procesando={procesando}
            onConfirmar={guardarRol}
            onCancelar={() => setConfirmarRol(false)}
          />
          <ModalConfirmacion
            abierto={reactivar}
            titulo="Reactivar cuenta"
            mensaje={`${detalle.nombres} ${detalle.apellidos} podrá volver a iniciar sesión y verá sus contratos como antes.`}
            textoConfirmar="Reactivar"
            procesando={procesando}
            onConfirmar={() => cambiarEstado("A")}
            onCancelar={() => setReactivar(false)}
          />
          {desactivar && (
            <ModalDesactivar usuario={detalle} procesando={procesando}
              onConfirmar={(motivo) => cambiarEstado("I", motivo)} onCancelar={() => setDesactivar(false)} />
          )}
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function AdminUsuariosPage() {
  const { usuario: yo } = useAuth();
  const [datos, setDatos] = useState<PaginaUsuarios | null>(null);
  const [error, setError] = useState("");
  const [buscarEscrito, setBuscarEscrito] = useState("");
  const [buscar, setBuscar] = useState("");
  const [rol, setRol] = useState<Rol | "">("");
  const [estado, setEstado] = useState<"" | "A" | "I">("");
  const [pagina, setPagina] = useState(1);
  const [seleccionado, setSeleccionado] = useState<number | null>(null);
  const [recarga, setRecarga] = useState(0);

  // Espera a que el administrador deje de escribir antes de buscar
  useEffect(() => {
    const t = setTimeout(() => {
      setBuscar(buscarEscrito.trim());
      setPagina(1);
    }, 350);
    return () => clearTimeout(t);
  }, [buscarEscrito]);

  useEffect(() => {
    const params: Record<string, string | number> = { pagina, tamanio: TAMANIO };
    if (buscar) params.buscar = buscar;
    if (rol) params.rol = rol;
    if (estado) params.estado = estado;
    api.get<PaginaUsuarios>("/admin/usuarios", { params })
      .then((r) => {
        setDatos(r.data);
        setError("");
      })
      .catch((e) => setError(getErrorMessage(e)));
  }, [buscar, rol, estado, pagina, recarga]);

  const totales = datos?.totales;
  const totalPaginas = datos ? Math.max(1, Math.ceil(datos.total / TAMANIO)) : 1;
  const hayFiltros = Boolean(buscar || rol || estado);

  const tarjetas = totales
    ? [
        { etiqueta: "Usuarios registrados", valor: totales.total, detalle: `${totales.activos} activos` },
        { etiqueta: "Freelancers", valor: totales.por_rol.FREELANCER ?? 0, detalle: "Cuentas activas" },
        { etiqueta: "PYMEs", valor: totales.por_rol.PYME ?? 0, detalle: "Cuentas activas" },
        { etiqueta: "Inactivos", valor: totales.inactivos, detalle: `${totales.por_rol.ADMINISTRADOR ?? 0} administradores activos` },
      ]
    : [];

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Administración" }, { texto: "Usuarios" }]}
        titulo="Usuarios del sistema"
        descripcion="Consulta las cuentas, cambia su rol o desactívalas. Nada se elimina: todo queda en la auditoría."
      />

      <main className="space-y-6 px-6 py-6">
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {tarjetas.length > 0 && (
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {tarjetas.map((t) => (
              <div key={t.etiqueta} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-sm text-slate-500">{t.etiqueta}</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{t.valor}</p>
                <p className="mt-0.5 text-xs text-slate-500">{t.detalle}</p>
              </div>
            ))}
          </div>
        )}

        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="relative min-w-56 flex-1">
            <IconoBuscar tamano={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
            <input value={buscarEscrito} onChange={(e) => setBuscarEscrito(e.target.value)} maxLength={100}
              placeholder="Buscar por nombre, correo, empresa o RUC" aria-label="Buscar usuarios"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-blue-500 focus:outline-none" />
          </div>
          <select value={rol} onChange={(e) => { setRol(e.target.value as Rol | ""); setPagina(1); }} aria-label="Filtrar por rol"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm">
            <option value="">Todos los roles</option>
            {ROLES.map((r) => <option key={r} value={r}>{ETIQUETA_ROL[r]}</option>)}
          </select>
          <div className="flex rounded-lg border border-slate-300 p-0.5 text-sm" role="group" aria-label="Filtrar por estado">
            {([["", "Todos"], ["A", "Activos"], ["I", "Inactivos"]] as const).map(([valor, texto]) => (
              <button key={valor} onClick={() => { setEstado(valor); setPagina(1); }}
                className={`rounded-md px-3 py-1.5 ${estado === valor ? "bg-blue-600 font-medium text-white" : "text-slate-600 hover:bg-slate-100"}`}>
                {texto}
              </button>
            ))}
          </div>
          {hayFiltros && (
            <button onClick={() => { setBuscarEscrito(""); setRol(""); setEstado(""); setPagina(1); }}
              className="text-sm text-blue-700 hover:underline">
              Limpiar filtros
            </button>
          )}
        </div>

        {/* Tabla */}
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr>
                <th className="p-3">Usuario</th>
                <th className="p-3">Rol</th>
                <th className="hidden p-3 md:table-cell">Empresa</th>
                <th className="hidden p-3 lg:table-cell">Acceso</th>
                <th className="p-3 text-right">Contratos</th>
                <th className="hidden p-3 sm:table-cell">Último acceso</th>
                <th className="p-3">Estado</th>
                <th className="p-3"><span className="sr-only">Abrir</span></th>
              </tr>
            </thead>
            <tbody>
              {datos?.elementos.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-10 text-center text-slate-500">
                    <IconoUsuarios tamano={28} className="mx-auto mb-2 text-slate-400" />
                    No hay usuarios con estos filtros.
                  </td>
                </tr>
              )}
              {datos?.elementos.map((u) => (
                <tr key={u.id_usuario} onClick={() => setSeleccionado(u.id_usuario)}
                  className={`cursor-pointer border-t border-slate-200 hover:bg-slate-50 ${u.estado === "I" ? "opacity-60" : ""}`}>
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <Iniciales usuario={u} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">
                          {u.nombres} {u.apellidos}
                          {u.id_usuario === yo?.id_usuario && <span className="ml-1.5 text-xs font-normal text-slate-500">(tú)</span>}
                        </p>
                        <p className="truncate text-xs text-slate-500">{u.correo}</p>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_ROL[u.rol.codigo]}`}>
                      {ETIQUETA_ROL[u.rol.codigo]}
                    </span>
                  </td>
                  <td className="hidden max-w-48 truncate p-3 text-slate-600 md:table-cell">{u.nombre_empresa ?? "—"}</td>
                  <td className="hidden p-3 text-slate-600 lg:table-cell">{u.acceso_google ? "Google" : "Contraseña"}</td>
                  <td className="p-3 text-right tabular-nums text-slate-800">{u.contratos}</td>
                  <td className="hidden p-3 whitespace-nowrap text-slate-600 sm:table-cell"
                    title={u.fecha_ultimo_acceso ? new Date(u.fecha_ultimo_acceso).toLocaleString("es-EC") : undefined}>
                    {haceTiempo(u.fecha_ultimo_acceso)}
                  </td>
                  <td className="p-3"><InsigniaEstado estado={u.estado} /></td>
                  <td className="p-3 text-slate-400"><IconoChevronDerecha tamano={16} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
          <span>{datos?.total ?? 0} usuario{datos?.total === 1 ? "" : "s"}{hayFiltros ? " con estos filtros" : ""}</span>
          <div className="flex items-center gap-2">
            <button disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40">Anterior</button>
            <span>Página {pagina} de {totalPaginas}</span>
            <button disabled={pagina >= totalPaginas} onClick={() => setPagina(pagina + 1)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 disabled:opacity-40">Siguiente</button>
          </div>
        </div>
      </main>

      {seleccionado !== null && (
        <PanelUsuario
          id={seleccionado}
          propio={seleccionado === yo?.id_usuario}
          onCerrar={() => setSeleccionado(null)}
          onCambio={() => setRecarga((n) => n + 1)}
        />
      )}
    </>
  );
}