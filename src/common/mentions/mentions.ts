/**
 * Menciones a terceros en lo que escribe el modelo. En el chat sólo
 * `<@nombre>` es una mención de verdad (avisa a la persona y se pinta entera,
 * aunque el nombre tenga espacios): "le aclaro a kizuna" no le avisa a nadie.
 */

export interface MentionOptions {
  /** Gente que escribió hace poco en la sala, con el nombre tal como se ve. */
  people: readonly string[];
  /** A quien se le responde: su mención ya va al principio del mensaje. */
  author?: string;
  botName?: string;
  /**
   * También convierte el nombre suelto, sin `@`. Se apaga en los recados: el
   * destinatario de una broma secreta no tiene que enterarse antes de tiempo.
   */
  bare?: boolean;
}

/** Lo que no se toca: tokens, menciones hechas, código, links, adjuntos y stickers. */
const PROTECTED_RE =
  /(\{\{[^}]*\}\}|<@[^>\n]+>|\[code\][\s\S]*?\[\/code\]|\[(?:img|image|audio|video|youtube|url|sticker)\b[^\]]*\](?:[^[]*\[\/\w+\])?|https?:\/\/\S+|:[a-zA-Z0-9_]+:)/gi;

/** "la luna", "un sol": con artículo adelante es la palabra, no la persona. */
const ARTICLE_BEFORE_RE = /(?:^|[^\p{L}])(?:el|la|los|las|un|una|unos|unas|the)\s+$/iu;

const key = (name: string) => name.trim().toLowerCase();
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Convierte en `<@nombre>` la primera vez que el texto nombra a cada persona
 * de `people`. Con `@` adelante se acepta cualquier mayúscula; el nombre
 * suelto tiene que estar escrito exactamente igual, para no etiquetar a "Sol"
 * cada vez que alguien habla del sol.
 */
export function tagMentions(text: string, opts: MentionOptions): string {
  if (!text) return text ?? '';
  const skip = new Set([opts.author, opts.botName].filter((n): n is string => !!n).map(key));
  const known = new Map<string, string>();
  for (const name of opts.people) {
    const clean = (name ?? '').trim();
    if (clean.length < 3 || !/\p{L}/u.test(clean) || /[<>\n]/.test(clean) || skip.has(key(clean))) continue;
    known.set(key(clean), clean);
  }

  // A quien se le responde ya se lo menciona al principio: repetirla sobra.
  const author = opts.author ? key(opts.author) : null;
  const out = text.replace(/<@([^>\n]+)>/g, (tag, name: string) => (key(name) === author ? name.trim() : tag));
  if (known.size === 0) return out;

  const tagged = new Set([...out.matchAll(/<@([^>\n]+)>/g)].map((m) => key(m[1])));
  // El más largo primero: "Ana Paula" antes que "Ana".
  const names = [...known.values()].sort((a, b) => b.length - a.length).map(escapeRe);
  const nameRe = new RegExp(`(?<![\\p{L}\\p{N}_@])(@?)(${names.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');

  return out
    .split(PROTECTED_RE)
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return part.replace(nameRe, (match, at: string, found: string, offset: number, whole: string) => {
        const name = known.get(key(found));
        if (!name || tagged.has(key(name))) return match;
        if (!at) {
          if (!opts.bare || found !== name) return match;
          if (ARTICLE_BEFORE_RE.test(whole.slice(0, offset))) return match;
        }
        tagged.add(key(name));
        return `<@${name}>`;
      });
    })
    .join('');
}

/** `<@nombre>` → `@nombre`, para guardar en el log (que borra todo lo que va entre `< >`). */
export function mentionsToPlain(text: string): string {
  return (text ?? '').replace(/<@([^>\n]+)>/g, '@$1');
}
