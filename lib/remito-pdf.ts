import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import db from "@/lib/db";
import { leerEmisor } from "@/lib/emisor";
import { nombreProducto } from "@/lib/producto-types";
import type { Emisor } from "@/lib/emisor-campos";

/** Lo que sale en el remito. Todo leído del pedido ya emitido: nada inventado. */
export type DatosRemito = {
  numero: string;
  emitido: string; // AAAA-MM-DD
  cliente: string;
  ciudad: string | null;
  fechaEntrega: string;
  renglones: { cantidad: number; producto: string; precio: number }[];
  emisor: Emisor;
};

export async function cargarDatosRemito(pedidoId: number): Promise<DatosRemito | null> {
  const p = (await db
    .prepare(
      `SELECT p.id, p.fecha_entrega, p.remito_numero, p.remito_emitido_en, c.nombre AS cliente, c.ciudad
       FROM pedidos p JOIN clientes c ON c.id = p.cliente_id WHERE p.id = ?`
    )
    .get(pedidoId)) as Record<string, any> | undefined;
  if (!p || !p.remito_numero) return null;
  const items = (await db
    .prepare(
      `SELECT pi.cantidad, pi.precio_unitario, pr.linea, pr.formato
       FROM pedido_items pi JOIN productos pr ON pr.id = pi.producto_id
       WHERE pi.pedido_id = ? ORDER BY pi.id`
    )
    .all(pedidoId)) as Record<string, any>[];
  return {
    numero: String(p.remito_numero),
    emitido: String(p.remito_emitido_en ?? "").slice(0, 10),
    cliente: String(p.cliente),
    ciudad: p.ciudad ? String(p.ciudad) : null,
    fechaEntrega: String(p.fecha_entrega),
    renglones: items.map((i) => ({
      cantidad: Number(i.cantidad),
      producto: nombreProducto({ linea: i.linea, formato: i.formato } as any),
      precio: Number(i.precio_unitario),
    })),
    emisor: await leerEmisor(),
  };
}

// Paleta del catálogo. El cuerpo va en blanco y tinta para imprimir en B/N.
const CREMA = rgb(0xfb / 255, 0xf5 / 255, 0xea / 255);
const CARAMELO = rgb(0xa9 / 255, 0x64 / 255, 0x2e / 255);
const TINTA = rgb(0x2e / 255, 0x20 / 255, 0x13 / 255);
const GRIS = rgb(0.45, 0.42, 0.4);

const A4: [number, number] = [595.28, 841.89];
const M = 42; // margen

const fechaAR = (iso: string) => {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
};
const pesos = (n: number) => `$${Math.round(n).toLocaleString("es-AR")}`;
// Las fuentes estándar del PDF solo tienen Latin-1: se descarta lo demás (emojis).
const limpio = (s: string) => s.replace(/[^\x20-\x7E\xA0-\xFF]/g, "").trim();

function texto(page: PDFPage, s: string, x: number, y: number, font: PDFFont, size: number, color = TINTA) {
  page.drawText(limpio(s), { x, y, font, size, color });
}
function derecha(page: PDFPage, s: string, xDer: number, y: number, font: PDFFont, size: number, color = TINTA) {
  const t = limpio(s);
  page.drawText(t, { x: xDer - font.widthOfTextAtSize(t, size), y, font, size, color });
}
/** Corta un texto para que entre en `ancho`. */
function cortar(s: string, font: PDFFont, size: number, ancho: number): string[] {
  const palabras = limpio(s).split(/\s+/);
  const out: string[] = [];
  let linea = "";
  for (const w of palabras) {
    const prueba = linea ? `${linea} ${w}` : w;
    if (font.widthOfTextAtSize(prueba, size) > ancho && linea) {
      out.push(linea);
      linea = w;
    } else linea = prueba;
  }
  if (linea) out.push(linea);
  return out;
}

export async function generarPdfRemito(d: DatosRemito): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Remito ${d.numero} - ${limpio(d.emisor.emisor_nombre || "Nuestro Alfajor")}`);
  pdf.setAuthor(limpio(d.emisor.emisor_nombre || "Nuestro Alfajor"));
  pdf.setCreator(limpio(d.emisor.emisor_nombre || "Nuestro Alfajor"));
  pdf.setProducer(limpio(d.emisor.emisor_nombre || "Nuestro Alfajor"));

  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  let logo: Awaited<ReturnType<PDFDocument["embedPng"]>> | null = null;
  try {
    logo = await pdf.embedPng(await readFile(path.join(process.cwd(), "public", "logo-nuestro-alfajor.png")));
  } catch {
    logo = null;
  }

  const [W, H] = A4;
  let page = pdf.addPage(A4);

  // ---- Encabezado ----
  const altoBanda = 150;
  page.drawRectangle({ x: 0, y: H - altoBanda, width: W, height: altoBanda, color: CREMA });
  let xEmisor = M;
  if (logo) {
    const alto = 70;
    const ancho = (logo.width / logo.height) * alto;
    page.drawImage(logo, { x: M, y: H - 30 - alto, width: ancho, height: alto });
    xEmisor = M;
  }
  // Emisor debajo del logo (solo los datos cargados).
  const e = d.emisor;
  const lineasEmisor = [
    e.emisor_domicilio && e.emisor_localidad ? `${e.emisor_domicilio}, ${e.emisor_localidad}` : e.emisor_domicilio || e.emisor_localidad,
    e.emisor_cuit && `CUIT ${e.emisor_cuit}`,
    e.emisor_iva,
    [e.emisor_telefono, e.emisor_email].filter(Boolean).join("  ·  "),
  ].filter((s): s is string => Boolean(s));
  let y = H - 30 - (logo ? 70 : 0) - 14;
  if (e.emisor_nombre) {
    texto(page, e.emisor_nombre, xEmisor, y, negrita, 10);
    y -= 12;
  }
  for (const l of lineasEmisor) {
    texto(page, l, xEmisor, y, normal, 8.5, TINTA);
    y -= 11;
  }

  const xDer = W - M;
  derecha(page, "REMITO", xDer, H - 52, negrita, 26, CARAMELO);
  derecha(page, `N° ${d.numero}`, xDer, H - 74, negrita, 13);
  derecha(page, `Fecha de emisión: ${fechaAR(d.emitido)}`, xDer, H - 90, normal, 10);
  // Leyenda bien visible.
  const leyenda = "Documento no válido como factura";
  const anchoLey = negrita.widthOfTextAtSize(leyenda, 10) + 16;
  page.drawRectangle({
    x: xDer - anchoLey,
    y: H - 120,
    width: anchoLey,
    height: 20,
    borderColor: TINTA,
    borderWidth: 1.2,
    color: rgb(1, 1, 1),
  });
  derecha(page, leyenda, xDer - 8, H - 113.5, negrita, 10);

  // ---- Cliente ----
  y = H - altoBanda - 30;
  texto(page, "CLIENTE", M, y, negrita, 8.5, CARAMELO);
  texto(page, "ENTREGA", W / 2 + 40, y, negrita, 8.5, CARAMELO);
  y -= 15;
  texto(page, d.cliente, M, y, negrita, 12);
  texto(page, fechaAR(d.fechaEntrega), W / 2 + 40, y, normal, 12);
  if (d.ciudad) {
    y -= 14;
    texto(page, d.ciudad, M, y, normal, 10);
  }

  // ---- Detalle ----
  const col = { cant: M, prod: M + 50, unit: W - M - 95, sub: W - M };
  const encabezadoTabla = (yy: number) => {
    page.drawLine({ start: { x: M, y: yy - 5 }, end: { x: W - M, y: yy - 5 }, thickness: 1.2, color: TINTA });
    texto(page, "Cant.", col.cant, yy, negrita, 9.5);
    texto(page, "Producto", col.prod, yy, negrita, 9.5);
    derecha(page, "Precio unit.", col.unit, yy, negrita, 9.5);
    derecha(page, "Subtotal", col.sub, yy, negrita, 9.5);
    return yy - 22;
  };
  y = encabezadoTabla(y - 34);

  let unidades = 0;
  let total = 0;
  for (const r of d.renglones) {
    const lineas = cortar(r.producto, normal, 10.5, col.unit - 80 - col.prod);
    const alto = 14 * lineas.length + 6;
    if (y - alto < 230) {
      page = pdf.addPage(A4);
      y = encabezadoTabla(H - M - 10);
    }
    derecha(page, String(r.cantidad), col.cant + 26, y, normal, 10.5);
    lineas.forEach((l, i) => texto(page, l, col.prod, y - i * 14, normal, 10.5));
    derecha(page, pesos(r.precio), col.unit, y, normal, 10.5);
    derecha(page, pesos(r.cantidad * r.precio), col.sub, y, normal, 10.5);
    page.drawLine({
      start: { x: M, y: y - alto + 10 },
      end: { x: W - M, y: y - alto + 10 },
      thickness: 0.4,
      color: rgb(0.8, 0.78, 0.75),
    });
    y -= alto + 2;
    unidades += r.cantidad;
    total += r.cantidad * r.precio;
  }
  y -= 4;
  page.drawLine({ start: { x: M, y: y + 12 }, end: { x: W - M, y: y + 12 }, thickness: 1.2, color: TINTA });
  texto(page, `Total de unidades: ${unidades.toLocaleString("es-AR")}`, M, y - 4, negrita, 10.5);
  derecha(page, `Total: ${pesos(total)}`, col.sub, y - 6, negrita, 14);

  // ---- Pie: recepción y vida útil ----
  const altoCaja = 120;
  const yCaja = 70;
  page.drawRectangle({ x: M, y: yCaja, width: W - 2 * M, height: altoCaja, borderColor: TINTA, borderWidth: 1 });
  texto(page, "Recibí conforme", M + 12, yCaja + altoCaja - 20, negrita, 11);
  const campo = (label: string, x: number, yy: number, ancho: number) => {
    page.drawLine({ start: { x, y: yy }, end: { x: x + ancho, y: yy }, thickness: 0.7, color: TINTA });
    texto(page, label, x, yy - 11, normal, 8.5, GRIS);
  };
  const mitad = (W - 2 * M - 36) / 2;
  campo("Firma", M + 12, yCaja + 62, mitad);
  campo("Aclaración", M + 24 + mitad, yCaja + 62, mitad);
  campo("DNI", M + 12, yCaja + 22, mitad);
  campo("Fecha", M + 24 + mitad, yCaja + 22, mitad);

  texto(page, "Consumir dentro de los 30 días en condiciones adecuadas de almacenamiento.", M, 46, normal, 9);

  return pdf.save();
}
