import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { BotOutputService } from './bot-output.service';
import { BotCommandsService } from './bot-commands.service';
import { BotService } from './bot.service';
import { ChatService } from '../chat/chat.service';
import { MusicService } from '../music/music.service';
import { AniListService } from '../anilist/anilist.service';
import { UtilsService } from '../../common/utils/utils.service';
import { LoggingService } from '../../common/utils/logging.service';
import { ChatSocketService, ChatMessage } from '../chat-socket/chat-socket.service';
import { GraphIngestService } from '../graph/graph-ingest.service';
import { GraphCacheService } from '../graph/graph-cache.service';
import { GraphService } from '../graph/graph.service';
import { GraphUserService } from '../graph/graph-user.service';
import { UsageService } from '../chat/usage.service';
import { RateLimitService } from './rate-limit.service';
import { CrossContextSettingsService } from '../../common/settings/cross-context-settings.service';
import { ErrandService } from '../graph/errand.service';
import { StickerCatalogService } from '../chat-socket/sticker-catalog.service';
import { StickerGateService } from './sticker-gate.service';
import { MusicQuotaService } from './music-quota.service';
import { FakeModelApi, FakeReply } from '../../common/testing/fake-model-api';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const media = '[audio]https://files.example/x.mp3[/audio]';

/**
 * BotService + ChatService reales contra una API del modelo simulada: lo único
 * de mentira es la red, Mongo y el socket. Plazos cortos para no esperar.
 */
async function build(
  decide: (lastMessage: string, n: number) => FakeReply,
  opts: { config?: Record<string, unknown>; replies?: boolean; errand?: unknown } = {},
) {
  const api = new FakeModelApi((body, n) => decide(String(body.messages.at(-1).content), n));
  const config: Record<string, unknown> = {
    'openai.apiKey': 'k',
    'openai.baseURL': 'http://modelo.invalid',
    'openai.maxRetries': 0,
    'openai.deadlines.chatNotice': 60,
    'openai.deadlines.chat': 400,
    'openai.deadlines.musicLine': 80,
    'openai.deadlines.searchingLine': 40,
    'openai.deadlines.shortLine': 80,
    'music.maxPendingPerUser': 1,
    ...opts.config,
  };
  const configService = { get: (k: string) => config[k] } as unknown as ConfigService;
  const sent: Array<{ text: string; replyToId?: string }> = [];
  const socket = {
    onMessage: jest.fn(),
    getReplyContext: jest.fn().mockReturnValue(null),
    sendMessage: jest.fn((text: string, replyToId?: string) => sent.push({ text, replyToId })),
    sendMessageAndAwaitId: jest.fn().mockResolvedValue('buscando-id'),
    deleteMessage: jest.fn(),
    repliesEnabled: opts.replies ?? true,
    username: 'Aria',
  };
  const logging = { saveLog: jest.fn().mockResolvedValue(undefined) };
  const context = { getForUser: async () => [], getShared: async () => [], save: jest.fn().mockResolvedValue(undefined) };
  const usage = { record: jest.fn().mockResolvedValue(undefined) };
  const crossContext = { isEnabled: () => false };
  const errands = {
    claimNext: jest.fn().mockResolvedValueOnce(opts.errand ?? null).mockResolvedValue(null),
    setBotName: jest.fn(),
  };

  const realFetch = global.fetch;
  global.fetch = api.fetch as any;
  const chat = new ChatService(
    configService,
    logging as any,
    context as any,
    usage as any,
    { build: () => 'system' } as any,
    { route: async () => ['PERSONA'], isSimpleGreeting: () => false } as any,
    { build: async () => '' } as any,
    { ingestFact: async () => undefined } as any,
    crossContext as any,
    errands as any,
  );
  global.fetch = realFetch;

  const music = {
    processMusic: jest.fn().mockResolvedValue({ text: `🎵 <@Nico> TEXTO FIJO ${media}`, track: { title: 'Lemon' }, media }),
    processVideo: jest.fn().mockResolvedValue({ text: `🎬 <@Nico> VIDEO FIJO ${media}`, title: 'Lemon', media }),
  };
  const moduleRef = await Test.createTestingModule({
    providers: [
      BotService,
      BotOutputService,
      BotCommandsService,
      MusicQuotaService,
      { provide: ConfigService, useValue: configService },
      { provide: ChatService, useValue: chat },
      { provide: MusicService, useValue: music },
      { provide: AniListService, useValue: {} },
      {
        provide: UtilsService,
        useValue: { sleep: async () => undefined, splitMessageIntoParts: (t: string) => [t] },
      },
      { provide: LoggingService, useValue: logging },
      { provide: ChatSocketService, useValue: socket },
      { provide: GraphIngestService, useValue: { ingestSocial: async () => undefined, ingestTrack: async () => undefined } },
      { provide: GraphCacheService, useValue: {} },
      { provide: GraphService, useValue: { findNode: async () => null } },
      { provide: GraphUserService, useValue: {} },
      { provide: UsageService, useValue: usage },
      { provide: RateLimitService, useValue: { check: () => true, shouldNotifyRejection: () => true } },
      { provide: CrossContextSettingsService, useValue: crossContext },
      { provide: ErrandService, useValue: errands },
      {
        provide: StickerCatalogService,
        useValue: { size: 0, describeContent: (c: string) => c, isOnlyStickers: () => false, findByName: () => null },
      },
      { provide: StickerGateService, useValue: { decide: () => 'none', markSent: () => undefined } },
    ],
  }).compile();
  const service = moduleRef.get(BotService);
  const say = (content: string, authorUsername = 'Nico', _id = 'm1') =>
    (service as unknown as { handleNewChatMessage(m: ChatMessage): Promise<void> }).handleNewChatMessage({
      _id,
      content,
      authorUsername,
      authorRole: 'user',
    } as ChatMessage);
  const texts = () => sent.map((s) => s.text);
  return { api, say, sent, texts, logging, context, music, socket, service };
}

const SLOW = /tardando más de lo normal/;
const FAILED = /No puedo responder en este momento por problemas en el servicio/;
const EXPIRED = /No pude contestar los mensajes pendientes por problemas en el servicio/;

describe('charla con el modelo lento', () => {
  it('una respuesta rápida sale como siempre: sin aviso ni reply', async () => {
    const { say, sent } = await build(() => ({ kind: 'ok', content: 'todo bien' }));
    await say('bot cómo va');
    expect(sent).toEqual([{ text: '<@Nico> todo bien', replyToId: undefined }]);
  });

  it('avisa una vez en general y contesta por la misma petición, a cada mensaje el suyo', async () => {
    const { api, say, sent, texts } = await build((m) =>
      m.includes('primera')
        ? { kind: 'slow-body', ms: 220, content: 'respuesta uno' }
        : { kind: 'slow-body', ms: 130, content: 'respuesta dos' },
    );
    await Promise.all([say('bot primera', 'Nico', 'id-1'), say('bot segunda', 'Lyna', 'id-2')]);

    expect(texts().filter((t) => SLOW.test(t))).toHaveLength(1);
    expect(sent[0].text).toMatch(SLOW);
    expect(sent[0].text).not.toContain('<@');
    expect(sent.slice(1)).toEqual([
      { text: '<@Lyna> respuesta dos', replyToId: 'id-2' },
      { text: '<@Nico> respuesta uno', replyToId: 'id-1' },
    ]);
    // Ni reintentos ni peticiones de más: una por mensaje.
    expect(api.requests).toHaveLength(2);
  });

  it('con las respuestas (reply) apagadas cita el mensaje original', async () => {
    const { say, sent } = await build(() => ({ kind: 'slow-body', ms: 120, content: 'es de 2016' }), { replies: false });
    await say('bot de qué año es [spoiler]Your Name[/spoiler] <@Lyna> {{music:x}}');
    expect(sent[1].replyToId).toBeUndefined();
    expect(sent[1].text).toMatch(/^<@Nico> \(sobre «bot de qué año es .*»\) es de 2016$/);
    expect(sent[1].text).not.toContain('Your Name');
    expect(sent[1].text).not.toContain('<@Lyna>');
  });

  it('una canción decidida por el modelo que llega tarde se manda igual', async () => {
    const { say, sent, music } = await build((m) =>
      m.includes('ponme') ? { kind: 'slow-body', ms: 120, content: '¡Va! {{music:Lemon}}' } : { kind: 'ok', content: 'tomá' },
    );
    await say('bot ponme Lemon');
    await wait(30);
    expect(sent[1]).toEqual({ text: '<@Nico> ¡Va!', replyToId: 'm1' });
    expect(music.processMusic).toHaveBeenCalledWith('Lemon', 'Nico', expect.anything());
  });

  it('corte final: varios vencidos, un solo aviso, y las peticiones se cancelan', async () => {
    const { api, say, texts } = await build(() => ({ kind: 'slow-body', ms: Infinity }));
    await Promise.all([say('bot a', 'Nico', 'id-1'), say('bot b', 'Lyna', 'id-2'), say('bot c', 'Leon', 'id-3')]);
    expect(texts()).toHaveLength(2);
    expect(texts()[0]).toMatch(SLOW);
    expect(texts()[1]).toMatch(EXPIRED);
    expect(texts()[1]).not.toContain('<@');
    expect(api.requests.map((r) => r.aborted)).toEqual([true, true, true]);
  });

  it('un pendiente ya avisado que termina en fallo usa el aviso general, no uno por persona', async () => {
    const { say, texts } = await build(() => ({ kind: 'slow-body', ms: 120, content: '' }));
    await Promise.all([say('bot a', 'Nico', 'id-1'), say('bot b', 'Lyna', 'id-2')]);
    expect(texts().filter((t) => EXPIRED.test(t))).toHaveLength(1);
    expect(texts().some((t) => FAILED.test(t))).toBe(false);
  });

  it('los avisos no entran al log de la sala ni al historial', async () => {
    const { say, logging, context } = await build(() => ({ kind: 'slow-body', ms: Infinity }));
    await say('bot hola');
    expect(logging.saveLog.mock.calls.map((c) => c[0])).toEqual(['Nico']);
    expect(context.save).not.toHaveBeenCalled();
  });
});

describe('charla con fallo directo', () => {
  it.each<[string, FakeReply]>([
    ['401', { kind: 'status', status: 401 }],
    ['402 sin saldo', { kind: 'status', status: 402 }],
    ['429', { kind: 'status', status: 429 }],
    ['500', { kind: 'status', status: 500 }],
    ['503', { kind: 'status', status: 503 }],
    ['red caída', { kind: 'network' }],
    ['respuesta vacía', { kind: 'ok', content: '  ' }],
    ['sólo HTML filtrado', { kind: 'ok', content: '<img src="x">' }],
  ])('%s: avisa enseguida, a la persona, y no lo guarda', async (_name, reply) => {
    const { say, texts, logging } = await build(() => reply);
    await say('bot hola');
    expect(texts()).toHaveLength(1);
    expect(texts()[0]).toMatch(/^<@Nico> /);
    expect(texts()[0]).toMatch(FAILED);
    await wait(100);
    expect(texts()).toHaveLength(1);
    expect(logging.saveLog).toHaveBeenCalledTimes(1);
  });

  it('uno por persona cada 5 minutos', async () => {
    const { say, texts } = await build(() => ({ kind: 'status', status: 402 }));
    await say('bot a');
    await say('bot b');
    await say('bot c', 'Lyna');
    expect(texts().map((t) => t.split(' ')[0])).toEqual(['<@Nico>', '<@Lyna>']);
  });

  it('una respuesta que era sólo un verbo sigue siendo silencio, no un fallo', async () => {
    const { say, texts } = await build(() => ({ kind: 'ok', content: 'SAVE_FACT(likes, Berserk)' }), {
      config: { 'bot.useMemory': true },
    });
    await say('bot me gusta Berserk');
    expect(texts()).toEqual([]);
  });

  it('cortada por max_tokens conserva su mensaje propio', async () => {
    const { say, texts } = await build(() => ({ kind: 'ok', content: '', finishReason: 'length' }));
    await say('bot el código del tetris');
    expect(texts()[0]).toContain(ChatService.TOO_LONG_REPLY);
  });
});

describe('canciones y videos con el modelo colgado', () => {
  const colgado = (): FakeReply => ({ kind: 'slow-body', ms: Infinity });

  it('la canción lista sale con el texto por defecto y las dos peticiones se cancelan', async () => {
    const { api, say, texts } = await build(colgado);
    await say('!music lemon');
    await wait(180);
    expect(texts()).toEqual([`🎵 <@Nico> TEXTO FIJO ${media}`]);
    expect(api.requests.map((r) => r.aborted)).toEqual([true, true]);
  });

  it('el video también', async () => {
    const { api, say, texts } = await build(colgado, { config: { 'video.enabled': true } });
    await say('!video lemon');
    await wait(180);
    expect(texts()).toEqual([`🎬 <@Nico> VIDEO FIJO ${media}`]);
    expect(api.requests.every((r) => r.aborted)).toBe(true);
  });

  it('el aviso de que no se pudo también tiene tope', async () => {
    const { say, texts, music } = await build(colgado);
    music.processMusic.mockRejectedValue(new Error('No se encontraron resultados'));
    await say('!music lemon');
    await wait(180);
    expect(texts()).toEqual(['<@Nico> 🔎 No encontré nada para "lemon". Probá con otro nombre o agregá el artista.']);
  });

  it('el cupo de música se libera aunque la frase quede colgada', async () => {
    const { say, texts, music } = await build(colgado);
    await say('!music lemon');
    await wait(180);
    await say('!music lemon');
    await wait(180);
    expect(music.processMusic).toHaveBeenCalledTimes(2);
    expect(texts()).toHaveLength(2);
    expect(texts().join()).not.toContain('pedidos en camino');
  });

  it('un recado colgado sale con su texto fijo y no frena el !music', async () => {
    const { say, texts, music } = await build(colgado, {
      errand: { text: 'subí el video', fromLabel: 'Leon', secret: false },
    });
    await say('!music lemon');
    expect(texts()[0]).toBe('<@Nico> Leon te dejó dicho: subí el video');
    expect(music.processMusic).toHaveBeenCalled();
    await wait(180);
  });
});
