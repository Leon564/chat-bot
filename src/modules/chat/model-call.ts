/**
 * Toda llamada al modelo pasa por acá: un plazo TOTAL que además cancela la
 * petición.
 *
 * El `timeout` del SDK no alcanza: deja de contar cuando llegan las cabeceras,
 * y DeepSeek responde 200 enseguida y manda líneas vacías mientras espera (hasta
 * 10 min). Con eso solo, un proveedor lento dejaba al bot esperando sin tope.
 */

/** `timeout`: se venció el plazo. `service`: red, HTTP de error o respuesta inservible. */
export type ModelFailureReason = 'timeout' | 'service';

export class ModelUnavailableError extends Error {
  constructor(readonly reason: ModelFailureReason, message: string) {
    super(message);
    this.name = 'ModelUnavailableError';
  }
}

/** Opciones por petición que recibe el SDK. */
export interface ModelRequestOptions {
  signal: AbortSignal;
  timeout: number;
  maxRetries: number;
}

const RETRY_DELAY_MS = 500;

/** Lo que un segundo intento puede arreglar; 401 y 402 no. Sin status = red. */
function isTransient(err: unknown): boolean {
  const status = (err as { status?: unknown })?.status;
  if (typeof status !== 'number') return true;
  return status === 408 || status === 409 || status === 429 || status >= 500;
}

export async function callModel<T>(
  request: (options: ModelRequestOptions) => PromiseLike<T>,
  opts: { deadlineMs: number; retries?: number; retryDelayMs?: number },
): Promise<T> {
  const { deadlineMs, retries = 0, retryDelayMs = RETRY_DELAY_MS } = opts;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new ModelUnavailableError('timeout', `el modelo no respondió en ${deadlineMs} ms`));
      controller.abort();
    }, deadlineMs);
  });

  // Los reintentos son de acá y no del SDK, que obedece un `retry-after` de
  // hasta 60 s: un fallo directo tiene que avisarse enseguida.
  const attempts = async (): Promise<T> => {
    for (let left = retries; ; left--) {
      try {
        return await request({
          signal: controller.signal,
          // Sólo para que no corte antes el default del SDK: manda nuestro plazo.
          timeout: deadlineMs + 1000,
          maxRetries: 0,
        });
      } catch (err) {
        if (left <= 0 || controller.signal.aborted || !isTransient(err)) throw err;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
        if (controller.signal.aborted) throw err;
      }
    }
  };

  try {
    return await Promise.race([attempts(), expired]);
  } catch (err) {
    if (err instanceof ModelUnavailableError) throw err;
    throw new ModelUnavailableError('service', (err as Error)?.message ?? String(err));
  } finally {
    clearTimeout(timer);
  }
}
