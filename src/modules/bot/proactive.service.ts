import { Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { BotSettingsService } from '../../common/settings/bot-settings.service';

const ENABLED = 'bot.proactiveEnabled';
const CHANCE = 'bot.proactiveChance';
const COOLDOWN = 'bot.proactiveCooldownMinutes';

/** Mensajes mínimos y personas distintas en la charla reciente para meterse. */
export const PROACTIVE_MIN_MESSAGES = 4;
export const PROACTIVE_MIN_PEOPLE = 2;
/** Largo mínimo del mensaje que dispara el intento ("jaja" o "ok" no). */
export const PROACTIVE_MIN_CHARS = 12;

/**
 * Decide cuándo el bot comenta algo SIN que lo nombren, como uno más del
 * chat. Todo en código y barato antes de gastar una llamada al modelo:
 * probabilidad (`PROACTIVE_CHANCE`), pausa global entre intentos
 * (`PROACTIVE_COOLDOWN_MINUTES`), mensaje con algo de contenido y una charla
 * viva (varias personas hablando hace poco). Aun así el modelo puede pasar
 * (responde "PASO") si no tiene nada que aportar.
 *
 * `!proactivo on|off|<n>%|pausa|reset` lo mueve en caliente y queda guardado
 * en `bot_settings` (`BotSettingsService`), igual que `!sharedcontext`.
 */
@Injectable()
export class ProactiveService {
  private lastAttemptAt = 0;
  private readonly settings: BotSettingsService;
  /** Inyectables para tests. */
  random: () => number = Math.random;
  now: () => number = Date.now;

  constructor(configService: ConfigService, @Optional() settings?: BotSettingsService) {
    this.settings = settings ?? BotSettingsService.memoryOnly(configService);
  }

  private chance(): number {
    return this.settings.get<number>(CHANCE) ?? 0;
  }

  private cooldownMs(): number {
    return (this.settings.get<number>(COOLDOWN) ?? 15) * 60_000;
  }

  /**
   * Probabilidad por mensaje, 0..1 (se recorta). 0 apaga. Vuelve el
   * encendido a automático, así "!proactivo 10%" enciende aunque antes se
   * hubiera apagado con "off".
   */
  async setChance(value: number, updatedBy = ''): Promise<boolean> {
    // Los dos cambios rigen al instante (antes del primer await); sólo el
    // guardado en Mongo se espera.
    const results = await Promise.all([
      this.settings.set(CHANCE, Math.min(1, Math.max(0, value)), updatedBy),
      this.settings.reset(ENABLED),
    ]);
    return results.every(Boolean);
  }

  /** Pausa mínima entre intentos, en minutos (mínimo 1). */
  setCooldownMinutes(value: number, updatedBy = ''): Promise<boolean> {
    return this.settings.set(COOLDOWN, Math.max(1, value), updatedBy);
  }

  isEnabled(): boolean {
    const explicit = this.settings.get<boolean | null>(ENABLED);
    if (typeof explicit === 'boolean') return explicit;
    return this.chance() > 0;
  }

  /** `null` = volver a todo lo del .env (encendido, probabilidad y pausa). */
  async setOverride(value: boolean | null, updatedBy = ''): Promise<boolean> {
    if (value !== null) return this.settings.set(ENABLED, value, updatedBy);
    const results = await Promise.all([ENABLED, CHANCE, COOLDOWN].map((path) => this.settings.reset(path)));
    return results.every(Boolean);
  }

  getInfo(): { enabled: boolean; source: 'env' | 'override'; chance: number; cooldownMinutes: number } {
    const stored = [ENABLED, CHANCE, COOLDOWN].some((path) => this.settings.source(path) === 'db');
    return {
      enabled: this.isEnabled(),
      source: stored ? 'override' : 'env',
      chance: this.chance(),
      cooldownMinutes: this.cooldownMs() / 60_000,
    };
  }

  /** Filtro barato (sin Mongo ni modelo) sobre el mensaje que acaba de llegar. */
  shouldTry(content: string): boolean {
    if (!this.isEnabled()) return false;
    const text = (content ?? '').trim();
    if (text.length < PROACTIVE_MIN_CHARS) return false;
    if (/^[!/]/.test(text)) return false;
    if (/^:[\w]+:$/.test(text)) return false;
    if (this.now() - this.lastAttemptAt < this.cooldownMs()) return false;
    // Con el override encendido y la probabilidad del .env en 0, se usa un
    // 5 % para que "on" haga algo.
    const chance = this.chance() > 0 ? this.chance() : 0.05;
    return this.random() < chance;
  }

  /** ¿Hay una charla viva? (varios mensajes de varias personas, sin contar al bot). */
  static isLively(rows: { user: string; message: string }[], botName: string | undefined): boolean {
    const bot = (botName ?? '').trim().toLowerCase();
    const people = rows.filter((r) => r.user && r.user.trim().toLowerCase() !== bot);
    const distinct = new Set(people.map((r) => r.user.trim().toLowerCase()));
    return people.length >= PROACTIVE_MIN_MESSAGES && distinct.size >= PROACTIVE_MIN_PEOPLE;
  }

  /** Se llama justo antes de la llamada al modelo: la pausa cuenta desde el intento, hable o pase. */
  markAttempt(): void {
    this.lastAttemptAt = this.now();
  }
}
