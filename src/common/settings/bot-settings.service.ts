import { Injectable, OnModuleInit, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { BotSetting, BotSettingDocument } from '../schemas/bot-setting.schema';
import { createLog } from '../utils/log';
import { SETTINGS, SettingDef, isValidStoredValue, settingByPath } from './bot-settings.registry';

const log = createLog('BotSettingsService');

export type SettingSource = 'env' | 'db';

export interface SettingView {
  def: SettingDef;
  value: unknown;
  source: SettingSource;
}

/**
 * Los ajustes del bot que se cambian por comando, guardados en Mongo
 * (`bot_settings`). El `.env` es el valor de arranque; lo guardado le gana y
 * sobrevive a los reinicios. Antes cada interruptor (`!videos`, `!memoria`,
 * `!proactivo`…) tenía su override en memoria y se perdía al reiniciar.
 *
 * Al arrancar se leen los guardados y se aplican **sobre el propio
 * `ConfigService`** (`configService.set`), así que todo el código que ya leía
 * `configService.get('music.perHour')` ve el valor nuevo sin cambiar nada.
 * Los interruptores con servicio propio leen con `get()` de acá, que además
 * funciona con un `ConfigService` falso de tests (sin `set`).
 *
 * Todo vive en memoria después de la carga: supone un solo proceso del bot,
 * igual que el resto de su estado (ver CLAUDE.md, recados).
 */
@Injectable()
export class BotSettingsService implements OnModuleInit {
  /** Valores del `.env` (de `configuration.ts`), para volver a ellos con reset. */
  private readonly envDefaults = new Map<string, unknown>();
  /** Ajustes guardados (ruta → valor). Lo que no está acá sale del `.env`. */
  private readonly overrides = new Map<string, unknown>();

  constructor(
    private readonly configService: ConfigService,
    @Optional() @InjectModel(BotSetting.name) private readonly model?: Model<BotSettingDocument>,
  ) {
    for (const def of SETTINGS) this.envDefaults.set(def.path, configService.get(def.path));
  }

  /** Instancia sin Mongo, para servicios armados a mano en tests. */
  static memoryOnly(configService: ConfigService): BotSettingsService {
    return new BotSettingsService(configService);
  }

  async onModuleInit(): Promise<void> {
    if (!this.model) return;
    try {
      const rows = await this.model.find().lean();
      for (const row of rows) {
        const def = settingByPath(row.key);
        if (!def) {
          log.warn(`⚙️ Ajuste desconocido en bot_settings, se ignora: ${row.key}`);
          continue;
        }
        if (!isValidStoredValue(def, row.value)) {
          log.warn(`⚙️ Valor inválido para ${def.name} en bot_settings (${JSON.stringify(row.value)}), se usa el .env`);
          continue;
        }
        this.apply(def.path, row.value);
      }
      if (this.overrides.size) log.info(`⚙️ ${this.overrides.size} ajuste(s) cargados de bot_settings`);
    } catch (err) {
      // Sin Mongo el bot arranca igual, con el .env.
      log.error(`⚙️ No se pudieron cargar los ajustes guardados: ${(err as Error)?.message}`);
    }
  }

  get<T = unknown>(path: string): T {
    if (this.overrides.has(path)) return this.overrides.get(path) as T;
    return this.configService.get<T>(path) as T;
  }

  source(path: string): SettingSource {
    return this.overrides.has(path) ? 'db' : 'env';
  }

  envDefault<T = unknown>(path: string): T {
    return this.envDefaults.get(path) as T;
  }

  /**
   * Cambia un ajuste y lo guarda. El valor rige al instante (antes de que
   * Mongo conteste); devuelve `false` si no se pudo guardar, o sea que vale
   * hasta el próximo reinicio.
   */
  async set(path: string, value: unknown, updatedBy = ''): Promise<boolean> {
    this.apply(path, value);
    if (!this.model) return true;
    try {
      await this.model.updateOne({ key: path }, { $set: { value, updatedBy } }, { upsert: true });
      return true;
    } catch (err) {
      log.error(`⚙️ No se pudo guardar ${path}: ${(err as Error)?.message}`);
      return false;
    }
  }

  /** Vuelve al valor del `.env` y borra el guardado. */
  async reset(path: string): Promise<boolean> {
    this.overrides.delete(path);
    this.writeConfig(path, this.envDefaults.get(path));
    if (!this.model) return true;
    try {
      await this.model.deleteOne({ key: path });
      return true;
    } catch (err) {
      log.error(`⚙️ No se pudo borrar ${path}: ${(err as Error)?.message}`);
      return false;
    }
  }

  /** `null` = reset (volver al `.env`); cualquier otro valor = guardarlo. */
  async setOrReset(path: string, value: unknown, updatedBy = ''): Promise<boolean> {
    return value === null ? this.reset(path) : this.set(path, value, updatedBy);
  }

  list(): SettingView[] {
    return SETTINGS.map((def) => ({ def, value: this.get(def.path), source: this.source(def.path) }));
  }

  private apply(path: string, value: unknown): void {
    this.overrides.set(path, value);
    this.writeConfig(path, value);
  }

  /**
   * Lo escribe en el `ConfigService` para los que leen de ahí. Un
   * `ConfigService` falso de tests puede no tener `set`; ahí sólo cuenta
   * `get()` de este servicio.
   */
  private writeConfig(path: string, value: unknown): void {
    const config = this.configService as Partial<Pick<ConfigService, 'set'>>;
    if (typeof config.set === 'function') config.set(path, value);
  }
}
