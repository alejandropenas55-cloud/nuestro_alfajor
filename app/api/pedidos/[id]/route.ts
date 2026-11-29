import { NextRequest, NextResponse } from "next/server";
import db from "@/lib/db";
import { getSesion } from "@/lib/session";
import { normalizarCanal } from "@/lib/pricing";
import { pedidoCongelado, valorizarItems } from "@/lib/pedidos-precios";
import { generarTextoRemito } from "@/lib/remito";

const ESTADOS_VALIDOS = ["Pendiente", "Remito Enviado", "Entregado"];

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!(await getSesion())) return NextResponse.json({ error: "No autenticado." }, { status: 401 });

  const { estado } = await req.json();
  if (!ESTADOS_VALIDOS.includes(estado)) {
    return NextResponse.json({ error: "Estado inválido." }, { status: 400 });
  }

  const pedido = (await db
    .prepare("SELECT estado, remito_numero FROM pedidos WHERE id = ?")
    .get(params.id)) as { estado: string; remito_numero: string | null } | undefined;
  if (!pedido) return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });

  // Con remito emitido el pedido ya no vuelve a Pendiente: sus precios
  // quedaron congelados en el remito que recibió el cliente.
  if (estado === "Pendiente" && pedido.remito_numero) {
    return NextResponse.json(
      { error: `Este pedido ya tiene el remito ${pedido.remito_numero} emitido: no puede volver a Pendiente.` },
      { status: 409 }
    );
  }
  // "Remito Enviado" se pone con el botón Enviar remito, que además le da
  // número y congela los precios. Los pedidos que ya estaban en ese estado
  // antes de que existiera el número se pueden seguir moviendo.
  if (estado === "Remito Enviado" && !pedido.remito_numero && pedido.estado === "Pendiente") {
    return NextResponse.json(
      { error: "Para pasar a Remito Enviado usá el botón Enviar remito." },
      { status: 409 }
    );
  }

  await db.prepare("UPDATE pedidos SET estado = ? WHERE id = ?").run(estado, params.id);
  return NextResponse.json({ ok: true });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const sesion = await getSesion();
  if (!sesion) return NextResponse.json({ error: "No autenticado." }, { status: 401 });

  const body = await req.json();
  const { cliente_id, fecha_entrega, items } = body as {
    cliente_id: number;
    fecha_entrega: string;
    items: { producto_id: number; cantidad: number }[];
  };
  const canal = normalizarCanal(body.canal);

  if (!cliente_id || !fecha_entrega || !items?.length) {
    return NextResponse.json(
      { error: "Falta cliente, fecha de entrega o productos." },
      { status: 400 }
    );
  }

  const cliente = (await db.prepare("SELECT * FROM clientes WHERE id = ?").get(cliente_id)) as
    | { id: number; nombre: string }
    | undefined;
  if (!cliente) return NextResponse.json({ error: "Cliente no encontrado." }, { status: 404 });

  const actual = (await db
    .prepare("SELECT estado, remito_numero FROM pedidos WHERE id = ?")
    .get(params.id)) as { estado: string; remito_numero: string | null } | undefined;
  if (!actual) return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });
  if (pedidoCongelado(actual)) {
    return NextResponse.json(
      {
        error: actual.remito_numero
          ? `Este pedido ya tiene el remito ${actual.remito_numero} emitido: no se puede editar.`
          : "Solo se pueden editar los pedidos pendientes.",
      },
      { status: 409 }
    );
  }

  const valorizado = await valorizarItems(items, canal, fecha_entrega);
  if (!valorizado.ok) return NextResponse.json({ error: valorizado.error }, { status: 400 });
  const itemsResueltos = valorizado.items;

  if (!itemsResueltos.length) {
    return NextResponse.json({ error: "El pedido no tiene cantidades cargadas." }, { status: 400 });
  }

  const textoRemito = generarTextoRemito({
    clienteNombre: cliente.nombre,
    fechaEntrega: fecha_entrega,
    items: itemsResueltos,
    canal,
  });

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  try {
    const info = await tx.execute({
      sql: `UPDATE pedidos SET cliente_id = ?, fecha_entrega = ?, texto_remito = ?, canal = ?
            WHERE id = ? AND estado = 'Pendiente' AND remito_numero IS NULL`,
      args: [cliente_id, fecha_entrega, textoRemito, canal, params.id],
    });
    if (info.rowsAffected === 0) {
      await tx.rollback();
      return NextResponse.json({ error: "El pedido cambió mientras lo editabas. Volvé a abrirlo." }, { status: 409 });
    }
    await tx.execute({ sql: "DELETE FROM pedido_items WHERE pedido_id = ?", args: [params.id] });
    for (const it of itemsResueltos) {
      await tx.execute({
        sql: `INSERT INTO pedido_items (pedido_id, producto_id, cantidad, precio_unitario) VALUES (?, ?, ?, ?)`,
        args: [params.id, it.producto.id, it.cantidad, it.precioUnitario],
      });
    }
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }

  return NextResponse.json({ ok: true, textoRemito });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  if (!(await getSesion())) return NextResponse.json({ error: "No autenticado." }, { status: 401 });

  await db.ensureSchema();
  const tx = await db.client.transaction("write");
  let borrado = false;
  try {
    await tx.execute({ sql: "DELETE FROM pedido_items WHERE pedido_id = ?", args: [params.id] });
    const info = await tx.execute({ sql: "DELETE FROM pedidos WHERE id = ?", args: [params.id] });
    borrado = info.rowsAffected > 0;
    await tx.commit();
  } catch (e) {
    await tx.rollback();
    throw e;
  }

  if (!borrado) {
    return NextResponse.json({ error: "Pedido no encontrado." }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
