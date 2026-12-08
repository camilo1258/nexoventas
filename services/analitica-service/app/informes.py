from base64 import b64encode
from io import BytesIO
from decimal import Decimal
from datetime import date
from pydantic import BaseModel, Field, model_validator
from openpyxl import Workbook
from openpyxl.drawing.image import Image
from PIL import Image as PillowImage, ImageDraw
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen.canvas import Canvas


class Filtros(BaseModel):
    desde: date | None = None
    hasta: date | None = None
    vendedor: str = Field("", max_length=120)
    entidad: str = Field("", max_length=80)
    categoria: int | None = Field(None, gt=0)

    @model_validator(mode="after")
    def periodo(self):
        if self.desde and self.hasta and self.hasta < self.desde:
            raise ValueError("La fecha final debe ser posterior o igual a la inicial")
        return self


def resumir(ventas, filtros, productos=None):
    filas = []
    ranking = {}
    for v in ventas:
        dia = date.fromisoformat(v["creado_en"][:10])
        entidad = (v.get("cliente") or {}).get("entidad", "")
        if ((filtros.desde and dia < filtros.desde) or (filtros.hasta and dia > filtros.hasta)
            or filtros.vendedor.casefold() not in v["vendedor"]["nombre"].casefold()
            or filtros.entidad.casefold() not in entidad.casefold()):
            continue
        items = [i for i in v["items"] if productos is None or i["producto_id"] in productos]
        if not items:
            continue
        importe = sum(Decimal(str(i["subtotal"])) for i in items)
        for i in items:
            nombre = i["nombre"]
            ranking[nombre] = ranking.get(nombre, 0) + i["cantidad"]
        filas.append(dict(folio=v["folio"], fecha=str(dia), vendedor=v["vendedor"]["nombre"],
                          entidad=entidad, total=float(importe)))
    return dict(filas=filas, operaciones=len(filas), importe=round(sum(f["total"] for f in filas), 2),
                productos=sorted(ranking.items(), key=lambda x: -x[1])[:10])


def logo():
    imagen = PillowImage.new("RGB", (48, 48), "#542177")
    ImageDraw.Draw(imagen).line([(12,35),(12,13),(35,35),(35,13)], fill="white", width=5)
    salida = BytesIO()
    imagen.save(salida, "PNG")
    salida.seek(0)
    return salida


def exportar(resumen, formato):
    buffer = BytesIO()
    columnas = ["Folio", "Fecha UTC", "Vendedor", "Entidad", "Total MXN"]
    filas = [list(f.values()) for f in resumen["filas"]]
    titulo = "NexoVentas | Ventas confirmadas"
    if formato == "xlsx":
        libro = Workbook()
        hoja = libro.active
        hoja.title = "Ventas"
        hoja.add_image(Image(logo()), "A1")
        hoja["B2"] = titulo
        hoja["B3"] = "Importe (MXN)"
        hoja["C3"] = resumen["importe"]
        hoja.append(columnas)
        for fila in filas:
            hoja.append(fila)
            for celda in hoja[hoja.max_row]:
                if isinstance(celda.value, str):
                    celda.data_type = "s"
        for col in "ABCDE":
            hoja.column_dimensions[col].width = 28
        hoja.freeze_panes = "A5"
        libro.save(buffer)
    else:
        pdf = Canvas(buffer, pagesize=(680, 800))
        y = 0
        for fila in [None, *filas]:
            if y < 55:
                if y:
                    pdf.showPage()
                pdf.drawImage(ImageReader(logo()), 32, 730, 38, 38)
                pdf.drawString(85, 750, titulo)
                pdf.drawString(85, 730, f'{resumen["operaciones"]} operaciones   |   MXN {resumen["importe"]:,.2f}')
                for x, col in zip([32,190,280,415,555], columnas):
                    pdf.drawString(x, 695, col)
                y = 672
            if fila:
                for x, valor, limite in zip([32,190,280,415,555], fila, [25,10,19,18,18]):
                    pdf.drawString(x, y, str(valor)[:limite])
                y -= 19
        pdf.save()
    return {"nombre": f"ventas.{formato}", "contenido": b64encode(buffer.getvalue()).decode()}
