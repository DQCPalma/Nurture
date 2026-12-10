// Restrict both the destination and the provider route before signing a request.
const ENDPOINT = /^https:\/\/(?:fcm\.googleapis\.com\/fcm\/send\/[A-Za-z0-9_:-]+|updates\.push\.services\.mozilla\.com\/wpush\/v[12]\/[A-Za-z0-9_=-]+|web\.push\.apple\.com\/[A-Za-z0-9_-]+)$/;

export function isTrustedPushEndpoint(endpoint) {
  return typeof endpoint === 'string' && endpoint.length <= 2048 &&
    ENDPOINT.test(endpoint) && new URL(endpoint).href === endpoint;
}

export async function postPush(endpoint, request, fetcher = fetch) {
  if (!isTrustedPushEndpoint(endpoint)) throw new Error('Unsupported push endpoint');
  const response = await fetcher(endpoint, {
    method: 'POST',
    headers: request.headers,
    body: request.body,
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  await response.body?.cancel();
  return response.status;
}

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function isFamilyEvent(body) {
  return body?.mode === 'family_update' &&
    Object.keys(body).length === 3 &&
    typeof body.familyId === 'string' && typeof body.actorUserId === 'string' &&
    UUID.test(body.familyId) && UUID.test(body.actorUserId);
}
