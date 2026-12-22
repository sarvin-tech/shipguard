export async function POST(req: Request) {
  const kind = req.headers.get("x-github-event");
  const payload = await req.json();
  if (kind === "push") {
    console.log("deploying", payload.after);
  }
  return new Response("ok");
}
