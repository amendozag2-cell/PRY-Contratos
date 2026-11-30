import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, getErrorMessage } from "../api/client";
import ModalConfirmacion from "./ModalConfirmacion";
import { IconoBuscar, IconoDescargar, IconoMas, IconoSubir } from "./Iconos";
import type { CasoEvaluacion, NivelCodigo, OpcionesEvaluacion } from "../types";

export const COLOR_NIVEL: Record<NivelCodigo, string> = {
  ALTO: "bg-red-100 text-red-800",
  MEDIO: "bg-amber-100 text-amber-800",
  BAJO: "bg-green-100 text-green-800",
};
export const NOMBRE_NIVEL: Record<NivelCodigo, string> = { ALTO: "Alto", MEDIO: "Medio", BAJO: "Bajo" };

export function InsigniaNivel({ nivel }: { nivel: NivelCodigo | null }) {
  if (!nivel) return <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs text-slate-600">Sin respuesta</span>;
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_NIVEL[nivel]}`}>{NOMBRE_NIVEL[nivel]}</span>;
}

async function descargar(url: string, nombre: string) {
  const { data } = await api.get<Blob>(url, { responseType: "blob" });
  const enlace = document.createElement("a");
  enlace.href = URL.createObjectURL(data);
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(enlace.href);
}
export { descargar };

// ------------------------------------------------------------------ formulario
interface Formulario {
  codigo: string;
  titulo: string;
  texto: string;
  papel: string;
  tipo_contrato: string;
  nivel_esperado: string;
  categoria_esperada: string;
  documento_esperado: string;
  articulo_esperado: string;
  fuente: string;
  validado_por: string;
  observacion: string;
}

const VACIO: Formulario = {
  codigo: "", titulo: "", texto: "", papel: "PRESTADOR", tipo_contrato: "SERVICIOS", nivel_esperado: "ALTO",
  categoria_esperada: "", documento_esperado: "", articulo_esperado: "", fuente: "", validado_por: "", observacion: "",
};

function ModalCaso({ caso, opciones, sugerido, onGuardado, onCerrar }: {
  caso: CasoEvaluacion | null;
  opciones: OpcionesEvaluacion;
  sugerido: string;
  onGuardado: () => void;
  onCerrar: () => void;
}) {
  const [f, setF] = useState<Formulario>(() => caso ? {
    codigo: caso.codigo, titulo: caso.titulo ?? "", texto: caso.texto, papel: caso.papel.codigo,
    tipo_contrato: caso.tipo_contrato?.codigo ?? "", nivel_esperado: caso.nivel_esperado.codigo,
    categoria_esperada: caso.categoria_esperada?.codigo ?? "", documento_esperado: caso.documento_esperado ?? "",
    articulo_esperado: caso.articulo_esperado ?? "", fuente: caso.fuente ?? "", validado_por: caso.validado_por ?? "",
    observacion: caso.observacion ?? "",
  } : { ...VACIO, codigo: sugerido });
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const campo = (k: keyof Formulario) => ({
    value: f[k],
    onChange: (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value })),
  });

  useEffect(() => {
    function alPresionar(e: KeyboardEvent) {
      if (e.key === "Escape" && !guardando) onCerrar();
    }
    window.addEventListener("keydown", alPresionar);
    return () => window.removeEventListener("keydown", alPresionar);
  }, [guardando, onCerrar]);

  async function guardar(e: FormEvent) {
    e.preventDefault();
    setGuardando(true);
    setError("");
    try {
      if (caso) await api.put(`/admin/evaluacion/casos/${caso.id_caso}`, f);
      else await api.post("/admin/evaluacion/casos", f);
      onGuardado();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !guardando) onCerrar(); }}>
      <form onSubmit={guardar} role="dialog" aria-modal="true" aria-labelledby="caso-titulo"
        className="aparecer flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="border-b border-slate-200 px-6 py-4">
          <h2 id="caso-titulo" className="text-lg font-semibold text-slate-900">{caso ? `Editar caso ${caso.codigo}` : "Nuevo caso de prueba"}</h2>
          <p className="text-sm text-slate-500">Una cláusula con el nivel de riesgo que le corresponde según la norma citada.</p>
        </div>
        <div className="grid gap-4 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          <label className="text-sm">
            <span className="etiqueta">Código *</span>
            <input {...campo("codigo")} required maxLength={20} pattern="[A-Za-z0-9_.\-]+" className="campo font-mono uppercase" />
          </label>
          <label className="text-sm">
            <span className="etiqueta">Título de la cláusula</span>
            <input {...campo("titulo")} maxLength={255} placeholder="Ej.: TERCERA.- PENALIDAD" className="campo" />
          </label>
          <label className="text-sm sm:col-span-2">
            <span className="etiqueta">Texto de la cláusula *</span>
            <textarea {...campo("texto")} required minLength={10} maxLength={8000} rows={5} className="campo resize-y" />
          </label>
          <label className="text-sm">
            <span className="etiqueta">Papel del usuario *</span>
            <select {...campo("papel")} className="campo">
              {opciones.papeles.map((p) => <option key={p.codigo} value={p.codigo}>{p.nombre}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="etiqueta">Tipo de contrato</span>
            <select {...campo("tipo_contrato")} className="campo">
              <option value="">No indicado</option>
              {opciones.tipos_contrato.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre}</option>)}
            </select>
          </label>
          <fieldset className="text-sm sm:col-span-2">
            <legend className="etiqueta">Nivel de riesgo esperado *</legend>
            <div className="grid grid-cols-3 gap-2">
              {(["ALTO", "MEDIO", "BAJO"] as const).map((n) => (
                <button key={n} type="button" onClick={() => setF((v) => ({ ...v, nivel_esperado: n }))}
                  className={`rounded-lg border px-3 py-2 font-medium ${f.nivel_esperado === n
                    ? `${COLOR_NIVEL[n]} border-transparent ring-2 ring-blue-500` : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}>
                  {NOMBRE_NIVEL[n]}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="text-sm">
            <span className="etiqueta">Categoría esperada</span>
            <select {...campo("categoria_esperada")} className="campo">
              <option value="">Ninguna / no evaluar</option>
              {opciones.categorias.map((c) => <option key={c.codigo} value={c.codigo}>{c.nombre}</option>)}
            </select>
          </label>
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 sm:col-span-2">
            <p className="text-sm font-medium text-slate-700">Norma que el RAG debería recuperar (opcional)</p>
            <p className="mb-2 text-xs text-slate-500">Sirve para medir si la búsqueda en el corpus encuentra la norma correcta.</p>
            <div className="grid gap-2 sm:grid-cols-[1fr_10rem]">
              <input {...campo("documento_esperado")} maxLength={255} placeholder="Documento (ej.: Código del Trabajo)" className="campo" />
              <input {...campo("articulo_esperado")} maxLength={60} placeholder="Artículo (ej.: Art. 8)" className="campo" />
            </div>
          </div>
          <label className="text-sm">
            <span className="etiqueta">Fuente</span>
            <input {...campo("fuente")} maxLength={150} placeholder="Ej.: Contrato real anonimizado" className="campo" />
          </label>
          <label className="text-sm">
            <span className="etiqueta">Observación</span>
            <input {...campo("observacion")} maxLength={2000} className="campo" />
          </label>
          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700 sm:col-span-2">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-6 py-4">
          <button type="button" onClick={onCerrar} disabled={guardando} className="btn-secundario">Cancelar</button>
          <button type="submit" disabled={guardando} className="btn-primario">{guardando ? "Guardando..." : "Guardar caso"}</button>
        </div>
      </form>
    </div>
  );
}

// ------------------------------------------------------------------ pestaña de casos
export default function CasosEvaluacion({ opciones, onCambio }: { opciones: OpcionesEvaluacion; onCambio: () => void }) {
  const [casos, setCasos] = useState<CasoEvaluacion[]>([]);
  const [buscar, setBuscar] = useState("");
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [editando, setEditando] = useState<CasoEvaluacion | null | "nuevo">(null);
  const [porEliminar, setPorEliminar] = useState<CasoEvaluacion | null>(null);
  const [procesando, setProcesando] = useState(false);
  const archivo = useRef<HTMLInputElement | null>(null);

  function cargar() {
    api.get<CasoEvaluacion[]>("/admin/evaluacion/casos")
      .then((r) => setCasos(r.data))
      .catch((e) => setError(getErrorMessage(e)));
  }
  useEffect(cargar, []);

  function avisar(texto: string) {
    setAviso(texto);
    setTimeout(() => setAviso(""), 5000);
  }

  async function importar(seleccionado: File | undefined) {
    if (!seleccionado) return;
    setProcesando(true);
    setError("");
    try {
      const datos = new FormData();
      datos.append("archivo", seleccionado);
      const { data } = await api.post<{ creados: number; actualizados: number }>("/admin/evaluacion/casos/importar", datos);
      avisar(`Importación lista: ${data.creados} casos nuevos y ${data.actualizados} actualizados.`);
      cargar();
      onCambio();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(false);
      if (archivo.current) archivo.current.value = "";
    }
  }

  async function eliminar() {
    if (!porEliminar) return;
    setProcesando(true);
    try {
      await api.delete(`/admin/evaluacion/casos/${porEliminar.id_caso}`);
      avisar(`Caso ${porEliminar.codigo} eliminado.`);
      cargar();
      onCambio();
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setProcesando(false);
      setPorEliminar(null);
    }
  }

  const texto = buscar.trim().toLowerCase();
  const visibles = casos.filter((c) => !texto || `${c.codigo} ${c.titulo ?? ""} ${c.texto}`.toLowerCase().includes(texto));
  const conteo = (n: NivelCodigo) => casos.filter((c) => c.nivel_esperado.codigo === n).length;
  const siguiente = `CL-${String(casos.length + 1).padStart(3, "0")}`;

  return (
    <div className="space-y-5">
      {error && <p className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm whitespace-pre-line text-red-700">{error.replaceAll(" | ", "\n")}</p>}
      {aviso && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{aviso}</p>}

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Casos", casos.length, "en el conjunto de prueba"],
          ["Riesgo alto", conteo("ALTO"), "etiquetados"],
          ["Riesgo medio", conteo("MEDIO"), "etiquetados"],
          ["Riesgo bajo", conteo("BAJO"), "etiquetados"],
        ].map(([t, v, d]) => (
          <div key={t} className="card p-4">
            <p className="kicker">{t}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">{v}</p>
            <p className="text-xs text-slate-500">{d}</p>
          </div>
        ))}
      </div>
      {casos.length > 0 && (conteo("ALTO") === 0 || conteo("MEDIO") === 0 || conteo("BAJO") === 0) && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          Falta al menos un nivel de riesgo. Incluye casos de los tres niveles para que las métricas por nivel tengan sentido.
        </p>
      )}

      <div className="card flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-56 flex-1">
          <IconoBuscar tamano={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400" />
          <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por código o texto"
            aria-label="Buscar casos" className="campo py-1.5 pl-9" />
        </div>
        <button onClick={() => descargar("/admin/evaluacion/casos/plantilla", "plantilla_casos_evaluacion.csv").catch((e) => setError(getErrorMessage(e)))}
          className="btn-secundario"><IconoDescargar tamano={16} /> Plantilla CSV</button>
        <button onClick={() => archivo.current?.click()} disabled={procesando} className="btn-secundario">
          <IconoSubir tamano={16} /> {procesando ? "Importando..." : "Importar CSV"}
        </button>
        <input ref={archivo} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => importar(e.target.files?.[0])} />
        <button onClick={() => setEditando("nuevo")} className="btn-primario"><IconoMas tamano={16} /> Nuevo caso</button>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className="px-4 py-2.5">Código</th>
              <th className="px-3 py-2.5">Cláusula</th>
              <th className="hidden px-3 py-2.5 md:table-cell">Papel</th>
              <th className="px-3 py-2.5">Esperado</th>
              <th className="hidden px-3 py-2.5 lg:table-cell">Categoría</th>
              <th className="hidden px-3 py-2.5 xl:table-cell">Norma esperada</th>
              <th className="px-4 py-2.5"><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visibles.length === 0 && (
              <tr><td colSpan={8} className="p-10 text-center text-slate-500">
                {casos.length === 0
                  ? "Aún no hay casos. Descarga la plantilla, llénala en Excel con cláusulas etiquetadas e impórtala."
                  : "Ningún caso coincide con la búsqueda."}
              </td></tr>
            )}
            {visibles.map((c) => (
              <tr key={c.id_caso} className="align-top hover:bg-slate-50/80">
                <td className="px-4 py-3 font-mono text-xs text-slate-700">{c.codigo}</td>
                <td className="max-w-md px-3 py-3">
                  {c.titulo && <p className="font-medium text-slate-800">{c.titulo}</p>}
                  <p className="line-clamp-2 text-slate-600" title={c.texto}>{c.texto}</p>
                </td>
                <td className="hidden px-3 py-3 text-slate-600 md:table-cell">{c.papel.nombre}</td>
                <td className="px-3 py-3"><InsigniaNivel nivel={c.nivel_esperado.codigo as NivelCodigo} /></td>
                <td className="hidden px-3 py-3 text-slate-600 lg:table-cell">{c.categoria_esperada?.nombre ?? "—"}</td>
                <td className="hidden px-3 py-3 text-slate-600 xl:table-cell">
                  {c.documento_esperado || c.articulo_esperado ? [c.documento_esperado, c.articulo_esperado].filter(Boolean).join(", ") : "—"}
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <button onClick={() => setEditando(c)} className="text-xs text-blue-700 hover:underline">Editar</button>
                  <button onClick={() => setPorEliminar(c)} className="ml-3 text-xs text-red-700 hover:underline">Eliminar</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editando !== null && (
        <ModalCaso caso={editando === "nuevo" ? null : editando} opciones={opciones} sugerido={siguiente}
          onCerrar={() => setEditando(null)}
          onGuardado={() => { setEditando(null); avisar("Caso guardado."); cargar(); onCambio(); }} />
      )}
      <ModalConfirmacion
        abierto={porEliminar !== null}
        titulo="Eliminar caso de prueba"
        mensaje={`El caso ${porEliminar?.codigo ?? ""} ya no se usará en nuevas evaluaciones. Los resultados de evaluaciones anteriores se conservan.`}
        textoConfirmar="Eliminar"
        tono="peligro"
        procesando={procesando}
        onConfirmar={eliminar}
        onCancelar={() => setPorEliminar(null)}
      />
    </div>
  );
}