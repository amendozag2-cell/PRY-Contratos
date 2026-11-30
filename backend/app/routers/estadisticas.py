"""Panel de estadísticas (Avance 9.3)."""

from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Query, status

from app.config import settings
from app.constantes import ROL_ADMINISTRADOR
from app.deps import DbSession, UsuarioActual
from app.schemas import Estadisticas
from app.services.estadisticas import calcular

router = APIRouter(prefix="/estadisticas", tags=["Estadísticas"])

DIAS_POR_DEFECTO = 90
MAXIMO_DIAS = 731  # dos años


@router.get("", response_model=Estadisticas)
def obtener(
    db: DbSession,
    usuario: UsuarioActual,
    desde: date | None = Query(None, description="Primer día del período (por defecto, hace 90 días)"),
    hasta: date | None = Query(None, description="Último día del período (por defecto, hoy)"),
    alcance: Literal["PROPIO", "SISTEMA"] = "PROPIO",
):
    """Estadísticas de los contratos creados en el período.

    PROPIO: solo los contratos del usuario. SISTEMA: los de todos los usuarios (solo administrador).
    """
    if alcance == "SISTEMA" and usuario.codigo_rol != ROL_ADMINISTRADOR:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Solo el administrador puede ver las estadísticas de todo el sistema")

    hoy = datetime.now(ZoneInfo(settings.zona_horaria)).date()
    hasta = hasta or hoy
    desde = desde or hasta - timedelta(days=DIAS_POR_DEFECTO - 1)
    if desde > hasta:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "La fecha inicial no puede ser posterior a la final")
    if (hasta - desde).days + 1 > MAXIMO_DIAS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "El período no puede superar los dos años")

    return calcular(db, desde, hasta, None if alcance == "SISTEMA" else usuario.id_usuario)