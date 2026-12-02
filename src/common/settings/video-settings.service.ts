import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotSettingsService } from './bot-settings.service';

/**
 * Cómo se entrega un `!video`:
 * - `youtube`: `[youtube]ID[/youtube]`, sin descargar ni subir nada (no gasta
 *   el espacio de FileGarden). Es el default.
 * - `upload`: descarga el mp4 y lo sube por la cadena de subidas.
 */
export type VideoMode = 'youtube' | 'upload';

const ENABLED = 'video.enabled';
const MODE = 'video.mode';

/**
 * Dueño de los dos interruptores de `!video`: si está habilitado y de qué
 * forma se entrega. `BotService` (dispatcher) y `BotCommandsService`
 * (`!ayuda`, `!videos`) leen de acá y no de `ConfigService`, así los cambios
 * de `!videos` los mueven a los dos.
 *
 * Mismo patrón que `CrossContextSettingsService`: `VIDEO_ENABLED` /
 * `VIDEO_MODE` del `.env` como valor de arranque, y lo que se cambie con
 * `!videos` (o `!config`) queda guardado en `bot_settings`.
 */
@Injectable()
export class VideoSettingsService {
  private readonly settings: BotSettingsService;

  constructor(configService: ConfigService, @Optional() settings?: BotSettingsService) {
    this.settings = settings ?? BotSettingsService.memoryOnly(configService);
  }

  isEnabled(): boolean {
    return this.settings.get<boolean>(ENABLED) === true;
  }

  /** `null` borra el valor guardado y devuelve el control al `.env`. */
  setOverride(value: boolean | null, updatedBy = ''): Promise<boolean> {
    return this.settings.setOrReset(ENABLED, value, updatedBy);
  }

  getMode(): VideoMode {
    return this.settings.get<string>(MODE) === 'upload' ? 'upload' : 'youtube';
  }

  /** `null` borra el valor guardado y devuelve el control al `.env`. */
  setModeOverride(mode: VideoMode | null, updatedBy = ''): Promise<boolean> {
    return this.settings.setOrReset(MODE, mode, updatedBy);
  }

  getInfo(): { enabled: boolean; source: 'env' | 'override'; mode: VideoMode; modeSource: 'env' | 'override' } {
    return {
      enabled: this.isEnabled(),
      source: this.settings.source(ENABLED) === 'db' ? 'override' : 'env',
      mode: this.getMode(),
      modeSource: this.settings.source(MODE) === 'db' ? 'override' : 'env',
    };
  }
}
