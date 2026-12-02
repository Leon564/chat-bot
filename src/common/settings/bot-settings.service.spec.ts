import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { MongooseModule, getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';
import { rootMongooseTestModule, closeMongoConnection } from '../testing/mongo-test.helper';
import { BotSetting, BotSettingDocument, BotSettingSchema } from '../schemas/bot-setting.schema';
import { BotSettingsService } from './bot-settings.service';
import { SETTINGS, findSetting, formatSettingValue, parseSettingInput } from './bot-settings.registry';
import configuration from '../../config/configuration';

const env = () =>
  new ConfigService({
    music: { perHour: 5, perHourRegistered: 20, maxPendingPerUser: 2, maxPendingGlobal: 8, maxDurationMinutes: 8 },
    bot: { personality: 'default', proactiveEnabled: null, proactiveChance: 0.06, sharedContext: true },
    video: { enabled: false, mode: 'youtube', maxDurationMinutes: 5 },
  });

describe('bot-settings.registry', () => {
  it('cada ajuste apunta a una ruta que existe en configuration.ts', () => {
    const config = new ConfigService(configuration());
    for (const def of SETTINGS) {
      // `undefined` = la ruta no existe (null sí es un valor: proactivo en automático).
      expect({ name: def.name, value: config.get(def.path) }).not.toEqual({ name: def.name, value: undefined });
    }
  });

  it('nombres únicos', () => {
    expect(new Set(SETTINGS.map((s) => s.name)).size).toBe(SETTINGS.length);
  });

  it('se encuentra por nombre o por ruta, sin importar mayúsculas', () => {
    expect(findSetting('MUSICA.HORA')?.path).toBe('music.perHour');
    expect(findSetting('music.perHour')?.name).toBe('musica.hora');
    expect(findSetting('nada')).toBeUndefined();
  });

  it('enteros: valida tipo y rango', () => {
    const def = findSetting('musica.hora');
    expect(parseSettingInput(def, '12')).toEqual({ ok: true, value: 12 });
    expect(parseSettingInput(def, '0')).toEqual({ ok: true, value: 0 });
    expect(parseSettingInput(def, '1.5').ok).toBe(false);
    expect(parseSettingInput(def, '-1').ok).toBe(false);
    expect(parseSettingInput(def, '9999').ok).toBe(false);
    expect(parseSettingInput(def, 'mucho').ok).toBe(false);
  });

  it('porcentajes: se escriben de 0 a 100 y se guardan de 0 a 1', () => {
    const def = findSetting('stickers.prob');
    expect(parseSettingInput(def, '35%')).toEqual({ ok: true, value: 0.35 });
    expect(parseSettingInput(def, '12,5')).toEqual({ ok: true, value: 0.125 });
    expect(parseSettingInput(def, '150').ok).toBe(false);
    expect(formatSettingValue(def, 0.35)).toBe('35 %');
  });

  it('booleanos y enums aceptan sus palabras', () => {
    expect(parseSettingInput(findSetting('videos'), 'on')).toEqual({ ok: true, value: true });
    expect(parseSettingInput(findSetting('videos'), 'no')).toEqual({ ok: true, value: false });
    expect(parseSettingInput(findSetting('videos'), 'auto').ok).toBe(false);
    expect(parseSettingInput(findSetting('proactivo'), 'auto')).toEqual({ ok: true, value: null });
    expect(parseSettingInput(findSetting('videos.modo'), 'subir')).toEqual({ ok: true, value: 'upload' });
    expect(parseSettingInput(findSetting('personalidad'), 'unfiltered')).toEqual({ ok: true, value: 'unfiltered' });
    expect(parseSettingInput(findSetting('personalidad'), 'otra').ok).toBe(false);
  });
});

describe('BotSettingsService (sin Mongo)', () => {
  it('sin nada guardado devuelve el .env', () => {
    const settings = BotSettingsService.memoryOnly(env());
    expect(settings.get('music.perHour')).toBe(5);
    expect(settings.source('music.perHour')).toBe('env');
  });

  it('set escribe también en el ConfigService, así lo ve quien lee de ahí', async () => {
    const config = env();
    const settings = BotSettingsService.memoryOnly(config);
    await settings.set('music.perHour', 12);
    expect(config.get('music.perHour')).toBe(12);
    expect(settings.get('music.perHour')).toBe(12);
    expect(settings.source('music.perHour')).toBe('db');
  });

  it('reset vuelve al valor del .env de arranque', async () => {
    const config = env();
    const settings = BotSettingsService.memoryOnly(config);
    await settings.set('music.perHour', 12);
    await settings.reset('music.perHour');
    expect(config.get('music.perHour')).toBe(5);
    expect(settings.source('music.perHour')).toBe('env');
  });

  it('el cambio rige al instante, antes de que termine el guardado', () => {
    const settings = BotSettingsService.memoryOnly(env());
    void settings.set('video.enabled', true);
    expect(settings.get('video.enabled')).toBe(true);
  });

  it('funciona con un ConfigService falso sin set (specs viejos)', async () => {
    const fake = { get: (k: string) => (k === 'video.enabled' ? false : undefined) } as unknown as ConfigService;
    const settings = BotSettingsService.memoryOnly(fake);
    await settings.set('video.enabled', true);
    expect(settings.get('video.enabled')).toBe(true);
  });
});

describe('BotSettingsService (con Mongo)', () => {
  let connection: Connection;
  let model: Model<BotSettingDocument>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [rootMongooseTestModule(), MongooseModule.forFeature([{ name: BotSetting.name, schema: BotSettingSchema }])],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    model = moduleRef.get<Model<BotSettingDocument>>(getModelToken(BotSetting.name));
  });

  afterAll(async () => {
    await closeMongoConnection(connection);
  });

  beforeEach(async () => {
    await model.deleteMany({});
  });

  it('guarda, y otra instancia (un reinicio) lo carga al arrancar', async () => {
    const first = new BotSettingsService(env(), model);
    await first.onModuleInit();
    expect(await first.set('music.perHour', 3, 'leon')).toBe(true);
    expect(await first.set('video.mode', 'upload', 'leon')).toBe(true);

    const row = await model.findOne({ key: 'music.perHour' }).lean();
    expect(row).toMatchObject({ value: 3, updatedBy: 'leon' });

    const config = env();
    const restarted = new BotSettingsService(config, model);
    await restarted.onModuleInit();
    expect(config.get('music.perHour')).toBe(3);
    expect(restarted.get('video.mode')).toBe('upload');
    expect(restarted.source('music.perHour')).toBe('db');
  });

  it('reset borra el documento', async () => {
    const settings = new BotSettingsService(env(), model);
    await settings.set('music.perHour', 3);
    await settings.reset('music.perHour');
    expect(await model.countDocuments({ key: 'music.perHour' })).toBe(0);
  });

  it('guarda null (proactivo en automático) y lo vuelve a cargar', async () => {
    await new BotSettingsService(env(), model).set('bot.proactiveEnabled', null);
    const settings = new BotSettingsService(env(), model);
    await settings.onModuleInit();
    expect(settings.source('bot.proactiveEnabled')).toBe('db');
    expect(settings.get('bot.proactiveEnabled')).toBeNull();
  });

  it('ignora al cargar las claves desconocidas y los valores inválidos', async () => {
    await model.create([
      { key: 'algo.viejo', value: 1 },
      { key: 'music.perHour', value: 'muchas' },
      { key: 'music.maxPendingGlobal', value: 99999 },
    ]);
    const config = env();
    const settings = new BotSettingsService(config, model);
    await settings.onModuleInit();
    expect(config.get('music.perHour')).toBe(5);
    expect(config.get('music.maxPendingGlobal')).toBe(8);
    expect(settings.source('music.perHour')).toBe('env');
  });
});
