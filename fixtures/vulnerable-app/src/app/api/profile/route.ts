export async function GET(req: Request) {
  const profile = { name: "demo" };
  return Response.json(profile, {
    headers: {
      "Access-Control-Allow-Origin": req.headers.get("origin") ?? "",
      "Access-Control-Allow-Credentials": "true",
    },
  });
}
