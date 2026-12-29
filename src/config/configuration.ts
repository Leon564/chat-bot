/**
 * `parseInt` de un entero de `.env` con fallback seguro cuando el valor no es
 * numérico. Existe porque `parseInt('abc', 10)` da `NaN`, y `NaN ?? default`
 * NO cae al default (`NaN` no es nullish) — un operador editando el `.env` a
 * mano y tipeando mal `RATE_LIMIT_PER_HOUR` apagaba el guard de costo por
 * completo y en silencio: `NaN <= 0` es `false` (no toma la rama de
 * "desactivado") y `fresh.length >= NaN` es `false` SIEMPRE, así que nadie se
 * limitaba nunca, sin un solo log de aviso.
 */
function parseIntEnv(raw: string | undefined, fallback: number): number {
  const parsed = parseInt(raw ?? '', 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Igual que `parseIntEnv` pero para decimales (p. ej. una probabilidad). */
function parseFloatEnv(raw: string | undefined, fallback: number): number {
  const parsed = parseFloat(raw ?? '');
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** Plazo en ms con piso de 500: un 0 cancelaría todo al instante. */
const deadlineEnv = (value: string | undefined, fallback: number): number =>
  Math.max(500, parseIntEnv(value, fallback));

export default () => ({
  // Sin `port`: el bot arranca con `createApplicationContext` y no expone HTTP.

  // OpenAI Configuration
  openai: {
    apiKey: process.env.OPENAI_API_KEY,
    // Defaults = lo que usa el proyecto (DeepSeek). Antes eran OpenAI con
    // `gpt-3.5-turbo`, un modelo obsoleto.
    baseURL: process.env.OPENAI_BASE_URL || 'https://api.deepseek.com',
    model: process.env.OPENAI_MODEL || 'deepseek-flash',
    // Reintentos cortos (0,5 s) ante red, 429 o 5xx en la charla, el resumen y
    // las traducciones. Las frases sueltas no reintentan: tienen texto fijo.
    maxRetries: Math.max(0, parseIntEnv(process.env.OPENAI_MAX_RETRIES, 1)),
    // Plazo TOTAL de cada tipo de llamada, en ms (ver chat/model-call.ts). Al
    // vencer se cancela la petición y sale el texto de respaldo.
    deadlines: {
      // Charla: a los 20 s un aviso general (la petición sigue viva) y a los
      // 5 min se abandona.
      chatNotice: deadlineEnv(process.env.MODEL_CHAT_NOTICE_MS, 20_000),
      chat: deadlineEnv(process.env.MODEL_CHAT_DEADLINE_MS, 5 * 60_000),
      // Frase que acompaña una canción/video ya listos, o el aviso de fallo.
      musicLine: deadlineEnv(process.env.MODEL_MUSIC_LINE_MS, 4000),
      searchingLine: deadlineEnv(process.env.MODEL_SEARCHING_LINE_MS, 1500),
      // Recados, seguimientos de la memoria y !quesabes.
      shortLine: deadlineEnv(process.env.MODEL_SHORT_LINE_MS, 6000),
      translate: deadlineEnv(process.env.MODEL_TRANSLATE_MS, 15_000),
      summary: deadlineEnv(process.env.MODEL_SUMMARY_MS, 45_000),
      // Comentario espontáneo: más tarde ya no viene a cuento.
      proactive: deadlineEnv(process.env.MODEL_PROACTIVE_MS, 20_000),
    },
  },

  // Bot Configuration
  bot: {
    responseDelay: parseInt(process.env.RESPONSE_DELAY || '1000', 10),
    maxLengthResponse: parseInt(process.env.MAX_LENGTH_RESPONSE || '2000', 10),
    // Tope de TOKENS de la respuesta del modelo (`max_tokens`). Antes se usaba
    // MAX_LENGTH_RESPONSE, que son CARACTERES: 2000 "caracteres" pasados como
    // tokens permitían ~8000 caracteres. ~800 tokens ≈ 2500-3000 caracteres en
    // español, de sobra para el largo que se le pide en el prompt.
    maxCompletionTokens: Math.max(50, parseIntEnv(process.env.MAX_COMPLETION_TOKENS, 800)),
    useMemory: process.env.USE_MEMORY === 'true',
    // Optional hex color (without #) used to prefix bot messages, e.g. TEXT_COLOR=ff00aa
    textColor: process.env.TEXT_COLOR || '',
    // Personalidad del bot. 'default' = asistente educado.
    // 'unfiltered' = tono crudo, permite groserías e insultos jocosos.
    // Pensado para correr una segunda instancia del bot con su propia API key
    // en una dinámica con participantes adultos conscientes. Mantiene
    // guardrails irrompibles (sin hate speech a grupos, amenazas, menores,
    // doxxing — ver chat.service.ts).
    personality: (process.env.BOT_PERSONALITY === 'unfiltered' ? 'unfiltered' : 'default') as 'default' | 'unfiltered',
    // Tope de llamadas al modelo por usuario y por hora (ventana móvil,
    // ver RateLimitService). No limita los fast-paths deterministas
    // (música, video, usuarios online) ni los comandos !personality/
    // !quesabes/!olvida — ninguno de esos cuesta tokens. RATE_LIMIT_PER_HOUR
    // es el tope de los INVITADOS (o sin rol); RATE_LIMIT_PER_HOUR=0 lo
    // desactiva — interruptor de emergencia sin tocar código.
    rateLimitPerHour: parseIntEnv(process.env.RATE_LIMIT_PER_HOUR, 20),
    // Tope aparte para registrados (user): N llamadas por ventana móvil
    // de M minutos. RATE_LIMIT_REGISTERED=0 los deja sin límite.
    // mod/admin/superAdmin nunca se limitan.
    rateLimitRegistered: parseIntEnv(process.env.RATE_LIMIT_REGISTERED, 100),
    rateLimitRegisteredWindowMinutes: parseIntEnv(
      process.env.RATE_LIMIT_REGISTERED_WINDOW_MINUTES,
      15,
    ),
    // Contexto de la sala: los últimos N mensajes de los últimos M minutos
    // (aunque no le hablen al bot) van al modelo como contexto en cada
    // respuesta. 0 en cualquiera de los dos lo apaga.
    roomContextMessages: Math.max(0, parseIntEnv(process.env.ROOM_CONTEXT_MESSAGES, 20)),
    roomContextMinutes: Math.max(0, parseIntEnv(process.env.ROOM_CONTEXT_MINUTES, 15)),
    // Comentarios espontáneos (sin que lo nombren): probabilidad por mensaje
    // (0..1, 0 apaga) y pausa mínima global entre intentos. Ver ProactiveService.
    proactiveChance: Math.min(1, Math.max(0, parseFloatEnv(process.env.PROACTIVE_CHANCE, 0.06))),
    proactiveCooldownMinutes: Math.max(1, parseFloatEnv(process.env.PROACTIVE_COOLDOWN_MINUTES, 15)),
    // Encendido/apagado explícito de los espontáneos (`!proactivo on|off`). `null`
    // = automático: encendidos si la probabilidad es > 0. No tiene variable de
    // .env: sólo se cambia por comando y queda en `bot_settings`.
    proactiveEnabled: null as boolean | null,
    // Contexto cruzado entre usuarios. Apagado por defecto: es opt-in.
    // Enciende dos capacidades — que el bot lea del grafo de OTROS usuarios
    // mencionados y que acepte hechos sobre terceros. Los recados ya NO
    // dependen de este flag (sólo de USE_MEMORY). Se puede mover en caliente con !contextocruzado (admin), sin
    // reiniciar — mismo rol de interruptor de emergencia que CACHE_ENABLED.
    crossUserContext: process.env.CROSS_USER_CONTEXT === 'true',
    // Historial de conversación común a toda la sala en vez de uno por usuario.
    // Independiente de crossUserContext (que trata del grafo). Se puede mover
    // en caliente con !sharedcontext (admin), sin reiniciar.
    // Encendido por defecto: el bot charla con la sala como uno más. Sólo el
    // literal 'false' lo apaga.
    sharedContext: process.env.SHARED_CONTEXT?.trim().toLowerCase() !== 'false',
    // Stickers espontáneos: probabilidad (0..1) de ofrecerle al modelo mandar
    // un sticker en una respuesta normal. 0 apaga los espontáneos; un pedido
    // explícito ("mandame un sticker") se atiende igual. Ver StickerGateService.
    stickerChance: Math.min(1, Math.max(0, parseFloatEnv(process.env.STICKER_CHANCE, 0.35))),
    // Minutos mínimos entre dos stickers espontáneos, en todo el chat.
    stickerCooldownMinutes: Math.max(0, parseFloatEnv(process.env.STICKER_COOLDOWN_MINUTES, 2)),
    // Precio del modelo en USD por millón de tokens, sólo para estimar el costo
    // en `!uso`. En 0 (default) `!uso` muestra tokens sin costo.
    llmPriceInputPerM: Math.max(0, parseFloatEnv(process.env.LLM_PRICE_INPUT_PER_M, 0)),
    llmPriceOutputPerM: Math.max(0, parseFloatEnv(process.env.LLM_PRICE_OUTPUT_PER_M, 0)),
    // Precio de la entrada que el proveedor sirve desde su caché (DeepSeek la
    // cobra ~50 veces menos). Vacío = se cobra como entrada normal.
    llmPriceCachedInputPerM: process.env.LLM_PRICE_CACHED_INPUT_PER_M
      ? Math.max(0, parseFloatEnv(process.env.LLM_PRICE_CACHED_INPUT_PER_M, 0))
      : null,
  },

  // Music Configuration
  music: {
    uploadService: process.env.UPLOAD_SERVICE || 'catbox',
    litterboxExpiry: process.env.LITTERBOX_EXPIRY || '1h',
    youtubeCookiesPath: process.env.YOUTUBE_COOKIES_PATH,
    // Vacío = el del sistema (PATH) o, si no hay, el que el bot baja a bin/.
    ytdlpPath: process.env.YTDLP_PATH?.trim() || undefined,
    maxDurationMinutes: parseInt(process.env.MAX_SONG_DURATION || '8', 10),
    // Cupo de canciones/videos por hora (ventana móvil, ver MusicQuotaService).
    // MUSIC_PER_HOUR = invitados (o sin rol); MUSIC_PER_HOUR_REGISTERED = user.
    // mod/admin/superAdmin sin cupo. 0 desactiva el cupo de ese grupo.
    perHour: Math.max(0, parseIntEnv(process.env.MUSIC_PER_HOUR, 5)),
    perHourRegistered: Math.max(0, parseIntEnv(process.env.MUSIC_PER_HOUR_REGISTERED, 20)),
    // Pedidos en camino a la vez: por persona y en todo el chat. 0 = sin tope.
    maxPendingPerUser: Math.max(0, parseIntEnv(process.env.MUSIC_MAX_PENDING_PER_USER, 2)),
    maxPendingGlobal: Math.max(0, parseIntEnv(process.env.MUSIC_MAX_PENDING_GLOBAL, 8)),
    // FileGarden uploader (https://filegarden.com). Optional; when both vars
    // are set, FileGarden is used as a last-ditch fallback after the regular
    // catbox/litterbox/nullpointer chain — and can be selected as the primary
    // via UPLOAD_SERVICE=filegarden. Auth cookie is harvested from the
    // browser session ("auth=..." cookie on filegarden.com).
    filegardenUserId: process.env.FILEGARDEN_USER_ID || '',
    filegardenAuthCookie: process.env.FILEGARDEN_AUTH_COOKIE || '',
    // Public share ID used in the file.garden CDN URL — distinct from the
    // user ID that goes into the private API endpoint. Visit any of your
    // public file URLs (file.garden/<this-id>/file.ext) to find it.
    // Falls back to FILEGARDEN_USER_ID when not set (some accounts share the
    // same value for both — see the Reddit ShareX tutorial).
    filegardenPublicId: process.env.FILEGARDEN_PUBLIC_ID || '',
    // X02 (https://x02.me). Optional; when set, X02 is the SECOND option of
    // every upload chain (right after the configured primary). Its API only
    // accepts uploads from outside x02.me with a key — get it from the X02
    // dashboard. Empty = X02 is skipped.
    x02ApiKey: process.env.X02_API_KEY || '',
  },

  // Video Configuration — !video command, disabled by default because uploads
  // are heavier than audio. MAX_VIDEO_DURATION caps duration to keep file
  // size manageable for catbox/litterbox.
  video: {
    enabled: process.env.VIDEO_ENABLED === 'true',
    // 'youtube' (default): manda [youtube]ID[/youtube] sin descargar ni subir
    // nada. 'upload': el camino viejo (descarga + FileGarden/catbox), que
    // gasta espacio. Se mueve en caliente con !videos youtube|subir.
    mode: process.env.VIDEO_MODE === 'upload' ? 'upload' : 'youtube',
    maxDurationMinutes: parseInt(process.env.MAX_VIDEO_DURATION || '5', 10),
  },

  // Chat app connection
  chat: {
    apiUrl: process.env.CHAT_API_URL || 'http://localhost:3001',
    apiKey: process.env.CHAT_API_KEY || '',
  },

  // MongoDB connection — shared with the backend, but the bot uses bot_*
  // collection names to keep its data separate.
  database: {
    uri: process.env.MONGODB_URI || '',
  },

  // Graph cache (Fase 4a) — fichas de AniList y pistas ya subidas servidas
  // desde el grafo en vez de re-procesarse. CACHE_ENABLED=false apaga el
  // camino de lectura por completo (GraphCacheService.findWork/findTrack
  // devuelven null sin consultar Mongo), forzando siempre el pipeline
  // normal — pensado como interruptor de emergencia sin necesitar rollback.
  // Las escrituras (saveTranslation/invalidateTrack/ingest*) no se gatean:
  // persistir no hace daño aunque la lectura del caché esté apagada.
  graph: {
    cacheEnabled: process.env.CACHE_ENABLED !== 'false',
  },

  // Memoria a largo plazo (docs/superpowers/specs/2026-11-22-memoria-largo-plazo-design.md).
  // Nace apagada; !memoria on|off la mueve en caliente. Los umbrales se fijan
  // con `npm run calibrate:memory` antes de encenderla.
  memory: {
    enabled: process.env.MEMORY_ENABLED === 'true',
    embeddings: {
      baseUrl: process.env.EMBEDDINGS_BASE_URL || 'https://api.openai.com/v1',
      model: process.env.EMBEDDINGS_MODEL || 'text-embedding-3-small',
      apiKey: process.env.EMBEDDINGS_API_KEY || '',
      localModel: process.env.EMBEDDINGS_LOCAL_MODEL || 'Xenova/multilingual-e5-small',
      thresholdExternal: parseFloatEnv(process.env.EMBEDDINGS_THRESHOLD_EXTERNAL, 0.53),
      thresholdLocal: parseFloatEnv(process.env.EMBEDDINGS_THRESHOLD_LOCAL, 0.86),
    },
  },
});