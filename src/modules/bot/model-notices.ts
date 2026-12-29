/** Pausa mínima entre dos avisos iguales (por conversación o por persona). */
export const NOTICE_COOLDOWN_MS = 5 * 60_000;

/** Mensaje que espera al modelo. */
export interface PendingReply {
  /** Pasó el plazo del aviso de lentitud sin que llegara la respuesta. */
  readonly slow: boolean;
  /** Hay que llamarla siempre al terminar, bien o mal. */
  done(): void;
}

interface RoomState {
  /** Pendientes que ya pasaron el plazo y siguen esperando. */
  slow: Set<object>;
  slowNoticeAt: number;
  failureNoticeAt: number;
}

/**
 * Cuándo avisar que el modelo está lento o caído, sin llenar el chat:
 *  - lentitud: UN aviso general por conversación. Mientras quede algún
 *    pendiente lento, los nuevos no generan otro, y si la lentitud va y viene
 *    no se repite antes de `NOTICE_COOLDOWN_MS`;
 *  - pendientes que nunca se contestaron: también uno por conversación;
 *  - fallo directo: uno por persona.
 *
 * Sólo decide; el texto y el envío son de `BotService`. En memoria: supone un
 * solo proceso, como el resto del estado del bot.
 */
export class ModelNotices {
  private readonly rooms = new Map<string, RoomState>();
  private readonly userNoticeAt = new Map<string, number>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  start(room: string, slowMs: number, announce: () => void): PendingReply {
    const state = this.room(room);
    const pending = { slow: false, done: () => {} };
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      pending.slow = true;
      const covered = state.slow.size > 0 || Date.now() - state.slowNoticeAt < NOTICE_COOLDOWN_MS;
      state.slow.add(pending);
      if (covered) return;
      state.slowNoticeAt = Date.now();
      announce();
    }, slowMs);
    this.timers.add(timer);
    pending.done = () => {
      clearTimeout(timer);
      this.timers.delete(timer);
      state.slow.delete(pending);
    };
    return pending;
  }

  /** `true` si toca avisar que los pendientes de esa conversación quedaron sin respuesta. */
  claimRoomFailure(room: string): boolean {
    const state = this.room(room);
    if (Date.now() - state.failureNoticeAt < NOTICE_COOLDOWN_MS) return false;
    state.failureNoticeAt = Date.now();
    return true;
  }

  /** `true` si toca avisarle a esa persona de un fallo directo. */
  claimUserFailure(username: string): boolean {
    const now = Date.now();
    for (const [key, at] of this.userNoticeAt) {
      if (now - at >= NOTICE_COOLDOWN_MS) this.userNoticeAt.delete(key);
    }
    const key = username.trim().toLowerCase();
    if (this.userNoticeAt.has(key)) return false;
    this.userNoticeAt.set(key, now);
    return true;
  }

  /** Al apagar: ningún aviso pendiente puede salir después. */
  clear(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private room(key: string): RoomState {
    let state = this.rooms.get(key);
    if (!state) {
      state = { slow: new Set(), slowNoticeAt: -Infinity, failureNoticeAt: -Infinity };
      this.rooms.set(key, state);
    }
    return state;
  }
}
