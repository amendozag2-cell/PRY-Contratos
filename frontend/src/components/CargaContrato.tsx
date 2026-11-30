import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router";
import axios from "axios";
import { api, getErrorMessage } from "../api/client";
import { useAuth } from "../context/AuthContext";
import CampoContexto from "./CampoContexto";
import { IconoAlerta, IconoArchivo, IconoCerrar, IconoSubir } from "./Iconos";
import type { CargaContratoRespuesta, OpcionCatalogo } from "../types";

function tamanoLegible(bytes: number) {
  return bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(0)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function CargaContrato() {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const [tipos, setTipos] = useState<OpcionCatalogo[]>([]);
  const [roles, setRoles] = useState<OpcionCatalogo[]>([]);
  const [tipo, setTipo] = useState("");
  const [rol, setRol] = useState(usuario?.rol === "PYME" ? "CONTRATANTE" : "PRESTADOR");
  const [contexto, setContexto] = useState("");
  const [analizar, setAnalizar] = useState(true);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState("");
  const [duplicado, setDuplicado] = useState<number | null>(null);
  const entrada = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<OpcionCatalogo[]>("/contratos/tipos"),
      api.get<OpcionCatalogo[]>("/contratos/roles-parte"),
    ])
      .then(([t, r]) => {
        setTipos(t.data);
        setRoles(r.data);
      })
      .catch((e) => setError(getErrorMessage(e)));
  }, []);

  function elegir(f: File | undefined | null) {
    setError("");
    if (!f) return;
    if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") {
      setError(`«${f.name}» no es un PDF. Selecciona el contrato en formato PDF.`);
      return;
    }
    setArchivo(f);
  }

  function soltar(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    elegir(e.dataTransfer.files?.[0]);
  }

  async function subir(e: FormEvent) {
    e.preventDefault();
    if (!archivo) return;
    setError("");
    setDuplicado(null);
    setSubiendo(true);
    const datos = new FormData();
    datos.append("archivo", archivo);
    if (tipo) datos.append("tipo_contrato", tipo);
    if (rol) datos.append("rol_parte", rol);
    if (contexto.trim()) datos.append("contexto", contexto.trim());
    try {
      const { data } = await api.post<CargaContratoRespuesta>("/contratos", datos);
      navigate(`/contratos/${data.contrato.id_contrato}${analizar ? "?analizar=1" : ""}`);
    } catch (err) {
      setError(getErrorMessage(err));
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        setDuplicado(err.response.data?.detail?.id_contrato ?? null);
      }
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <form id="nuevo-analisis" onSubmit={subir} className="card scroll-mt-24 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="font-semibold text-slate-900">Nuevo análisis</h2>
          <p className="text-xs text-slate-500">PDF digital o escaneado, en castellano, hasta 15 páginas. Los escaneados se leen con OCR.</p>
        </div>
        <span className="kicker">Paso 1 de 3 · Carga</span>
      </div>

      <div className="grid gap-6 p-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
        {/* Archivo y tipo */}
        <div className="space-y-4">
          <div>
            <span className="etiqueta">Contrato (PDF)</span>
            <input ref={entrada} id="contrato_archivo" type="file" accept="application/pdf,.pdf" className="sr-only"
              onChange={(e) => elegir(e.target.files?.[0])} />
            {archivo ? (
              <div className="flex items-center gap-3 rounded-lg border border-slate-300 bg-slate-50 p-3">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-md bg-red-50 font-mono text-[10px] font-semibold text-red-700 ring-1 ring-red-200">
                  PDF
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{archivo.name}</p>
                  <p className="font-mono text-xs text-slate-500">{tamanoLegible(archivo.size)}</p>
                </div>
                <button type="button" onClick={() => { setArchivo(null); if (entrada.current) entrada.current.value = ""; }}
                  aria-label="Quitar archivo" className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">
                  <IconoCerrar tamano={16} />
                </button>
              </div>
            ) : (
              <button type="button" onClick={() => entrada.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setArrastrando(true); }}
                onDragLeave={() => setArrastrando(false)} onDrop={soltar}
                className={`flex w-full flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors ${
                  arrastrando ? "border-blue-500 bg-blue-50" : "border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50"
                }`}>
                <span className="mb-2 grid h-10 w-10 place-items-center rounded-full bg-white text-blue-600 ring-1 ring-slate-200">
                  <IconoSubir />
                </span>
                <span className="text-sm font-medium text-slate-700">Arrastra el PDF aquí o <span className="text-blue-700">selecciónalo</span></span>
                <span className="mt-0.5 text-xs text-slate-500">Un archivo por análisis</span>
              </button>
            )}
          </div>

          <div>
            <label htmlFor="contrato_tipo" className="etiqueta">Tipo de contrato <span className="font-normal text-slate-400">(opcional)</span></label>
            <select id="contrato_tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="campo">
              <option value="">Detectar / no indicar</option>
              {tipos.map((t) => <option key={t.codigo} value={t.codigo}>{t.nombre}</option>)}
            </select>
          </div>
        </div>

        {/* Contexto */}
        <CampoContexto roles={roles} rol={rol} onRol={setRol} contexto={contexto} onContexto={setContexto} />
      </div>

      {error && (
        <p role="alert" className="mx-5 mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <IconoAlerta tamano={16} className="shrink-0" />
          {error}
          {duplicado && (
            <button type="button" onClick={() => navigate(`/contratos/${duplicado}`)} className="font-medium underline">
              Ver el contrato cargado
            </button>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-5 py-3">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={analizar} onChange={(e) => setAnalizar(e.target.checked)} />
          Analizar riesgos al terminar la carga
        </label>
        <div className="flex items-center gap-3">
          {subiendo && <span className="text-xs text-slate-500">Los escaneados tardan unos segundos por página (OCR).</span>}
          <button disabled={subiendo || !archivo} className="btn-primario">
            {subiendo ? (
              <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />Leyendo el contrato...</>
            ) : (
              <><IconoArchivo tamano={16} />{analizar ? "Cargar y analizar" : "Cargar contrato"}</>
            )}
          </button>
        </div>
      </div>
    </form>
  );
}