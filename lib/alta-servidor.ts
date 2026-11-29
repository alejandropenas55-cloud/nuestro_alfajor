import { revalidatePath } from "next/cache";
import { normalizarColor } from "./catalogo";

// ---------------------------------------------------------------------------
// Piezas del alta que solo corren en el servidor: leer la ficha del catálogo
// que viene en el formulario y refrescar las páginas públicas.
// ---------------------------------------------------------------------------

/** Tope de la foto. El formulario ya la comprime a ~150 KB en el celular. */
const MAX_FOTO = 900 * 1024;

export type FichaNueva = {
  nombre: string;
  peso: string;
  descripcion: string;
  badge: string;
  tag_color: string;
  minimo_propio: number | null;
  activo: 0 | 1;
  foto: Uint8Array | null;
  foto_mime: string | null;
};

export async function leerFicha(form: FormData): Promise<{ ok: true; ficha: FichaNueva } | { ok: false; error: string }> {
  const nombre = String(form.get("ficha_nombre") ?? "").trim();
  if (!nombre) return { ok: false, error: "La ficha del catálogo necesita un nombre." };
  const minimo = Math.round(Number(form.get("ficha_minimo_propio")) || 0);

  let foto: Uint8Array | null = null;
  let foto_mime: string | null = null;
  const archivo = form.get("foto");
  if (archivo instanceof File && archivo.size > 0) {
    if (!archivo.type.startsWith("image/")) return { ok: false, error: "La foto tiene que ser una imagen." };
    if (archivo.size > MAX_FOTO) return { ok: false, error: "La foto es demasiado pesada. Probá con una imagen más chica." };
    foto = new Uint8Array(await archivo.arrayBuffer());
    foto_mime = archivo.type;
  }

  return {
    ok: true,
    ficha: {
      nombre,
      peso: String(form.get("ficha_peso") ?? "").trim(),
      descripcion: String(form.get("ficha_descripcion") ?? "").trim(),
      badge: String(form.get("ficha_badge") ?? "").trim(),
      tag_color: normalizarColor(form.get("ficha_tag_color")),
      minimo_propio: minimo > 0 ? minimo : null,
      activo: form.get("ficha_activo") === "0" ? 0 : 1,
      foto,
      foto_mime,
    },
  };
}

/** INSERT de la ficha ya vinculada; los precios son copia del historial de hoy. */
export function sentenciaInsertFicha(
  ficha: FichaNueva,
  productoId: number,
  precios: { mayorista: number | null; minorista: number | null; distribuidor: number | null }
) {
  return {
    sql: `INSERT INTO catalogo_productos (nombre, peso, descripcion, precio, precio_minorista, precio_distribuidor,
            badge, tag_color, foto, foto_mime, activo, orden, minimo_propio, produccion_ref)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
            (SELECT COALESCE(MAX(orden), 0) + 1 FROM catalogo_productos), ?, ?)`,
    args: [
      ficha.nombre,
      ficha.peso,
      ficha.descripcion,
      precios.mayorista,
      precios.minorista,
      precios.distribuidor,
      ficha.badge,
      ficha.tag_color,
      ficha.foto,
      ficha.foto_mime,
      ficha.activo,
      ficha.minimo_propio,
      productoId,
    ],
  };
}

/** Las páginas que muestran productos o precios. */
export function refrescarPaginas() {
  for (const p of ["/catalogo", "/mayorista", "/mayoristas", "/distribuidor", "/editar-catalogo", "/config", "/pedidos"]) {
    try {
      revalidatePath(p);
    } catch {
      // Fuera de un request (scripts) no hay nada que refrescar.
    }
  }
}

/** "Pepas Limón" ya existe con otro uso de mayúsculas: se compara así. */
export function claveLinea(linea: string): string {
  return linea.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}
