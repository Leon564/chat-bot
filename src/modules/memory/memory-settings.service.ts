import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotSettingsService } from '../../common/settings/bot-settings.service';

const PATH = 'memory.enabled';

/**
 * Interruptor de la memoria a largo plazo: `MEMORY_ENABLED` como valor de
 * arranque y `!memoria on|off|reset` (admin), que se guarda en `bot_settings`.
 * Mismo patrón que `CrossContextSettingsService`.
 */
@Injectable()
export class MemorySettingsService {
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
