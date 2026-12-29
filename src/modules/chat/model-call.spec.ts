import OpenAI from 'openai';
import { FakeModelApi, FakeReply } from '../../common/testing/fake-model-api';
import { callModel, ModelUnavailableError } from './model-call';

const setup = (decide: (n: number) => FakeReply) => {
  const api = new FakeModelApi((_b, n) => decide(n));
  const client = new OpenAI({ apiKey: 'k', baseURL: 'http://modelo.invalid', fetch: api.fetch as any });
  const call = (opts: { deadlineMs: number; retries?: number }) =>
    callModel((o) => client.chat.completions.create({ model: 'm', messages: [] }, o), { retryDelayMs: 5, ...opts });
  return { api, call };
};

describe('callModel (SDK real, fetch simulado)', () => {
  it('cabeceras inmediatas con cuerpo lento: corta en el plazo y cancela la petición', async () => {
    const { api, call } = setup(() => ({ kind: 'slow-body', ms: Infinity }));
    const started = Date.now();
    await expect(call({ deadlineMs: 80 })).rejects.toMatchObject({ reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(1000);
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].aborted).toBe(true);
  });

  it('sin cabeceras: también corta y cancela', async () => {
    const { api, call } = setup(() => ({ kind: 'no-headers' }));
    await expect(call({ deadlineMs: 50, retries: 1 })).rejects.toMatchObject({ reason: 'timeout' });
    await new Promise((r) => setTimeout(r, 20));
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].aborted).toBe(true);
  });

  it('un cuerpo lento que llega dentro del plazo se entrega con una sola petición', async () => {
    const { api, call } = setup(() => ({ kind: 'slow-body', ms: 60, content: 'acá estoy' }));
    const res = await call({ deadlineMs: 2000, retries: 1 });
    expect(res.choices[0].message.content).toBe('acá estoy');
    expect(api.requests).toHaveLength(1);
    expect(api.requests[0].aborted).toBe(false);
  });

  it.each([401, 402])('%i: falla enseguida, sin reintentar', async (status) => {
    const { api, call } = setup(() => ({ kind: 'status', status }));
    const err = await call({ deadlineMs: 2000, retries: 1 }).catch((e) => e);
    expect(err).toBeInstanceOf(ModelUnavailableError);
    expect(err.reason).toBe('service');
    expect(err.message).toContain(String(status));
    expect(api.requests).toHaveLength(1);
  });

  it.each([429, 500, 503])('%i: un reintento corto y falla', async (status) => {
    const { api, call } = setup(() => ({ kind: 'status', status }));
    await expect(call({ deadlineMs: 2000, retries: 1 })).rejects.toMatchObject({ reason: 'service' });
    expect(api.requests).toHaveLength(2);
  });

  it('error de red: el reintento puede salvarlo', async () => {
    const { api, call } = setup((n) => (n === 1 ? { kind: 'network' } : { kind: 'ok', content: 'volvió' }));
    expect((await call({ deadlineMs: 2000, retries: 1 })).choices[0].message.content).toBe('volvió');
    expect(api.requests).toHaveLength(2);
  });

  it('sin reintentos pedidos hace una sola llamada', async () => {
    const { api, call } = setup(() => ({ kind: 'status', status: 503 }));
    await expect(call({ deadlineMs: 2000 })).rejects.toMatchObject({ reason: 'service' });
    expect(api.requests).toHaveLength(1);
  });
});
