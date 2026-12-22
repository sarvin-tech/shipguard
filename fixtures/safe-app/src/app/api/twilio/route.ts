import twilio from "twilio";

export async function POST(req: Request) {
  const params = Object.fromEntries(new URLSearchParams(await req.text()));
  const ok = twilio.validateRequest(
    process.env.TWILIO_AUTH_TOKEN!,
    req.headers.get("x-twilio-signature") ?? "",
    "https://example.com/api/twilio",
    params,
  );
  return new Response(ok ? "<Response/>" : "forbidden", { status: ok ? 200 : 403 });
}
