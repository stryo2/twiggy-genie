import { api, ApiError } from "@/lib/api";

/** The cart and the latest order, straight from the server: the side panel never trusts the chat. */
export async function GET() {
  try {
    const [cart, { orders }] = await Promise.all([
      api<unknown>("/api/cart"),
      api<{ orders: unknown[] }>("/api/orders?limit=1"),
    ]);
    return Response.json({ cart, order: orders[0] ?? null });
  } catch (error) {
    const status = error instanceof ApiError ? error.status : 502;
    return Response.json({ error: error instanceof Error ? error.message : "error" }, { status });
  }
}
