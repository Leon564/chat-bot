/**
 * API del modelo simulada para los tests: se enchufa como `fetch` del SDK real
 * (no de un doble del SDK), porque el problema que se cubre vive justo ahí —
 * el `timeout` del SDK deja de contar cuando llegan las cabeceras.
 */
export type FakeReply =
  /** 200 inmediato y líneas vacías hasta mandar el JSON a los `ms` (así responde DeepSeek cuando está lento). `Infinity` = nunca. */
  | { kind: 'slow-body'; ms: number; content?: string }
  | { kind: 'ok'; content: string; finishReason?: string }
  | { kind: 'status'; status: number }
  | { kind: 'network' }
  /** Ni siquiera llegan las cabeceras. */
  | { kind: 'no-headers' };

const completion = (content: string, finishReason = 'stop') =>
  JSON.stringify({
    choices: [{ message: { role: 'assistant', content }, finish_reason: finishReason }],
    usage: { prompt_tokens: 1, completion_tokens: 1 },
  });

const JSON_HEADERS = { 'content-type': 'application/json' };

export class FakeModelApi {
  /** Pedidos que recibió, con el cuerpo ya parseado. */
  readonly requests: Array<{ body: any; aborted: boolean }> = [];

  constructor(private readonly decide: (body: any, n: number) => FakeReply) {}

  readonly fetch = async (_url: any, init: any): Promise<Response> => {
    const request = { body: JSON.parse(init.body), aborted: false };
    this.requests.push(request);
    const signal: AbortSignal = init.signal;
    const reply = this.decide(request.body, this.requests.length);

    switch (reply.kind) {
      case 'ok':
        return new Response(completion(reply.content, reply.finishReason), { status: 200, headers: JSON_HEADERS });
      case 'status':
        return new Response(JSON.stringify({ error: { message: `simulado ${reply.status}` } }), {
          status: reply.status,
          headers: JSON_HEADERS,
        });
      case 'network':
        throw new TypeError('fetch failed');
      case 'no-headers':
        return new Promise<Response>((_, reject) =>
          signal.addEventListener('abort', () => {
            request.aborted = true;
            reject(new DOMException('aborted', 'AbortError'));
          }),
        );
      case 'slow-body': {
        const enc = new TextEncoder();
        const body = new ReadableStream({
          start(c) {
            const beat = setInterval(() => c.enqueue(enc.encode('\n')), 10);
            const end = Number.isFinite(reply.ms)
              ? setTimeout(() => {
                  clearInterval(beat);
                  c.enqueue(enc.encode(completion(reply.content ?? 'listo')));
                  c.close();
                }, reply.ms)
              : undefined;
            signal.addEventListener('abort', () => {
              request.aborted = true;
              clearInterval(beat);
              clearTimeout(end);
              try {
                c.error(new DOMException('aborted', 'AbortError'));
              } catch {
                // Ya había terminado.
              }
            });
          },
        });
        return new Response(body, { status: 200, headers: JSON_HEADERS });
      }
    }
  };
}
