import secrets
from datetime import datetime, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import select

from app.config import settings
from app.constantes import (
    ACC_INICIO_SESION,
    ACC_INICIO_SESION_FALLIDO,
    ACC_REGISTRO_USUARIO,
    CAT_PROVEEDOR_IDENTIDAD,
    FALLO,
    PAR_SESION_MINUTOS,
)
from app.deps import DbSession, UsuarioActual
from app.models import ESTADO_ACTIVO, IdentidadExterna, Rol, Usuario
from app.schemas import (
    AccesoExternoEntrada,
    AccesoExternoSalida,
    ProveedoresSalida,
    RegistroExternoEntrada,
    Token,
    UsuarioCrear,
    UsuarioSalida,
)
from app.security import crear_token, hash_clave, verificar_clave
from app.services.auditoria import registrar_evento
from app.services.catalogos import obtener_id_detalle
from app.services.identidad_externa import (
    NOMBRE_PROVEEDOR,
    ErrorIdentidad,
    Identidad,
    crear_token_registro,
    leer_token_registro,
    verificar_token,
)
from app.services.parametros import obtener_entero

router = APIRouter(prefix="/auth", tags=["Autenticación"])


@router.post("/registro", response_model=UsuarioSalida, status_code=status.HTTP_201_CREATED)
def registrar(datos: UsuarioCrear, request: Request, db: DbSession):
    correo = datos.correo.lower()
    if db.scalar(select(Usuario.id_usuario).where(Usuario.correo == correo)):
        raise HTTPException(status.HTTP_409_CONFLICT, "El correo ya está registrado")

    rol = db.scalar(select(Rol).where(Rol.codigo == datos.rol, Rol.estado == ESTADO_ACTIVO))
    if rol is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "El rol seleccionado no está disponible")

    usuario = Usuario(
        rol=rol,
        correo=correo,
        nombres=datos.nombres,
        apellidos=datos.apellidos,
        clave_hash=hash_clave(datos.clave),
        nombre_empresa=datos.nombre_empresa,
        ruc_empresa=datos.ruc_empresa,
    )
    db.add(usuario)
    db.flush()  # asigna id_usuario antes de registrar la auditoría

    registrar_evento(
        db, request, ACC_REGISTRO_USUARIO,
        usuario=usuario,
        tabla_afectada="seg_usuario",
        id_registro=usuario.id_usuario,
        datos_nuevos={
            "correo": usuario.correo,
            "rol": rol.codigo,
            "nombre_empresa": usuario.nombre_empresa,
        },
    )
    db.commit()
    db.refresh(usuario)
    return usuario


@router.post("/login", response_model=Token)
def iniciar_sesion(
    request: Request,
    formulario: Annotated[OAuth2PasswordRequestForm, Depends()],
    db: DbSession,
):
    correo = formulario.username.strip().lower()
    usuario = db.scalar(select(Usuario).where(Usuario.correo == correo))

    def rechazar(motivo: str, codigo: int, mensaje: str):
        registrar_evento(
            db, request, ACC_INICIO_SESION_FALLIDO,
            usuario=usuario, correo=correo, resultado=FALLO, observacion=motivo,
        )
        db.commit()
        raise HTTPException(codigo, mensaje)

    # Al usuario se le muestra un mensaje genérico; el motivo real queda en la auditoría
    if usuario is None:
        rechazar("Correo no registrado", status.HTTP_401_UNAUTHORIZED, "Correo o contraseña incorrectos")
    if not verificar_clave(formulario.password, usuario.clave_hash):
        rechazar("Contraseña incorrecta", status.HTTP_401_UNAUTHORIZED, "Correo o contraseña incorrectos")
    if usuario.estado != ESTADO_ACTIVO:
        rechazar("Cuenta inactiva", status.HTTP_403_FORBIDDEN, "La cuenta está desactivada")

    return Token(access_token=_abrir_sesion(db, request, usuario))


def _abrir_sesion(db, request: Request, usuario: Usuario, *, proveedor: str | None = None,
                  observacion: str | None = None) -> str:
    """Registra el inicio de sesión en la auditoría y devuelve el token JWT del sistema."""
    usuario.fecha_ultimo_acceso = datetime.now(timezone.utc)
    registrar_evento(
        db, request, ACC_INICIO_SESION,
        usuario=usuario, tabla_afectada="seg_usuario", id_registro=usuario.id_usuario,
        datos_nuevos={"proveedor": proveedor} if proveedor else None, observacion=observacion,
    )
    db.commit()
    minutos = obtener_entero(db, PAR_SESION_MINUTOS, settings.jwt_expire_minutes)
    return crear_token(usuario.id_usuario, usuario.codigo_rol, minutos)


# ------------------------------------------------------------------ Google
@router.get("/proveedores", response_model=ProveedoresSalida)
def proveedores():
    """Identificador público de cliente OAuth, para mostrar el botón de Google."""
    return ProveedoresSalida(google_client_id=settings.google_client_id or None)


def _vincular(db, usuario: Usuario, identidad: Identidad) -> None:
    db.add(IdentidadExterna(
        id_usuario=usuario.id_usuario,
        id_proveedor=obtener_id_detalle(db, CAT_PROVEEDOR_IDENTIDAD, identidad.proveedor),
        sujeto=identidad.sujeto,
        correo=identidad.correo,
        fecha_ultimo_uso=datetime.now(timezone.utc),
        usuario_creacion=usuario.id_usuario,
    ))


@router.post("/externo", response_model=AccesoExternoSalida)
def acceso_externo(datos: AccesoExternoEntrada, request: Request, db: DbSession):
    """Inicia sesión con una cuenta de Google (o pide completar el registro)."""
    nombre = NOMBRE_PROVEEDOR[datos.proveedor]
    try:
        identidad = verificar_token(datos.proveedor, datos.token)
    except ErrorIdentidad as error:
        registrar_evento(db, request, ACC_INICIO_SESION_FALLIDO, resultado=FALLO,
                         observacion=f"{nombre}: {error}")
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(error))

    id_proveedor = obtener_id_detalle(db, CAT_PROVEEDOR_IDENTIDAD, datos.proveedor)
    enlace = db.scalar(select(IdentidadExterna).where(
        IdentidadExterna.id_proveedor == id_proveedor,
        IdentidadExterna.sujeto == identidad.sujeto,
        IdentidadExterna.estado == ESTADO_ACTIVO,
    ))

    if enlace is not None:
        usuario = enlace.usuario
        enlace.fecha_ultimo_uso = datetime.now(timezone.utc)
        observacion = None
    else:
        usuario = db.scalar(select(Usuario).where(Usuario.correo == identidad.correo))
        if usuario is None:
            # Persona nueva: falta que elija si es freelancer o PYME
            return AccesoExternoSalida(
                estado="REGISTRO", proveedor=datos.proveedor, token_registro=crear_token_registro(identidad),
                correo=identidad.correo, nombres=identidad.nombres, apellidos=identidad.apellidos,
            )
        if not identidad.correo_verificado:
            registrar_evento(db, request, ACC_INICIO_SESION_FALLIDO, usuario=usuario, correo=identidad.correo,
                             resultado=FALLO, observacion=f"{nombre}: correo ya registrado y no vinculado")
            db.commit()
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                f"Ya existe una cuenta con el correo {identidad.correo}. Inicia sesión con tu correo y contraseña",
            )
        _vincular(db, usuario, identidad)
        observacion = f"Cuenta vinculada con {nombre}"

    if usuario.estado != ESTADO_ACTIVO:
        registrar_evento(db, request, ACC_INICIO_SESION_FALLIDO, usuario=usuario, correo=usuario.correo,
                         resultado=FALLO, observacion="Cuenta inactiva")
        db.commit()
        raise HTTPException(status.HTTP_403_FORBIDDEN, "La cuenta está desactivada")

    token = _abrir_sesion(db, request, usuario, proveedor=datos.proveedor, observacion=observacion)
    return AccesoExternoSalida(estado="SESION", proveedor=datos.proveedor, access_token=token)


@router.post("/externo/registro", response_model=Token, status_code=status.HTTP_201_CREATED)
def registro_externo(datos: RegistroExternoEntrada, request: Request, db: DbSession):
    """Crea la cuenta de una persona que entró con Google, con el tipo de cuenta elegido."""
    try:
        identidad = leer_token_registro(datos.token_registro)
    except ErrorIdentidad as error:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(error))

    if db.scalar(select(Usuario.id_usuario).where(Usuario.correo == identidad.correo)):
        raise HTTPException(status.HTTP_409_CONFLICT, "El correo ya está registrado")
    rol = db.scalar(select(Rol).where(Rol.codigo == datos.rol, Rol.estado == ESTADO_ACTIVO))
    if rol is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "El rol seleccionado no está disponible")

    usuario = Usuario(
        rol=rol,
        correo=identidad.correo,
        nombres=identidad.nombres or identidad.correo.split("@")[0],
        apellidos=identidad.apellidos or "-",
        # Sin contraseña propia: se guarda el hash de un valor aleatorio que nadie conoce
        clave_hash=hash_clave(secrets.token_urlsafe(32)),
        nombre_empresa=datos.nombre_empresa,
        ruc_empresa=datos.ruc_empresa,
    )
    db.add(usuario)
    db.flush()
    _vincular(db, usuario, identidad)
    registrar_evento(
        db, request, ACC_REGISTRO_USUARIO,
        usuario=usuario, tabla_afectada="seg_usuario", id_registro=usuario.id_usuario,
        datos_nuevos={"correo": usuario.correo, "rol": rol.codigo, "nombre_empresa": usuario.nombre_empresa,
                      "proveedor": identidad.proveedor},
    )
    return Token(access_token=_abrir_sesion(db, request, usuario, proveedor=identidad.proveedor))


@router.get("/perfil", response_model=UsuarioSalida)
def perfil(usuario: UsuarioActual):
    return usuario