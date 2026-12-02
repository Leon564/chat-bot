import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotSettingsService } from './bot-settings.service';

const PATH = 'bot.crossUserContext';

/**
 * Dueño ÚNICO del interruptor de contexto cruzado. Los tres consumidores
 * (lectura cruzada en `GraphContextService`, hechos sobre terceros en
 * `ChatService`, recados en `BotService`) leen de acá y no de `ConfigService`
 * directamente: si cada uno leyera el `.env` por su cuenta, el cambio de
 * `!contextocruzado` movería a unos y no a otros, y la feature quedaría a
 * medio encender sin que nadie lo note.
 *
 * `.env` como valor de arranque; `!contextocruzado on|off` lo guarda en
 * `bot_settings` (`BotSettingsService`) y sobrevive a los reinicios.
 */
@Injectable()
export class CrossContextSettingsService {
  private readonly settings: BotSettingsService;

  constructor(configService: ConfigService, @Optional() settings?: BotSettingsService) {
    this.settings = settings ?? BotSettingsService.memoryOnly(configService);
  }

  isEnabled(): boolean {
    return this.settings.get<boolean>(PATH) === true;
  }

  /** `null` borra el valor guardado y devuelve el control al `.env`. */
  setOverride(value: boolean | null, updatedBy = ''): Promise<boolean> {
    return this.settings.setOrReset(PATH, value, updatedBy);
  }

  getInfo(): { enabled: boolean; source: 'env' | 'override' } {
    return { enabled: this.isEnabled(), source: this.settings.source(PATH) === 'db' ? 'override' : 'env' };
  }
}
