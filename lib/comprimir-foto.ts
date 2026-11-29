/**
 * Redimensiona y comprime en el celular ANTES de subir: las fotos de
 * packaging salen de la cámara con ~1 MB o más y no hace falta nada de eso
 * para una tarjeta de catálogo. Queda en ~100-200 KB sin diferencia visible.
 * Solo corre en el navegador (usa canvas).
 */
export async function comprimir(archivo: File): Promise<Blob> {
  const LADO_MAX = 1000;
  const url = URL.createObjectURL(archivo);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error("imagen inválida"));
      i.src = url;
    });

    const escala = Math.min(1, LADO_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * escala);
    canvas.height = Math.round(img.height * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) return archivo;
    // Fondo blanco: si la original es PNG con transparencia, al pasar a JPEG
    // el transparente quedaría negro.
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, "image/jpeg", 0.72)
    );
    return blob ?? archivo;
  } finally {
    URL.revokeObjectURL(url);
  }
}
