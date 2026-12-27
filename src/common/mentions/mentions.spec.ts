import { mentionsToPlain, tagMentions } from './mentions';

const people = ['kizuna', 'Alejandro 7', 'Sol', 'Ana', 'Ana Paula', 'Aria'];
const tag = (text: string, extra = {}) =>
  tagMentions(text, { people, author: 'Alejandro 7', botName: 'Aria', bare: true, ...extra });

describe('tagMentions', () => {
  it('el caso real: nombra a otra persona en medio de la respuesta', () => {
    expect(tag('Yo mientras tanto le aclaro a kizuna: BG es Boy-Girl')).toBe(
      'Yo mientras tanto le aclaro a <@kizuna>: BG es Boy-Girl',
    );
  });

  it('completa el @nombre suelto, aunque cambie la mayúscula o tenga espacios', () => {
    expect(tag('mirá @Kizuna')).toBe('mirá <@kizuna>');
    expect(tag('mirá @alejandro 7', { author: 'kizuna' })).toBe('mirá <@Alejandro 7>');
  });

  it('etiqueta una sola vez por persona y respeta la que ya puso el modelo', () => {
    expect(tag('kizuna dijo eso, no? kizuna siempre')).toBe('<@kizuna> dijo eso, no? kizuna siempre');
    expect(tag('kizuna, <@kizuna> es tu turno')).toBe('kizuna, <@kizuna> es tu turno');
  });

  it('no etiqueta a quien se le responde ni al propio bot', () => {
    expect(tag('Alejandro 7, soy Aria')).toBe('Alejandro 7, soy Aria');
    expect(tag('jaja <@Alejandro 7> dale')).toBe('jaja Alejandro 7 dale');
  });

  it('deja las menciones a gente que no escribió hace poco', () => {
    expect(tag('mi madre es <@Isis>')).toBe('mi madre es <@Isis>');
  });

  it('prefiere el nombre más largo y no corta palabras', () => {
    expect(tag('hola Ana Paula')).toBe('hola <@Ana Paula>');
    expect(tag('Anabel y Solange')).toBe('Anabel y Solange');
  });

  it('un nombre que también es palabra común sólo cuenta escrito igual y sin artículo', () => {
    expect(tag('hace mucho sol')).toBe('hace mucho sol');
    expect(tag('salió el Sol')).toBe('salió el Sol');
    expect(tag('decile a Sol')).toBe('decile a <@Sol>');
  });

  it('no toca tokens, links, stickers, adjuntos ni código', () => {
    const text = '{{music:kizuna}} https://x.com/kizuna :kizuna: [sticker: kizuna] [code]kizuna[/code]';
    expect(tag(text)).toBe(text);
  });

  it('con bare apagado sólo completa los que llevan @', () => {
    expect(tag('le digo a kizuna', { bare: false })).toBe('le digo a kizuna');
    expect(tag('le digo a @kizuna', { bare: false })).toBe('le digo a <@kizuna>');
  });

  it('soporta nombres con caracteres de regex y texto vacío', () => {
    expect(tag('hola x(+)x!', { people: ['x(+)x'] })).toBe('hola <@x(+)x>!');
    expect(tag('')).toBe('');
  });

  it('mentionsToPlain deja el nombre legible', () => {
    expect(mentionsToPlain('le aclaro a <@Alejandro 7>')).toBe('le aclaro a @Alejandro 7');
  });
});
