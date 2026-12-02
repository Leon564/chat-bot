import { ConfigService } from '@nestjs/config';
import { BotCommandsService } from './bot-commands.service';
import { BotSettingsService } from '../../common/settings/bot-settings.service';
import { VideoSettingsService } from '../../common/settings/video-settings.service';

/** `!config`: los límites y ajustes que quedan guardados en `bot_settings`. */
describe('BotCommandsService — !config', () => {
  const build = () => {
    const config = new ConfigService({
      bot: { responseDelay: 0, rateLimitPerHour: 20 },
      music: { perHour: 5, maxPendingGlobal: 8 },
      video: { enabled: false, mode: 'youtube' },
    });
    const settings = BotSettingsService.memoryOnly(config);
    const video = new VideoSettingsService(config, settings);
    const sent: string[] = [];
    const output = { sendBotMessage: (t: string) => sent.push(t), splitForChat: (t: string) => [t] };
    const utils = { sleep: jest.fn().mockResolvedValue(undefined) };
    const none = undefined;
    const commands = new BotCommandsService(
      config,
      {} as never,
      utils as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      output as never,
      none, none, none, none, none,
      video,
      none, none, none,
      settings,
    );
    const send = (text: string, role = 'admin', author = 'leon') => commands.handle(text, author, role);
    return { config, settings, sent, send };
  };

  it('sólo admins', async () => {
    const { sent, send, config } = build();
    expect(await send('!config musica.hora 1', 'mod')).toBe(true);
    expect(sent.pop()).toContain('Solo admins');
    expect(config.get('music.perHour')).toBe(5);
  });

  it('cambia un límite y rige para quien lee el ConfigService', async () => {
    const { sent, send, config, settings } = build();
    await send('!config musica.hora 2');
    expect(config.get('music.perHour')).toBe(2);
    expect(settings.source('music.perHour')).toBe('db');
    expect(sent.pop()).toContain('✅ musica.hora = 2');
  });

  it('rechaza un valor fuera de rango sin tocar nada', async () => {
    const { sent, send, config } = build();
    await send('!config musica.hora -3');
    expect(sent.pop()).toContain('❌ musica.hora: va de 0 a 500');
    expect(config.get('music.perHour')).toBe(5);
  });

  it('reset vuelve al .env', async () => {
    const { sent, send, config } = build();
    await send('!config ia.hora 3');
    await send('!config ia.hora reset');
    expect(config.get('bot.rateLimitPerHour')).toBe(20);
    expect(sent.pop()).toContain('vuelve al valor del .env: 20');
  });

  it('lista todo o por prefijo, marcando lo cambiado', async () => {
    const { sent, send } = build();
    await send('!config musica.hora 2');
    await send('!config musica');
    const list = sent.pop();
    expect(list).toContain('• musica.hora = 2 ✏️');
    expect(list).toContain('• musica.encamino.total = 8 —');
    expect(list).not.toContain('ia.hora');
  });

  it('menciona con <@…> para que un nombre con espacios quede entero en la etiqueta', async () => {
    const { sent, send } = build();
    await send('!config musica', 'admin', 'Sleepy Ash');
    expect(sent.pop()).toMatch(/^<@Sleepy Ash> ⚙️ Configuración/);
  });

  it('un ajuste desconocido avisa', async () => {
    const { sent, send } = build();
    await send('!config nada 3');
    expect(sent.pop()).toContain('No conozco el ajuste "nada"');
  });

  it('!videos y !config escriben en el mismo lugar', async () => {
    const { sent, send } = build();
    await send('!videos on');
    await send('!config videos');
    expect(sent.pop()).toContain('• videos = on ✏️');
    await send('!config videos.modo subir');
    await send('!videos status');
    expect(sent.pop()).toContain('descargan y suben a FileGarden (guardado)');
  });
});
