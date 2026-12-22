import { admin } from "@/lib/supabase-admin";

export async function POST(req: Request) {
  const event = await req.json();
  if (event.type === "checkout.session.completed") {
    await admin.from("orders").update({ paid: true }).eq("stripe_session", event.data.object.id);
  }
  return Response.json({ received: true });
}
