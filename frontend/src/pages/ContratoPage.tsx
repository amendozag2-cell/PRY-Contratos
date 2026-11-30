import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { api, getErrorMessage } from "../api/client";
import axios from "axios";
import { EncabezadoPagina } from "../components/Layout";
import {
  IconoAlerta, IconoArchivo, IconoCalendario, IconoCheck, IconoChip, IconoCorreo, IconoDescargar, IconoFirma,
  IconoFlechaIzquierda, IconoPanel, IconoPapelera, IconoRecargar,
} from "../components/Iconos";
import CampoContexto from "../components/CampoContexto";
import Contrapropuesta from "../components/Contrapropuesta";
import DetalleClausula from "../components/DetalleClausula";
import ModalConfirmacion from "../components/ModalConfirmacion";
import ModalCorreo from "../components/ModalCorreo";
import PanelFirma from "../components/PanelFirma";
import PanelHitos from "../components/PanelHitos";
import TableroContrato from "../components/TableroContrato";
import VisorContrato from "../components/VisorContrato";
import { COLOR_NEUTRO, conAlfa } from "../utils/colores";
import type { ClausulaContrato, CodigoNivel, ContratoDetalle, OpcionCatalogo } from "../types";

function Insignia({ clausula }: { clausula: ClausulaContrato }) {
  const nivel = clausula.nivel_riesgo;
  if (!nivel) return null;
  return (
    <span className="badge font-semibold" style={{ color: nivel.color_hex, backgroundColor: conAlfa(nivel.color_hex, 0.1) }}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: nivel.color_hex }} />
      {nivel.nombre}
    </span>
  );
}

/** Encabezado de las tarjetas de esta pantalla. */
function TituloTarjeta({ titulo, detalle, acciones }: { titulo: string; detalle?: string; acciones?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5">
      <div>
        <h2 className="font-semibold text-slate-900">{titulo}</h2>
        {detalle && <p className="text-xs text-slate-500">{detalle}</p>}
      </div>
      {acciones}
    </div>
  );
}

type Pestana = "resumen" | "clausulas" | "acordado" | "fechas" | "firma";

export default function ContratoPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [contrato, setContrato] = useState<ContratoDetalle | null>(null);
  const [error, setError] = useState("");
  const [pagina, setPagina] = useState(1);
  const [seleccionada, setSeleccionada] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<CodigoNivel | "">("");
  const [analizando, setAnalizando] = useState(false);
  const refs = useRef<Record<number, HTMLLIElement | null>>({});
  const [params, setParams] = useSearchParams();
  const autoAnalisis = useRef(false);
  // Edición del contexto (papel en el contrato y lo acordado)
  const [roles, setRoles] = useState<OpcionCatalogo[]>([]);
  const [editando, setEditando] = useState(false);
  const [rolEdicion, setRolEdicion] = useState("");
  const [contextoEdicion, setContextoEdicion] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [contextoPendiente, setContextoPendiente] = useState(false);
  // Confirmación para quitar del historial
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const [quitando, setQuitando] = useState(false);
  // Negociación (Avance 6)
  const [generandoCp, setGenerandoCp] = useState(false);
  const [correoAbierto, setCorreoAbierto] = useState(false);
  const [descargandoInforme, setDescargandoInforme] = useState(false);
  // Pestañas de la pantalla
  const [pestana, setPestana] = useState<Pestana>("resumen");
  const [verContexto, setVerContexto] = useState(false);

  useEffect(() => {
    api.get<ContratoDetalle>(`/contratos/${id}`)
      .then((r) => setContrato(r.data))
      .catch((e) => setError(getErrorMessage(e)));
  }, [id]);

  useEffect(() => {
    api.get<OpcionCatalogo[]>("/contratos/roles-parte").then((r) => setRoles(r.data)).catch(() => {});
  }, []);

  // Si viene de "Cargar y analizar", el análisis empieza solo (una vez)
  useEffect(() => {
    if (!contrato || autoAnalisis.current || params.get("analizar") !== "1") return;
    autoAnalisis.current = true;
    setParams({}, { replace: true });
    if (contrato.estado_analisis !== "ANALIZADO") void analizar();
  }, [contrato, params]); // eslint-disable-line react-hooks/exhaustive-deps

  async function analizar() {
    if (!contrato) return;
    setError("");
    setAnalizando(true);
    try {
      const { data } = await api.post<ContratoDetalle>(`/contratos/${contrato.id_contrato}/analizar`);
      setContrato(data);
      setFiltro("");
      setContextoPendiente(false);
    } catch (e) {
      setError(getErrorMessage(e));
      api.get<ContratoDetalle>(`/contratos/${contrato.id_contrato}`).then((r) => setContrato(r.data)).catch(() => {});
    } finally {
      setAnalizando(false);
    }
  }

  async function generarContrapropuestas() {
    if (!contrato) return;
    setError("");
    setGenerandoCp(true);
    try {
      const { data } = await api.post<ContratoDetalle>(`/contratos/${contrato.id_contrato}/contrapropuestas`, {});
      setContrato(data);
      const primera = data.clausulas.find((c) => c.contrapropuesta && c.nivel_riesgo?.codigo === "ALTO")
        ?? data.clausulas.find((c) => c.contrapropuesta);
      if (primera) irAClausula(primera.id_clausula);
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setGenerandoCp(false);
    }
  }

  async function descargarInforme() {
    if (!contrato) return;
    setError("");
    setDescargandoInforme(true);
    try {
      const { data } = await api.get<Blob>(`/contratos/${contrato.id_contrato}/reporte`, { responseType: "blob" });
      const url = URL.createObjectURL(data);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `Informe - ${contrato.nombre_archivo.replace(/\.pdf$/i, "")}.pdf`;
      enlace.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      // Con responseType "blob" el mensaje de error del backend llega como Blob: se lee como JSON
      if (axios.isAxiosError(e) && e.response?.data instanceof Blob) {
        try {
          const cuerpo = JSON.parse(await e.response.data.text());
          setError(typeof cuerpo.detail === "string" ? cuerpo.detail : "No se pudo generar el informe");
        } catch {
          setError("No se pudo generar el informe");
        }
      } else {
        setError(getErrorMessage(e));
      }
    } finally {
      setDescargandoInforme(false);
    }
  }

  function abrirEdicion() {
    if (!contrato) return;
    setRolEdicion(contrato.rol_parte?.codigo ?? "");
    setContextoEdicion(contrato.contexto_usuario ?? "");
    setEditando(true);
  }

  async function guardarContexto() {
    if (!contrato) return;
    setError("");
    setGuardando(true);
    try {
      const { data } = await api.patch<ContratoDetalle>(`/contratos/${contrato.id_contrato}/contexto`, {
        rol_parte: rolEdicion || null,
        contexto_usuario: contextoEdicion.trim() || null,
      });
      setContrato(data);
      setEditando(false);
      setContextoPendiente(data.estado_analisis === "ANALIZADO");
    } catch (e) {
      setError(getErrorMessage(e));
    } finally {
      setGuardando(false);
    }
  }

  function seleccionar(idClausula: number, irAPagina = true) {
    setSeleccionada(idClausula);
    const clausula = contrato?.clausulas.find((c) => c.id_clausula === idClausula);
    if (clausula && irAPagina) setPagina(clausula.numero_pagina);
    refs.current[idClausula]?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  /** Abre la pestaña de cláusulas con la cláusula elegida (desde el mapa, lo acordado, fechas o firma). */
  function irAClausula(idClausula: number) {
    setFiltro("");
    setPestana("clausulas");
    seleccionar(idClausula);
    // La lista se dibuja al cambiar de pestaña: se desplaza cuando ya existe
    setTimeout(() => refs.current[idClausula]?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }

  async function inactivar() {
    if (!contrato) return;
    setQuitando(true);
    try {
      await api.patch(`/contratos/${contrato.id_contrato}/inactivar`);
      navigate("/");
    } catch (e) {
      setError(getErrorMessage(e));
      setQuitando(false);
      setConfirmarQuitar(false);
    }
  }

  if (error && !contrato) {
    return (
      <>
        <EncabezadoPagina migas={[{ texto: "Panel", to: "/" }, { texto: "Contrato" }]} titulo="No se pudo abrir el contrato" />
        <div className="px-6 py-6">
          <p className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <IconoAlerta tamano={16} className="mt-0.5 shrink-0" />{error}
          </p>
          <Link to="/" className="btn-secundario mt-4"><IconoFlechaIzquierda tamano={16} />Volver al panel</Link>
        </div>
      </>
    );
  }
  if (!contrato) {
    return (
      <div className="flex items-center gap-3 px-6 py-10 text-sm text-slate-500">
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-blue-600" />
        Cargando contrato...
      </div>
    );
  }

  const analizado = contrato.estado_analisis === "ANALIZADO";
  const conteo = contrato.niveles.map((n) => ({
    ...n,
    total: contrato.clausulas.filter((c) => c.nivel_riesgo?.codigo === n.codigo).length,
  }));
  const visibles = contrato.clausulas.filter((c) => !filtro || c.nivel_riesgo?.codigo === filtro);
  const riesgosas = contrato.clausulas.filter((c) => c.nivel_riesgo && c.nivel_riesgo.codigo !== "BAJO");
  const conPropuesta = riesgosas.filter((c) => c.contrapropuesta);
  const hayCondicionesPendientes = contrato.condiciones.some((k) => k.cobertura.codigo !== "CUBIERTA");
  const condicionesPendientes = contrato.condiciones.filter((k) => k.cobertura.codigo !== "CUBIERTA").length;
  const pestanas: { clave: Pestana; texto: string; icono: ReactNode; contador?: number | string; alerta?: boolean }[] = [
    { clave: "resumen", texto: "Resumen", icono: <IconoPanel tamano={16} /> },
    { clave: "clausulas", texto: "Cláusulas", icono: <IconoArchivo tamano={16} />, contador: contrato.clausulas.length },
    { clave: "acordado", texto: "Lo acordado", icono: <IconoCheck tamano={16} />,
      contador: contrato.condiciones.length || undefined, alerta: condicionesPendientes > 0 },
    { clave: "fechas", texto: "Fechas clave", icono: <IconoCalendario tamano={16} /> },
    { clave: "firma", texto: "Firma", icono: <IconoFirma tamano={16} /> },
  ];

  return (
    <>
      <EncabezadoPagina
        migas={[{ texto: "Panel", to: "/" }, { texto: `Contrato ${String(contrato.id_contrato).padStart(5, "0")}` }]}
        titulo={contrato.nombre_archivo}
        descripcion={
          <span className="font-mono text-xs">
            {contrato.tipo_contrato ?? "Tipo no indicado"} · {contrato.numero_paginas} págs. · {contrato.numero_clausulas} cláusulas
            {contrato.es_escaneado && " · OCR"}
          </span>
        }
        acciones={
          <>
            <Link to="/" className="btn-fantasma" title="Volver al panel"><IconoFlechaIzquierda tamano={16} /><span className="hidden xl:inline">Panel</span></Link>
            <button onClick={() => setConfirmarQuitar(true)} className="btn-peligro" title="Quitar del historial">
              <IconoPapelera tamano={16} /><span className="hidden xl:inline">Quitar</span>
            </button>
            {analizado && (
              <button onClick={descargarInforme} disabled={descargandoInforme || analizando} className="btn-secundario">
                <IconoDescargar tamano={16} />{descargandoInforme ? "Generando..." : "Informe PDF"}
              </button>
            )}
            {analizado && (
              <button onClick={() => setCorreoAbierto(true)} disabled={analizando} className="btn-secundario">
                <IconoCorreo tamano={16} />Redactar correo
              </button>
            )}
            {analizado && riesgosas.length > 0 && (
              <button onClick={generarContrapropuestas} disabled={generandoCp || analizando} className="btn-secundario"
                title={conPropuesta.length > 0 ? "Vuelve a redactar todas las propuestas de mejora (reemplaza las actuales)" : undefined}>
                <IconoChip tamano={16} />
                {generandoCp ? "Redactando..." : conPropuesta.length > 0 ? "Regenerar propuestas de mejora" : "Generar propuestas de mejora"}
              </button>
            )}
            <button onClick={analizar} disabled={analizando} className="btn-primario">
              {analizando
                ? <><span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />Analizando...</>
                : <><IconoRecargar tamano={16} />{analizado ? "Volver a analizar" : "Analizar riesgos"}</>}
            </button>
          </>
        }
      />

      <div className="space-y-6 px-6 py-6">
        {error && (
          <p role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <IconoAlerta tamano={16} className="mt-0.5 shrink-0" />{error}
          </p>
        )}
        {(generandoCp || analizando) && (
          <div className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800">
            <span className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-blue-200 border-t-blue-600" />
            {analizando
              ? "Recuperando normas del corpus legal (pgvector) y evaluando cada cláusula con el modelo de lenguaje. Suele tardar menos de 20 segundos."
              : "Redactando una propuesta de mejora para cada cláusula de riesgo alto o con advertencia..."}
          </div>
        )}

        {/* Pestañas: cada tema en su propia vista para no saturar la pantalla */}
        <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1" role="tablist" aria-label="Secciones del contrato">
          {pestanas.map((t) => {
            const activa = pestana === t.clave;
            return (
              <button key={t.clave} role="tab" aria-selected={activa} onClick={() => setPestana(t.clave)}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                  activa ? "bg-slate-900 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
                {t.icono}
                {t.texto}
                {t.contador !== undefined && (
                  <span className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    activa ? "bg-white/15 text-white" : t.alerta ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>
                    {t.contador}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* ---------------------------------------------------------------- Resumen */}
        {pestana === "resumen" && (
          <div className="aparecer space-y-6">
            {analizado ? (
              <TableroContrato contrato={contrato} filtro={filtro} seleccionada={seleccionada}
                onFiltro={(codigo) => { setFiltro(codigo); }}
                onSeleccionar={(idc) => irAClausula(idc)} />
            ) : (
              <div className="card p-8 text-center">
                <p className="font-medium text-slate-800">El contrato todavía no se ha analizado</p>
                <p className="mt-1 text-sm text-slate-500">Pulsa «Analizar riesgos» para ver el diagnóstico, los gráficos y el mapa de cláusulas.</p>
              </div>
            )}

            {/* Contexto que dio el usuario */}
            <section className="card">
              <TituloTarjeta titulo="Tu contexto" detalle="Papel en el contrato y lo que acordaste con la otra parte"
                acciones={!editando && <button onClick={abrirEdicion} className="btn-secundario py-1.5">Editar</button>} />
              <div className="p-5">
                {editando ? (
                  <div className="space-y-4">
                    <CampoContexto roles={roles} rol={rolEdicion} onRol={setRolEdicion}
                      contexto={contextoEdicion} onContexto={setContextoEdicion} />
                    <div className="flex gap-2">
                      <button onClick={guardarContexto} disabled={guardando} className="btn-primario">
                        {guardando ? "Guardando..." : "Guardar"}
                      </button>
                      <button onClick={() => setEditando(false)} className="btn-secundario">Cancelar</button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 text-sm">
                    <p>
                      <span className="kicker mr-2">Papel</span>
                      <span className="badge bg-slate-100 text-slate-800">{contrato.rol_parte?.nombre ?? "No indicado"}</span>
                    </p>
                    {contrato.contexto_usuario ? (
                      <>
                        <p className={`leading-relaxed whitespace-pre-line text-slate-700 ${verContexto ? "" : "line-clamp-2"}`}>
                          {contrato.contexto_usuario}
                        </p>
                        {contrato.contexto_usuario.length > 220 && (
                          <button onClick={() => setVerContexto((v) => !v)} className="text-xs font-medium text-blue-700 hover:underline">
                            {verContexto ? "Ver menos ▲" : "Ver todo ▼"}
                          </button>
                        )}
                      </>
                    ) : (
                      <p className="text-slate-500">
                        No indicaste lo que acordaron. Si lo describes, el sistema revisa si cada condición está en el contrato.
                      </p>
                    )}
                    {contextoPendiente && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-amber-800">
                        Guardado. Pulsa «Volver a analizar» para aplicar el nuevo contexto.
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* -------------------------------------------------------------- Cláusulas */}
        {pestana === "clausulas" && (
          <div className="aparecer grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            {/* Cláusulas */}
            <section className="card min-w-0 overflow-hidden">
              <TituloTarjeta titulo={analizado ? "Diagnóstico por cláusula" : "Cláusulas detectadas"}
                detalle={`${visibles.length} de ${contrato.clausulas.length} cláusulas${filtro ? " · filtro activo" : ""}`}
                acciones={analizado && (
                  <div className="flex flex-wrap gap-1">
                    <button onClick={() => setFiltro("")}
                      className={`badge border ${filtro === "" ? "border-slate-900 bg-slate-900 text-white" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                      Todas {contrato.clausulas.length}
                    </button>
                    {conteo.map((n) => (
                      <button key={n.codigo} onClick={() => setFiltro(filtro === n.codigo ? "" : n.codigo)}
                        className="badge border"
                        style={filtro === n.codigo
                          ? { backgroundColor: n.color_hex, borderColor: n.color_hex, color: "#fff" }
                          : { borderColor: conAlfa(n.color_hex, 0.35), color: n.color_hex }}>
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: filtro === n.codigo ? "#fff" : n.color_hex }} />
                        {n.nombre} {n.total}
                      </button>
                    ))}
                  </div>
                )} />
              <ol className="max-h-[75vh] divide-y divide-slate-100 overflow-y-auto">
                {visibles.length === 0 && <li className="p-6 text-center text-sm text-slate-500">No hay cláusulas en este nivel.</li>}
                {visibles.map((c) => {
                  const activa = seleccionada === c.id_clausula;
                  const color = c.nivel_riesgo?.color_hex ?? COLOR_NEUTRO;
                  return (
                    <li key={c.id_clausula} ref={(el) => { refs.current[c.id_clausula] = el; }}
                      className="border-l-[3px]" style={{ borderLeftColor: c.nivel_riesgo ? color : "transparent" }}>
                      <button onClick={() => seleccionar(c.id_clausula)}
                        className={`w-full px-4 py-3.5 text-left transition-colors hover:bg-slate-50 ${activa ? "bg-blue-50/40" : ""}`}>
                        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-700">#{String(c.numero_orden).padStart(2, "0")}</span>
                          <span className="font-mono">p.{c.numero_pagina}</span>
                          <Insignia clausula={c} />
                          {c.categoria_riesgo && (
                            <span className="badge bg-slate-100 text-slate-700">{c.categoria_riesgo.nombre}</span>
                          )}
                          {c.contrapropuesta && (
                            <span className="badge"
                              style={{ color: c.contrapropuesta.estado.color_hex, backgroundColor: conAlfa(c.contrapropuesta.estado.color_hex, 0.1) }}>
                              {c.contrapropuesta.estado.nombre}
                            </span>
                          )}
                          {c.nivel_riesgo && (c.fundamentos.length > 0 ? (
                            <span className="badge bg-blue-50 text-blue-700">Con norma</span>
                          ) : (
                            <span className="badge border border-dashed border-slate-300 text-slate-500"
                              title="No hay normas del corpus sobre este tema">
                              Criterio general
                            </span>
                          ))}
                        </div>
                        <p className="font-medium text-slate-900">{c.titulo ?? "Encabezado y comparecientes"}</p>
                        {!activa && (c.explicacion ? (
                          <p className="mt-1 line-clamp-2 text-sm text-slate-600">
                            <span className="font-semibold text-slate-700">Observación: </span>{c.explicacion}
                          </p>
                        ) : (
                          <p className="mt-1 line-clamp-2 text-sm text-slate-500">{c.contenido}</p>
                        ))}
                      </button>
                      {activa && (
                        <DetalleClausula clausula={c} analizado={analizado}
                          condiciones={contrato.condiciones.filter((k) => k.id_clausula === c.id_clausula)}
                          onRedactarCorreo={() => setCorreoAbierto(true)} />
                      )}
                      {activa && analizado && c.nivel_riesgo && c.nivel_riesgo.codigo !== "BAJO" && (
                        <Contrapropuesta idContrato={contrato.id_contrato} clausula={c} onActualizado={setContrato} />
                      )}
                      {activa && c.fundamentos.length > 0 && (
                        <div className="space-y-2 px-4 pb-4">
                          <p className="kicker">Normas consultadas</p>
                          {c.fundamentos.map((f) => (
                            <details key={f.id_fragmento} className="rounded-lg border border-slate-200 bg-white p-2.5 text-sm">
                              <summary className="cursor-pointer text-slate-700">
                                {f.titulo_documento}{f.articulo_referencia && `, ${f.articulo_referencia}`}
                                <span className="ml-2 font-mono text-[11px] text-slate-400">sim. {(f.similitud * 100).toFixed(0)}%</span>
                              </summary>
                              <p className="mt-2 whitespace-pre-line text-slate-600">{f.contenido}</p>
                            </details>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>

            {/* Visor del contrato con las cláusulas coloreadas según el semáforo */}
            <VisorContrato contrato={contrato} pagina={pagina} onPagina={setPagina}
              seleccionada={seleccionada} onSeleccionar={seleccionar} filtro={filtro} />
          </div>
        )}

        {/* ------------------------------------------------------------ Lo acordado */}
        {pestana === "acordado" && (
          <section className="aparecer card overflow-hidden">
            <TituloTarjeta titulo="Lo que acordaste vs. lo que dice el contrato"
              detalle={contrato.condiciones.length
                ? `${contrato.condiciones.length} condiciones verificadas · pulsa una fila para ver la explicación`
                : "Sin condiciones indicadas"} />
            {contrato.condiciones.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                Describe en «Tu contexto» (pestaña Resumen) lo que acordaste y vuelve a analizar: el sistema revisará cada condición.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {contrato.condiciones.map((k) => (
                  <li key={k.numero_orden}>
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-3 px-5 py-3 hover:bg-slate-50/80">
                        <span className="badge shrink-0 font-semibold whitespace-nowrap"
                          style={{ color: k.cobertura.color_hex, backgroundColor: conAlfa(k.cobertura.color_hex, 0.1) }}>
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: k.cobertura.color_hex }} />
                          {k.cobertura.nombre}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-800 group-open:whitespace-normal">
                          {k.descripcion}
                        </span>
                        {k.id_clausula !== null && (
                          <button onClick={(e) => { e.preventDefault(); irAClausula(k.id_clausula!); }}
                            className="shrink-0 font-mono text-xs text-blue-700 hover:underline" title={k.titulo_clausula ?? undefined}>
                            Cláusula #{k.numero_clausula}
                          </button>
                        )}
                        <span className="shrink-0 text-slate-400 transition-transform group-open:rotate-90">›</span>
                      </summary>
                      <p className="px-5 pb-4 pl-[7.5rem] text-sm leading-relaxed text-slate-600">{k.explicacion ?? "Sin explicación."}</p>
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

      {/* ------------------------------------------------------------ Fechas clave (Avance 9.1) */}
      {pestana === "fechas" && contrato.clausulas.length > 0 && (
        <div className="aparecer -mt-6">
          <PanelHitos idContrato={contrato.id_contrato} nombreContrato={contrato.nombre_archivo}
            onIrAClausula={(idc) => irAClausula(idc)} />
        </div>
      )}

      {/* ------------------------------------------------------------ Firma electrónica (Avance 7) */}
      {pestana === "firma" && (
        <div className="aparecer -mt-6 pb-6">
          {analizado ? (
            <PanelFirma idContrato={contrato.id_contrato} onIrAClausula={(idc) => irAClausula(idc)} />
          ) : (
            <p className="card mx-6 mt-6 p-8 text-center text-sm text-slate-500">Analiza el contrato antes de preparar la firma.</p>
          )}
        </div>
      )}

      <ModalCorreo
        abierto={correoAbierto}
        idContrato={contrato.id_contrato}
        hayCondiciones={hayCondicionesPendientes}
        onCerrar={() => setCorreoAbierto(false)}
      />

      <ModalConfirmacion
        abierto={confirmarQuitar}
        tono="peligro"
        titulo="Quitar contrato del historial"
        mensaje={`"${contrato.nombre_archivo}" dejará de aparecer en tu historial junto con su análisis.`}
        textoConfirmar="Quitar"
        procesando={quitando}
        onConfirmar={inactivar}
        onCancelar={() => setConfirmarQuitar(false)}
      />
    </>
  );
}