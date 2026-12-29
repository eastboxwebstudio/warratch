export async function onRequest(): Promise<Response> {
  return Response.json({ error: 'API endpoint not found.' }, { status: 404 });
}
