/**
 * Los ajustes del bot que se pueden cambiar en caliente con `!config` y que se
 * guardan en Mongo (`bot_settings`). Cada uno apunta a una ruta de
 * `configuration.ts`: el `.env` sigue siendo el valor de arranque, y lo que se
 * cambie por comando le gana y sobrevive a los reinicios.
 *
 * Quedan fuera a propósito los secretos y lo estructural (API keys, URIs,
 * cookies, `USE_MEMORY`, el modelo): eso no se toca desde el chat.
 */

export type SettingType = 'int' | 'float' | 'percent' | 'bool' | 'enum';

export interface SettingDef {
  /** Nombre que se escribe en `!config` (minúsculas, con puntos). */
  name: string;
  /** Ruta en `configuration.ts`. Es la clave del documento en Mongo. */
  path: string;
  type: SettingType;
  /** Grupo para el listado de `!config`. */
  group: string;
  /** Qué es, en una línea. */
  label: string;
  min?: number;
  max?: number;
  /** Unidad para mostrar ("min", "ms"). */
  unit?: string;
  /** Para `enum`: valor guardado → palabras que lo eligen (la primera se muestra). */
  options?: Record<string, string[]>;
  /** Para `bool`: `null` es un valor válido ("automático") y se muestra con esta palabra. */
  nullLabel?: string;
}

export const SETTINGS: SettingDef[] = [
  // ── Música y video ──
  { name: 'musica.hora', path: 'music.perHour', type: 'int', min: 0, max: 500, group: 'Música y video', label: 'canciones/videos por hora de un invitado (0 = sin tope)' },
  { name: 'musica.hora.registrados', path: 'music.perHourRegistered', type: 'int', min: 0, max: 500, group: 'Música y video', label: 'canciones/videos por hora de un registrado (0 = sin tope)' },
  { name: 'musica.encamino', path: 'music.maxPendingPerUser', type: 'int', min: 0, max: 20, group: 'Música y video', label: 'pedidos en camino a la vez por persona (0 = sin tope)' },
  { name: 'musica.encamino.total', path: 'music.maxPendingGlobal', type: 'int', min: 0, max: 100, group: 'Música y video', label: 'pedidos en camino a la vez en todo el chat (0 = sin tope)' },
  { name: 'musica.duracion', path: 'music.maxDurationMinutes', type: 'int', min: 1, max: 60, unit: 'min', group: 'Música y video', label: 'duración máxima de una canción' },
  { name: 'videos', path: 'video.enabled', type: 'bool', group: 'Música y video', label: 'comando !video habilitado' },
  { name: 'videos.modo', path: 'video.mode', type: 'enum', options: { youtube: ['youtube', 'embed'], upload: ['subir', 'upload'] }, group: 'Música y video', label: 'cómo se entrega un video' },
  { name: 'video.duracion', path: 'video.maxDurationMinutes', type: 'int', min: 1, max: 60, unit: 'min', group: 'Música y video', label: 'duración máxima de un video (sólo en modo subir)' },

  // ── Llamadas al modelo ──
  { name: 'ia.hora', path: 'bot.rateLimitPerHour', type: 'int', min: 0, max: 1000, group: 'Modelo de IA', label: 'respuestas por hora de un invitado (0 = sin tope)' },
  { name: 'ia.registrados', path: 'bot.rateLimitRegistered', type: 'int', min: 0, max: 1000, group: 'Modelo de IA', label: 'respuestas de un registrado por ventana (0 = sin tope)' },
  { name: 'ia.registrados.ventana', path: 'bot.rateLimitRegisteredWindowMinutes', type: 'int', min: 1, max: 1440, unit: 'min', group: 'Modelo de IA', label: 'ventana del tope de registrados' },
  { name: 'personalidad', path: 'bot.personality', type: 'enum', options: { default: ['default', 'normal'], unfiltered: ['unfiltered', 'sinfiltro'] }, group: 'Modelo de IA', label: 'personalidad del bot' },
  { name: 'respuesta.pausa', path: 'bot.responseDelay', type: 'int', min: 0, max: 10000, unit: 'ms', group: 'Modelo de IA', label: 'pausa antes de responder' },

  // ── Contexto ──
  { name: 'contextocompartido', path: 'bot.sharedContext', type: 'bool', group: 'Contexto y memoria', label: 'historial común de toda la sala' },
  { name: 'contextocruzado', path: 'bot.crossUserContext', type: 'bool', group: 'Contexto y memoria', label: 'leer y guardar datos de otros usuarios' },
  { name: 'memoria', path: 'memory.enabled', type: 'bool', group: 'Contexto y memoria', label: 'memoria a largo plazo' },
  { name: 'sala.mensajes', path: 'bot.roomContextMessages', type: 'int', min: 0, max: 50, group: 'Contexto y memoria', label: 'mensajes recientes de la sala que ve el modelo (0 = apagado)' },
  { name: 'sala.minutos', path: 'bot.roomContextMinutes', type: 'int', min: 0, max: 240, unit: 'min', group: 'Contexto y memoria', label: 'antigüedad máxima de esos mensajes (0 = apagado)' },
  { name: 'cache', path: 'graph.cacheEnabled', type: 'bool', group: 'Contexto y memoria', label: 'caché de fichas de AniList y canciones ya subidas' },

  // ── Espontáneo ──
  { name: 'stickers.prob', path: 'bot.stickerChance', type: 'percent', group: 'Espontáneos', label: 'probabilidad de ofrecer un sticker en una respuesta' },
  { name: 'stickers.pausa', path: 'bot.stickerCooldownMinutes', type: 'float', min: 0, max: 1440, unit: 'min', group: 'Espontáneos', label: 'pausa mínima entre stickers espontáneos' },
  { name: 'proactivo', path: 'bot.proactiveEnabled', type: 'bool', nullLabel: 'auto', group: 'Espontáneos', label: 'comentarios espontáneos (auto = encendidos si la probabilidad es > 0)' },
  { name: 'proactivo.prob', path: 'bot.proactiveChance', type: 'percent', group: 'Espontáneos', label: 'probabilidad de comentar sin que lo nombren' },
  { name: 'proactivo.pausa', path: 'bot.proactiveCooldownMinutes', type: 'float', min: 1, max: 1440, unit: 'min', group: 'Espontáneos', label: 'pausa mínima entre comentarios espontáneos' },
];

const BY_NAME = new Map(SETTINGS.map((s) => [s.name, s]));
const BY_PATH = new Map(SETTINGS.map((s) => [s.path, s]));

export function findSetting(nameOrPath: string): SettingDef | undefined {
  const key = (nameOrPath ?? '').trim().toLowerCase();
  return BY_NAME.get(key) ?? SETTINGS.find((s) => s.path.toLowerCase() === key);
}

export function settingByPath(path: string): SettingDef | undefined {
  return BY_PATH.get(path);
}

export type ParseResult = { ok: true; value: unknown } | { ok: false; error: string };

const TRUE_WORDS = new Set(['on', 'si', 'sí', 'true', '1', 'encendido', 'activado']);
const FALSE_WORDS = new Set(['off', 'no', 'false', '0', 'apagado', 'desactivado']);

/** Convierte lo que se escribió en el chat al valor que se guarda, o explica por qué no. */
export function parseSettingInput(def: SettingDef, raw: string): ParseResult {
  const text = (raw ?? '').trim().toLowerCase();
  if (!text) return { ok: false, error: 'falta el valor' };

  switch (def.type) {
    case 'bool': {
      if (TRUE_WORDS.has(text)) return { ok: true, value: true };
      if (FALSE_WORDS.has(text)) return { ok: true, value: false };
      if (def.nullLabel && text === def.nullLabel) return { ok: true, value: null };
      return { ok: false, error: `va on u off${def.nullLabel ? ` (o ${def.nullLabel})` : ''}` };
    }
    case 'enum': {
      for (const [value, words] of Object.entries(def.options ?? {})) {
        if (words.includes(text)) return { ok: true, value };
      }
      return { ok: false, error: `va ${Object.values(def.options ?? {}).map((w) => w[0]).join(' o ')}` };
    }
    case 'percent': {
      const match = /^(\d+(?:[.,]\d+)?)\s*%?$/.exec(text);
      const pct = match ? Number(match[1].replace(',', '.')) : NaN;
      if (!Number.isFinite(pct) || pct < 0 || pct > 100) return { ok: false, error: 'va un porcentaje de 0 a 100' };
      return { ok: true, value: pct / 100 };
    }
    case 'int':
    case 'float': {
      const n = Number(text.replace(',', '.'));
      if (!Number.isFinite(n) || (def.type === 'int' && !Number.isInteger(n))) {
        return { ok: false, error: def.type === 'int' ? 'va un número entero' : 'va un número' };
      }
      if ((def.min !== undefined && n < def.min) || (def.max !== undefined && n > def.max)) {
        return { ok: false, error: `va de ${def.min} a ${def.max}${def.unit ? ` ${def.unit}` : ''}` };
      }
      return { ok: true, value: n };
    }
  }
}

/** ¿Es un valor guardado válido para este ajuste? (lo que se lee de Mongo puede ser viejo o estar tocado a mano). */
export function isValidStoredValue(def: SettingDef, value: unknown): boolean {
  switch (def.type) {
    case 'bool':
      return typeof value === 'boolean' || (value === null && !!def.nullLabel);
    case 'enum':
      return typeof value === 'string' && Object.prototype.hasOwnProperty.call(def.options ?? {}, value);
    case 'percent':
      return typeof value === 'number' && value >= 0 && value <= 1;
    case 'int':
    case 'float':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (def.type === 'float' || Number.isInteger(value)) &&
        (def.min === undefined || value >= def.min) &&
        (def.max === undefined || value <= def.max)
      );
  }
}

/** El valor como se muestra en el chat. */
export function formatSettingValue(def: SettingDef, value: unknown): string {
  switch (def.type) {
    case 'bool':
      if (value === null || value === undefined) return def.nullLabel ?? 'off';
      return value ? 'on' : 'off';
    case 'enum':
      return def.options?.[String(value)]?.[0] ?? String(value);
    case 'percent':
      return `${Math.round(Number(value ?? 0) * 1000) / 10} %`;
    default:
      return `${value}${def.unit ? ` ${def.unit}` : ''}`;
  }
}
