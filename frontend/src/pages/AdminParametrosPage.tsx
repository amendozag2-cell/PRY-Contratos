import { useEffect, useMemo, useState } from "react";
import { EncabezadoPagina } from "../components/Layout";
import { api, getErrorMessage } from "../api/client";
import ModalConfirmacion from "../components/ModalConfirmacion";
import { IconoBuscar, IconoCandado, IconoRecargar } from "../components/Iconos";
import type { CambioParametro, Parametro } from "../types";

/** Unidad que se muestra junto al campo, para que el número se entienda. */
const UNIDADES: Record<string, string> = {
  SESION_MINUTOS_EXPIRACION: "min",
  MAX_PAGINAS_CONTRATO: "páginas",
  MAX_CONTRATOS_DIARIOS: "por día",
  TIEMPO_MAX_ANALISIS_SEG: "s",
  PLAZO_PAGO_MAX_DIAS: "días",
  RAG_TOP_K: "fragmentos",
  CHUNK_TAMANIO: "caracteres",
  CHUNK_SOLAPAMIENTO: "caracteres",
  EMBEDDING_DIMENSION: "dimensiones",
  DIAS_ALERTA_HITO: "días",
};

function formatoNumero(n: number) {
  return n.toLocaleString("es-EC", { maximumFractionDigits: 4 });
}

function rango(p: Parametro) {
  const { valor_minimo: min, valor_maximo: max } = p;
  if (min !== null && max !== null) return `Entre ${formatoNumero(min)} y ${formatoNumero(max)}`;
  if (min !== null) return `Mínimo ${formatoNumero(min)}`;
  if (max !== null) return `Máximo ${formatoNumero(max)}`;
  return null;
}

/** Misma validación que hace el servidor, para avisar antes de guardar. */
function validar(p: Parametro, texto: string): string {
  const valor = texto.trim();
  if (!valor) return "Escribe un valor";
  if (p.tipo_dato === "ENTERO" || p.tipo_dato === "DECIMAL") {
    const n = Number(valor.replace(",", "."));
    if (!Number.isFinite(n)) return "Debe ser un número";
    if (p.tipo_dato === "ENTERO" && !Number.isInteger(n)) return "Debe ser un número entero";
    if ((p.valor_minimo !== null && n < p.valor_minimo) || (p.valor_maximo !== null && n > p.valor_maximo)) {
      return rango(p) ?? "Fuera de rango";
    }
  }
  return "";
}

function textoValor(p: Parametro, valor: string) {
  if (p.tipo_dato === "BOOLEANO") return valor === "true" ? "Sí" : "No";
  const unidad = UNIDADES[p.codigo];
  return unidad ? `${valor} ${unidad}` : valor;
}

// ---------------------------------------------------------------- historial
function Historial({ parametro }: { parametro: Parametro }) {
  const [cambios, setCambios] = useState<CambioParametro[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get<CambioParametro[]>(`/admin/parametros/${parametro.codigo}/historial`)
      .then((r) => setCambios(r.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, [parametro.codigo, parametro.valor]);

  if (error) return <p className="text-xs text-red-700">{error}</p>;
  if (!cambios) return <p className="text-xs text-slate-500">Cargando historial...</p>;
  if (cambios.length === 0) return <p className="text-xs text-slate-500">Nunca se ha modificado: tiene el valor inicial.</p>;
  return (
    <ul className="space-y-1.5 text-xs">
      {cambios.map((c, i) => (
        <li key={i} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600">
          <span className="tabular-nums text-slate-500">{new Date(c.fecha_evento).toLocaleString("es-EC")}</span>
          <span className="font-mono">
            <span className="text-slate-500 line-through">{c.valor_anterior ?? "—"}</span>
            {" → "}
            <span className="font-semibold text-slate-800">{c.valor_nuevo ?? "—"}</span>
          </span>
          {c.correo_usuario && <span className="text-slate-500">por {c.correo_usuario}</span>}
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------- un parámetro
function FilaParametro({ parametro, onGuardar }: {
  parametro: Parametro;
  onGuardar: (p: Parametro, valor: string) => void;
}) {
  const [valor, setValor] = useState(parametro.valor);
  const [verHistorial, setVerHistorial] = useState(false);
  useEffect(() => setValor(parametro.valor), [parametro.valor]);

  const cambiado = valor.trim() !== parametro.valor;
  const error = cambiado ? validar(parametro, valor) : "";
  const numerico = parametro.tipo_dato === "ENTERO" || parametro.tipo_dato === "DECIMAL";
  const unidad = UNIDADES[parametro.codigo];
  const textoRango = rango(parametro);

  return (
    <div className={`px-4 py-4 sm:px-5 ${cambiado ? "bg-blue-50/60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium text-slate-900">{parametro.nombre}</h3>
            {!parametro.editable && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                <IconoCandado tamano={12} /> Solo lectura
              </span>
            )}
          </div>
          {parametro.descripcion && <p className="mt-0.5 text-sm text-slate-500">{parametro.descripcion}</p>}
          <p className="mt-1 font-mono text-[11px] text-slate-400">{parametro.codigo}</p>
        </div>

        <div className="w-full sm:w-64">
          {parametro.editable ? (
            parametro.tipo_dato === "BOOLEANO" ? (
              <button role="switch" aria-checked={valor === "true"} aria-label={parametro.nombre}
                onClick={() => setValor(valor === "true" ? "false" : "true")}
                className={`relative h-6 w-11 rounded-full transition-colors ${valor === "true" ? "bg-blue-600" : "bg-slate-300"}`}>
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${valor === "true" ? "left-5.5" : "left-0.5"}`} />
              </button>
            ) : (
              <div className={`flex items-center rounded-lg border bg-white focus-within:border-blue-500 ${error ? "border-red-400" : "border-slate-300"}`}>
                <input
                  type={numerico ? "number" : "text"}
                  inputMode={parametro.tipo_dato === "ENTERO" ? "numeric" : parametro.tipo_dato === "DECIMAL" ? "decimal" : undefined}
                  step={parametro.tipo_dato === "DECIMAL" ? "0.01" : numerico ? "1" : undefined}
                  min={parametro.valor_minimo ?? undefined}
                  max={parametro.valor_maximo ?? undefined}
                  value={valor}
                  maxLength={255}
                  onChange={(e) => setValor(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && cambiado && !error) onGuardar(parametro, valor.trim());
                    if (e.key === "Escape") setValor(parametro.valor);
                  }}
                  aria-label={parametro.nombre}
                  aria-invalid={Boolean(error)}
                  className={`w-full min-w-0 rounded-lg bg-transparent px-3 py-2 text-sm focus:outline-none ${numerico ? "tabular-nums" : "font-mono"}`}
                />
                {unidad && <span className="shrink-0 pr-3 text-xs text-slate-500">{unidad}</span>}
              </div>
            )
          ) : (
            <p className="rounded-lg border border-dashed border-slate-300 px-3 py-2 font-mono text-sm text-slate-600">
              {textoValor(parametro, parametro.valor)}
            </p>
          )}
          <p className={`mt-1 text-xs ${error ? "text-red-700" : "text-slate-500"}`}>
            {error || textoRango || (parametro.tipo_dato === "TEXTO" ? "Texto" : "")}
          </p>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
        {cambiado && (
          <>
            <button onClick={() => onGuardar(parametro, valor.trim())} disabled={Boolean(error)}
              className="rounded-lg bg-blue-600 px-3 py-1.5 font-medium text-white hover:bg-blue-500 disabled:opacity-40">
              Guardar cambio
            </button>
            <button onClick={() => setValor(parametro.valor)} className="text-slate-600 hover:underline">
              Deshacer
            </button>
          </>
        )}
        <span className="text-slate-500">
          {parametro.fecha_modificacion
            ? `Modificado el ${new Date(parametro.fecha_modificacion).toLocaleString("es-EC")}${
                parametro.modificado_por ? ` por ${parametro.modificado_por}` : ""}`
            : "Valor inicial"}
        </span>
        <button onClick={() => setVerHistorial((v) => !v)} className="text-blue-700 hover:underline">
          {verHistorial ? "Ocultar historial" : "Ver historial"}
        </button>
      </div>
      {verHistorial && (
        <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
          <Historial parametro={parametro} />
        </div>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function AdminParametrosPage() {
  const [parametros, setParametros] = useState<Parametro[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [filtro, setFiltro] = useState("");
  const [pendiente, setPendiente] = useState<{ parametro: Parametro; valor: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  function cargar() {
    setCargando(true);
    api.get<Parametro[]>("/admin/parametros")
      .then((r) => {
        setParametros(r.data);
        setError("");
      })
      .catch((e) => setError(getErrorMessage(e)))
      .finally(() => setCargando(false));
  }

  useEffect(cargar, []);

  async function guardar() {
    if (!pendiente) return;
    setGuardando(true);
    setError("");
    try {
      const { data } = await api.put<Parametro>(`/admin/parametros/${pendiente.parametro.codigo}`, {
        valor: pendiente.valor,
      });
      setParametros((lista) => lista.map((p) => (p.codigo === data.codigo ? data : p)));
      setAviso(`«${data.nombre}» ahora es ${textoValor(data, data.valor)}.`);
      setTimeout(() => setAviso(""), 5000);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setGuardando(false);
      setPendiente(null);
    }
  }

  // Agrupados por grupo, en el orden que manda el servidor
  const grupos = useMemo(() => {
    const texto = filtro.trim().toLowerCase();
    const mapa = new Map<string, { nombre: string; parametros: Parametro[] }>();
    for (const p of parametros) {
      if (texto && !`${p.nombre} ${p.codigo} ${p.descripcion ?? ""}`.toLowerCase().includes(texto)) continue;
      if (!mapa.has(p.grupo.codigo)) mapa.set(p.grupo.codigo, { nombre: p.grupo.nombre, parametros: [] });
      mapa.get(p.grupo.codigo)!.parametros.push(p);
    }
    return [...mapa.entries()];
  }, [parametros, filtro]);

  const editables = parametros.filter((p) => p.editable).length;
  const ultimo = parametros
    .filter((p) => p.fecha_modificacion)
    .sort((a, b) => b.fecha_modificacion!.localeCompare(a.fecha_modificacion!))[0];

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Administración" }, { texto: "Parámetros" }]}
        titulo="Parámetros del sistema"
        descripcion="Valores que controlan la sesión, la carga de contratos, el análisis con IA, el corpus y las alertas."
        acciones={
          <button onClick={cargar} disabled={cargando}
            className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50">
            <IconoRecargar tamano={16} /> Actualizar
          </button>
        }
      />

      <main className="space-y-6 px-6 py-6">
        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {aviso && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{aviso}</p>}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-sm text-slate-500">Parámetros</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-slate-900">{parametros.length}</p>
            <p className="text-xs text-slate-500">{editables} editables · {parametros.length - editables} solo lectura</p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:col-span-2">
            <p className="text-sm text-slate-500">Último cambio</p>
            {ultimo ? (
              <>
                <p className="mt-1 truncate font-medium text-slate-900">{ultimo.nombre}: {textoValor(ultimo, ultimo.valor)}</p>
                <p className="text-xs text-slate-500">
                  {new Date(ultimo.fecha_modificacion!).toLocaleString("es-EC")}
                  {ultimo.modificado_por && ` · ${ultimo.modificado_por}`}
                </p>
              </>
            ) : (
              <p className="mt-1 text-sm text-slate-600">Todos los parámetros tienen su valor inicial.</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1">
            <IconoBuscar tamano={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
            <input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Buscar parámetro"
              aria-label="Buscar parámetro"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-blue-500 focus:outline-none" />
          </div>
          <nav className="flex flex-wrap gap-1.5" aria-label="Grupos">
            {grupos.map(([codigo, g]) => (
              <a key={codigo} href={`#grupo-${codigo}`}
                className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-700 hover:border-blue-400">
                {g.nombre}
              </a>
            ))}
          </nav>
        </div>

        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Los cambios se aplican de inmediato a todos los usuarios y quedan registrados en la auditoría con el valor
          anterior y el nuevo. Pulsa Enter para guardar o Escape para deshacer.
        </p>

        {cargando && parametros.length === 0 && <p className="text-sm text-slate-500">Cargando parámetros...</p>}
        {!cargando && grupos.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-500">Ningún parámetro coincide con «{filtro}».</p>
        )}

        {grupos.map(([codigo, g]) => (
          <section key={codigo} id={`grupo-${codigo}`} className="scroll-mt-28 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <header className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3 sm:px-5">
              <h2 className="text-sm font-semibold text-slate-800">{g.nombre}</h2>
              <span className="text-xs text-slate-500">{g.parametros.length} parámetro{g.parametros.length === 1 ? "" : "s"}</span>
            </header>
            <div className="divide-y divide-slate-200">
              {g.parametros.map((p) => (
                <FilaParametro key={p.codigo} parametro={p} onGuardar={(parametro, valor) => setPendiente({ parametro, valor })} />
              ))}
            </div>
          </section>
        ))}
      </main>

      <ModalConfirmacion
        abierto={pendiente !== null}
        titulo="Cambiar parámetro"
        mensaje={pendiente
          ? `«${pendiente.parametro.nombre}» pasará de ${textoValor(pendiente.parametro, pendiente.parametro.valor)} a ${
              textoValor(pendiente.parametro, pendiente.valor)}. El cambio se aplica de inmediato.`
          : ""}
        textoConfirmar="Guardar"
        procesando={guardando}
        onConfirmar={guardar}
        onCancelar={() => setPendiente(null)}
      />
    </>
  );
}