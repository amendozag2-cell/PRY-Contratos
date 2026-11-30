"""Operaciones criptográficas y de PDF de la firma electrónica (sin base de datos).

- Lectura del certificado .p12/.pfx en memoria: el archivo y su clave nunca se escriben
  en disco ni en la base de datos.
- Firma PAdES (ETSI.CAdES.detached) con pyHanko, como actualización incremental del PDF:
  las firmas anteriores siguen siendo válidas.
- Verificación de todas las firmas del PDF: integridad (el documento no cambió después de
  firmar) y confianza (el certificado proviene de una entidad de certificación cargada en
  la carpeta de certificados de confianza).
- Sello visible al estilo de FirmaEC (código QR con los datos de la firma y nombre del
  firmante), ubicado sobre la línea de firma del titular en el contrato; si no se
  encuentra, el sello va a la hoja de firmas del final.
"""

import hashlib
import logging
import re
import unicodedata
from dataclasses import dataclass
from difflib import SequenceMatcher
from datetime import datetime, timezone
from functools import lru_cache
from io import BytesIO
from pathlib import Path

import pymupdf
from asn1crypto import keys as asn1_keys
from asn1crypto import pem
from asn1crypto import x509 as asn1_x509
from cryptography.hazmat.primitives.serialization import Encoding, NoEncryption, PrivateFormat, pkcs12
from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
from pyhanko.pdf_utils.reader import PdfFileReader
from pyhanko.sign import fields, signers
from pyhanko.sign.diff_analysis import ModificationLevel
from pyhanko.sign.validation import validate_pdf_signature
from pyhanko.pdf_utils.text import TextBoxStyle
from pyhanko.stamp import QRStampStyle
from pyhanko_certvalidator import ValidationContext
from pyhanko_certvalidator.registry import SimpleCertificateStore

# pyHanko registra con traza completa cada certificado que no encadena con una raíz de
# confianza; ese caso ya se informa como "no confiable", así que se silencia el aviso.
logging.getLogger("pyhanko.sign.validation.generic_cms").setLevel(logging.ERROR)

TITULO_HOJA = "HOJA DE FIRMAS ELECTRÓNICAS"
EXTENSIONES_CONFIANZA = {".cer", ".crt", ".pem", ".der"}

# Hoja de firmas A4 (puntos). Las cajas se ubican en dos columnas debajo del encabezado.
ANCHO_A4, ALTO_A4 = 595, 842
CAJA_ANCHO, CAJA_ALTO = 240, 70
MAX_CAJAS = 12

# Sello sobre la línea de firma del propio contrato
PAGINAS_A_REVISAR = 3        # últimas páginas del contrato donde se busca la zona de firmas
DISTANCIA_MAX_LINEA = 120    # puntos entre la raya de firma y el nombre del firmante
LARGO_MIN_LINEA = 80         # una raya más corta no se considera línea de firma
SELLO_ANCHO_MIN, SELLO_ANCHO_MAX = 200, 280
SELLO_ALTO, SELLO_ALTO_MIN = 64, 44

def _fuente_sello():
    """Helvetica para el texto del sello; si la versión de pyHanko no la ofrece, se usa la fuente por defecto."""
    try:
        from pyhanko.pdf_utils.font.basic import SimpleFontEngineFactory
        return SimpleFontEngineFactory("Helvetica", 0.5)
    except ImportError:  # pragma: no cover - depende de la versión instalada
        return None


_FUENTE = _fuente_sello()

# Sello al estilo de FirmaEC: código QR a la izquierda con los datos de la firma y el nombre
# del firmante a la derecha. El contenido del QR llega en el parámetro "url" (ver _texto_qr).
ESTILO_SELLO = QRStampStyle(
    stamp_text="Validar en FirmaEC\nFirmado electrónicamente por:\n%(signer)s",
    border_width=0,
    text_box_style=TextBoxStyle(font=_FUENTE, font_size=9) if _FUENTE else TextBoxStyle(font_size=9),
)


def _texto_qr(nombre_titular: str, identificacion: str | None, motivo: str) -> str:
    """Datos que guarda el código QR del sello: quién firmó, por qué, cuándo y dónde validarlo."""
    ahora = datetime.now(timezone.utc).astimezone()
    lineas = [f"FIRMADO POR: {nombre_titular}"]
    if identificacion:
        lineas.append(f"IDENTIFICACION: {identificacion}")
    lineas += [
        f"RAZON: {motivo}",
        "LOCALIZACION: Ecuador",
        f"FECHA: {ahora.isoformat(timespec='seconds')}",
        "VALIDAR CON: FirmaEC",
    ]
    return "\n".join(lineas)


class ErrorFirma(Exception):
    """No se pudo leer el certificado, firmar o verificar el documento."""


@dataclass
class DatosCertificado:
    emisor: str
    numero_serie: str
    huella_sha256: str
    nombre_titular: str
    identificacion_titular: str | None
    fecha_inicio_vigencia: datetime
    fecha_fin_vigencia: datetime


@dataclass
class CertificadoCargado:
    firmante: signers.SimpleSigner
    datos: DatosCertificado


@dataclass
class FirmaVerificada:
    numero_orden: int
    nombre_campo: str
    certificado: DatosCertificado
    fecha_firma: datetime
    motivo: str | None
    hash_documento: str  # SHA-256 del PDF tal como quedó después de esta firma
    es_integra: bool
    es_confiable: bool


# ------------------------------------------------------------ certificados
def _nombre(nombre: asn1_x509.Name) -> str:
    datos = nombre.native
    return str(datos.get("common_name") or datos.get("organization_name") or nombre.human_friendly)


def _identificacion(certificado: asn1_x509.Certificate) -> str | None:
    """Cédula o RUC del titular, si el certificado lo trae en el sujeto."""
    sujeto = certificado.subject.native
    serie = str(sujeto.get("serial_number") or "")
    encontrado = re.search(r"\d{13}|\d{10}", serie) or re.search(r"\b(\d{13}|\d{10})\b", certificado.subject.human_friendly)
    return encontrado.group(0) if encontrado else None


def datos_certificado(certificado: asn1_x509.Certificate) -> DatosCertificado:
    vigencia = certificado["tbs_certificate"]["validity"]
    return DatosCertificado(
        emisor=_nombre(certificado.issuer)[:255],
        numero_serie=format(certificado.serial_number, "X")[:100],
        huella_sha256=hashlib.sha256(certificado.dump()).hexdigest(),
        nombre_titular=_nombre(certificado.subject)[:200],
        identificacion_titular=_identificacion(certificado),
        fecha_inicio_vigencia=vigencia["not_before"].native,
        fecha_fin_vigencia=vigencia["not_after"].native,
    )


def leer_certificado_p12(contenido: bytes, clave: str) -> CertificadoCargado:
    """Abre el .p12 en memoria y prepara el firmante. Rechaza certificados vencidos."""
    try:
        llave, certificado, adicionales = pkcs12.load_key_and_certificates(contenido, clave.encode("utf-8"))
    except ValueError:
        raise ErrorFirma("La contraseña es incorrecta o el archivo no es un certificado .p12 válido") from None
    except Exception:
        raise ErrorFirma("No se pudo abrir el certificado. Verifique que sea un archivo .p12 o .pfx") from None
    if llave is None or certificado is None:
        raise ErrorFirma("El archivo no contiene la clave privada y el certificado del firmante")

    cert = asn1_x509.Certificate.load(certificado.public_bytes(Encoding.DER))
    datos = datos_certificado(cert)
    ahora = datetime.now(timezone.utc)
    if datos.fecha_fin_vigencia < ahora:
        raise ErrorFirma(f"El certificado venció el {datos.fecha_fin_vigencia:%d/%m/%Y}")
    if datos.fecha_inicio_vigencia > ahora:
        raise ErrorFirma("El certificado todavía no está vigente")

    cadena = [asn1_x509.Certificate.load(c.public_bytes(Encoding.DER)) for c in adicionales or []]
    firmante = signers.SimpleSigner(
        signing_cert=cert,
        signing_key=asn1_keys.PrivateKeyInfo.load(
            llave.private_bytes(Encoding.DER, PrivateFormat.PKCS8, NoEncryption())
        ),
        cert_registry=SimpleCertificateStore.from_certs(cadena),
    )
    return CertificadoCargado(firmante=firmante, datos=datos)


@lru_cache(maxsize=4)
def _raices(directorio: str, marca: float) -> tuple[asn1_x509.Certificate, ...]:
    certificados = []
    for archivo in sorted(Path(directorio).glob("*")):
        if archivo.suffix.lower() not in EXTENSIONES_CONFIANZA:
            continue
        datos = archivo.read_bytes()
        if b"-----BEGIN" in datos:
            bloques = re.findall(rb"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----", datos, re.S)
            certificados += [asn1_x509.Certificate.load(pem.unarmor(b)[2]) for b in bloques]
        else:
            certificados.append(asn1_x509.Certificate.load(datos))
    return tuple(certificados)


def cargar_raices(directorio: str) -> tuple[asn1_x509.Certificate, ...]:
    """Certificados raíz de confianza (entidades de certificación acreditadas en Ecuador)."""
    carpeta = Path(directorio)
    if not carpeta.is_dir():
        return ()
    marca = max((a.stat().st_mtime for a in carpeta.iterdir()), default=0.0)
    return _raices(str(carpeta.resolve()), marca)


# -------------------------------------------------------------------- PDF
def _abrir_lector(contenido: bytes) -> PdfFileReader:
    try:
        return PdfFileReader(BytesIO(contenido), strict=False)
    except Exception:
        raise ErrorFirma("El archivo no es un PDF válido") from None


def numero_firmas(contenido: bytes) -> int:
    return len(_abrir_lector(contenido).embedded_signatures)


def nombres_campos(contenido: bytes) -> set[str]:
    return {f.field_name for f in _abrir_lector(contenido).embedded_signatures}


def tiene_hoja_firmas(contenido: bytes) -> bool:
    with pymupdf.open("pdf", contenido) as documento:
        return TITULO_HOJA in documento[-1].get_text()


def extraer_texto(contenido: bytes) -> str:
    with pymupdf.open("pdf", contenido) as documento:
        return "\n".join(pagina.get_text() for pagina in documento)


def preparar_documento(contenido: bytes, nombre_contrato: str) -> bytes:
    """Agrega al final la hoja donde se estampan las firmas (solo si el PDF no tiene firmas)."""
    try:
        documento = pymupdf.open("pdf", contenido)
    except Exception:
        raise ErrorFirma("El archivo no es un PDF válido") from None
    with documento:
        if documento.needs_pass or documento.is_encrypted:
            raise ErrorFirma("El PDF está protegido con contraseña. Súbalo sin protección")
        pagina = documento.new_page(width=ANCHO_A4, height=ALTO_A4)
        pagina.insert_text((50, 70), TITULO_HOJA, fontsize=14, fontname="hebo")
        pagina.insert_textbox(
            pymupdf.Rect(50, 85, ANCHO_A4 - 50, 170),
            f"Contrato: {nombre_contrato}\n"
            "Las firmas de este documento son firmas electrónicas avanzadas en formato PAdES, "
            "embebidas en el archivo. El sello aparece sobre la línea de firma del contrato o, "
            "si no se encuentra, en esta hoja. Su validez se comprueba abriendo el PDF en un "
            "lector de firmas (FirmaEC, Adobe Acrobat) y no por la imagen del sello.",
            fontsize=9, fontname="helv",
        )
        return documento.tobytes(garbage=3, deflate=True)


def caja_firma(numero: int) -> tuple[int, int, int, int] | None:
    """Rectángulo (x1, y1, x2, y2 desde abajo a la izquierda) de la firma número `numero`."""
    if numero < 1 or numero > MAX_CAJAS:
        return None
    columna, fila = (numero - 1) % 2, (numero - 1) // 2
    x1 = 50 + columna * (CAJA_ANCHO + 15)
    y2 = ALTO_A4 - 180 - fila * (CAJA_ALTO + 15)
    return (x1, y2 - CAJA_ALTO, x1 + CAJA_ANCHO, y2)


# ------------------------------------------------- sello sobre la línea de firma
def _tokens_con_posicion(pagina: "pymupdf.Page") -> list[tuple[str, "pymupdf.Rect"]]:
    """Palabras de la página normalizadas (minúsculas, sin tildes) con su rectángulo."""
    resultado = []
    for x0, y0, x1, y1, palabra, *_ in pagina.get_text("words", sort=True):
        for token in _palabras(palabra):
            resultado.append((token, pymupdf.Rect(x0, y0, x1, y1)))
    return resultado


def _buscar_firmante(tokens: list[tuple[str, "pymupdf.Rect"]], nombre: str,
                     identificacion: str | None) -> "pymupdf.Rect | None":
    """Rectángulo del nombre del firmante (en cualquier orden de nombres y apellidos) o de su cédula.

    Si aparece varias veces, se toma la última: la zona de firmas suele estar al final del contrato.
    """
    buscadas = _palabras(nombre)
    encontrado = None
    if len(buscadas) >= 2:
        largo = len(buscadas)
        conjunto = sorted(buscadas)
        for i in range(len(tokens) - largo + 1):
            ventana = tokens[i:i + largo]
            if sorted(t for t, _ in ventana) == conjunto:
                rect = pymupdf.Rect(ventana[0][1])
                for _, r in ventana[1:]:
                    rect |= r
                encontrado = rect
    if encontrado is None and identificacion:
        for token, rect in tokens:
            if token == identificacion:
                encontrado = pymupdf.Rect(rect)
    return encontrado


def _lineas_horizontales(pagina: "pymupdf.Page") -> list["pymupdf.Rect"]:
    """Rayas de firma: líneas dibujadas, rectángulos muy delgados o texto de guiones bajos (____)."""
    lineas = []
    for trazo in pagina.get_drawings():
        for item in trazo.get("items", []):
            if item[0] == "l":
                p1, p2 = item[1], item[2]
                if abs(p1.y - p2.y) <= 1.5 and abs(p2.x - p1.x) >= LARGO_MIN_LINEA:
                    y = (p1.y + p2.y) / 2
                    lineas.append(pymupdf.Rect(min(p1.x, p2.x), y, max(p1.x, p2.x), y))
            elif item[0] == "re":
                rect = item[1]
                if rect.height <= 3 and rect.width >= LARGO_MIN_LINEA:
                    y = (rect.y0 + rect.y1) / 2
                    lineas.append(pymupdf.Rect(rect.x0, y, rect.x1, y))
    for x0, y0, x1, y1, palabra, *_ in pagina.get_text("words"):
        if set(palabra) == {"_"} and x1 - x0 >= LARGO_MIN_LINEA:
            lineas.append(pymupdf.Rect(x0, y1, x1, y1))
    return lineas


def _caja_sobre_linea(pagina: "pymupdf.Page", ancla: "pymupdf.Rect",
                      lineas: list["pymupdf.Rect"]) -> "pymupdf.Rect | None":
    """Caja del sello justo encima de la raya más cercana sobre el nombre, sin tapar texto."""
    candidatas = [
        linea for linea in lineas
        if linea.y0 <= ancla.y0 + 1 and ancla.y0 - linea.y0 <= DISTANCIA_MAX_LINEA
        and linea.x0 - 60 <= ancla.x0 <= linea.x1  # la raya está en la misma columna que el nombre
    ]
    if not candidatas:
        return None
    linea = max(candidatas, key=lambda r: r.y0)  # la más cercana por encima

    ancho = min(max(linea.width, SELLO_ANCHO_MIN), SELLO_ANCHO_MAX)
    x0 = max(linea.x0, 5)
    x1 = min(x0 + ancho, pagina.rect.width - 5)
    y1 = linea.y0 - 2
    caja = pymupdf.Rect(x0, max(y1 - SELLO_ALTO, 5), x1, y1)

    # Si hay texto encima de la raya (por ejemplo el final de una cláusula), el sello se achica para no taparlo
    for x_0, y_0, x_1, y_1, *_ in pagina.get_text("words", clip=caja):
        if pymupdf.Rect(x_0, y_0, x_1, y_1).intersects(caja):
            caja.y0 = max(caja.y0, y_1 + 2)
    if caja.height < SELLO_ALTO_MIN:
        return None
    return caja


def ubicar_linea_firma(contenido: bytes, nombre: str,
                       identificacion: str | None) -> tuple[int, tuple[int, int, int, int]] | None:
    """Busca en las últimas páginas del contrato la línea de firma del titular del certificado.

    Ubica el nombre del firmante (o su cédula), toma la raya horizontal que está encima y devuelve
    (índice de página, caja en coordenadas PDF: x1, y1, x2, y2 desde abajo a la izquierda).
    Devuelve None si no la encuentra; entonces el sello va a la hoja de firmas.
    """
    try:
        documento = pymupdf.open("pdf", contenido)
    except Exception:
        return None
    with documento:
        ultima = len(documento) - 1
        if ultima >= 0 and TITULO_HOJA in documento[ultima].get_text():
            ultima -= 1  # la hoja de firmas no es parte del contrato
        for indice in range(ultima, max(ultima - PAGINAS_A_REVISAR, -1), -1):
            pagina = documento[indice]
            if pagina.rotation:  # en páginas giradas las coordenadas no corresponden
                continue
            tokens = _tokens_con_posicion(pagina)
            ancla = _buscar_firmante(tokens, nombre, identificacion)
            if ancla is None:
                continue
            caja = _caja_sobre_linea(pagina, ancla, _lineas_horizontales(pagina))
            if caja is None:
                continue
            # PyMuPDF mide desde arriba; el PDF (y pyHanko) desde abajo a la izquierda
            en_pdf = caja * pagina.transformation_matrix
            en_pdf.normalize()
            return indice, (round(en_pdf.x0), round(en_pdf.y0), round(en_pdf.x1), round(en_pdf.y1))
    return None


# ------------------------------------------------------------------ firma
def firmar_pdf(contenido: bytes, cargado: CertificadoCargado, *, motivo: str, nombre_campo: str,
               caja: tuple[int, int, int, int] | None, pagina: int = -1) -> bytes:
    """Firma el PDF (PAdES) como actualización incremental y devuelve el PDF firmado.

    `pagina` es el índice (desde 0) donde va el sello; -1 es la última página (la hoja de firmas).
    """
    metadatos = signers.PdfSignatureMetadata(
        field_name=nombre_campo,
        reason=motivo,
        location="Ecuador",
        md_algorithm="sha256",
        subfilter=fields.SigSeedSubFilter.PADES,
    )
    campo = fields.SigFieldSpec(sig_field_name=nombre_campo, on_page=pagina, box=caja) if caja else None
    firmador = signers.PdfSigner(
        metadatos, signer=cargado.firmante,
        stamp_style=ESTILO_SELLO if caja else None,
        new_field_spec=campo,
    )
    try:
        escritor = IncrementalPdfFileWriter(BytesIO(contenido), strict=False)
        salida = BytesIO()
        parametros = {"url": _texto_qr(cargado.datos.nombre_titular, cargado.datos.identificacion_titular,
                                      motivo)} if caja else None
        firmador.sign_pdf(escritor, output=salida, appearance_text_params=parametros)
    except ErrorFirma:
        raise
    except Exception as error:
        raise ErrorFirma(f"No se pudo firmar el PDF: {type(error).__name__}") from None
    return salida.getvalue()


def verificar_firmas(contenido: bytes, raices: tuple[asn1_x509.Certificate, ...]) -> list[FirmaVerificada]:
    """Verifica criptográficamente cada firma del PDF, en el orden en que se aplicaron."""
    lector = _abrir_lector(contenido)
    firmas = sorted(lector.embedded_signatures, key=lambda f: int(f.byte_range[-2]) + int(f.byte_range[-1]))
    resultado = []
    for orden, firma in enumerate(firmas, start=1):
        rango = [int(x) for x in firma.byte_range]
        fin_revision = rango[2] + rango[3]
        contexto = ValidationContext(trust_roots=list(raices), allow_fetching=False)
        try:
            estado = validate_pdf_signature(firma, contexto)
            integra = bool(estado.intact and estado.valid
                           and estado.modification_level != ModificationLevel.OTHER)
            confiable = bool(raices) and integra and estado.trusted
            fecha = estado.signer_reported_dt
        except Exception:
            integra = confiable = False
            fecha = None
        motivo = firma.sig_object.get("/Reason")
        resultado.append(FirmaVerificada(
            numero_orden=orden,
            nombre_campo=str(firma.field_name),
            certificado=datos_certificado(firma.signer_cert),
            fecha_firma=fecha or firma.self_reported_timestamp or datetime.now(timezone.utc),
            motivo=str(motivo)[:255] if motivo else None,
            hash_documento=hashlib.sha256(contenido[:fin_revision]).hexdigest(),
            es_integra=integra,
            es_confiable=confiable,
        ))
    return resultado


# ------------------------------------------------- cambios acordados en el PDF
def _palabras(texto: str) -> list[str]:
    """Palabras en minúsculas y sin tildes; los saltos de línea y guiones del PDF no importan."""
    sin_tildes = unicodedata.normalize("NFKD", texto.lower()).encode("ascii", "ignore").decode()
    return re.findall(r"[a-z0-9]+", sin_tildes)


def cobertura_texto(acordado: str, documento: str) -> float:
    """Fracción del texto acordado que aparece en el documento, en el mismo orden (0 a 1)."""
    buscadas = _palabras(acordado)
    if not buscadas:
        return 1.0
    comparador = SequenceMatcher(None, _palabras(documento), buscadas, autojunk=False)
    coincidentes = sum(b.size for b in comparador.get_matching_blocks() if b.size >= 3)
    return coincidentes / len(buscadas)