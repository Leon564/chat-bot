import { ModelNotices, NOTICE_COOLDOWN_MS } from './model-notices';

describe('ModelNotices', () => {
  let notices: ModelNotices;
  let announced: string[];

  beforeEach(() => {
    jest.useFakeTimers();
    notices = new ModelNotices();
    announced = [];
  });
  afterEach(() => {
    notices.clear();
    jest.useRealTimers();
  });

  const start = (room = 'sala') => notices.start(room, 20_000, () => announced.push(room));

  it('quien contesta antes del plazo no genera aviso', () => {
    const a = start();
    jest.advanceTimersByTime(19_999);
    expect(a.slow).toBe(false);
    a.done();
    jest.advanceTimersByTime(60_000);
    expect(announced).toEqual([]);
  });

  it('varios pendientes lentos: un solo aviso, y todos quedan marcados como lentos', () => {
    const a = start();
    jest.advanceTimersByTime(5000);
    const b = start();
    const c = start();
    jest.advanceTimersByTime(20_000);
    expect(announced).toEqual(['sala']);
    expect([a.slow, b.slow, c.slow]).toEqual([true, true, true]);
  });

  it('mientras siga un pendiente ya avisado no se repite, ni siquiera pasados los 5 minutos', () => {
    start();
    jest.advanceTimersByTime(NOTICE_COOLDOWN_MS + 30_000);
    start();
    jest.advanceTimersByTime(20_000);
    expect(announced).toHaveLength(1);
  });

  it('si la lentitud va y viene, como mucho uno cada 5 minutos', () => {
    const a = start();
    jest.advanceTimersByTime(20_000);
    a.done();
    const b = start();
    jest.advanceTimersByTime(20_000);
    b.done();
    expect(announced).toHaveLength(1);

    jest.advanceTimersByTime(NOTICE_COOLDOWN_MS);
    start();
    jest.advanceTimersByTime(20_000);
    expect(announced).toHaveLength(2);
  });

  it('cada conversación lleva su propia cuenta', () => {
    start('sala');
    start('privado:nico');
    jest.advanceTimersByTime(20_000);
    expect(announced).toEqual(['sala', 'privado:nico']);
    expect(notices.claimRoomFailure('sala')).toBe(true);
    expect(notices.claimRoomFailure('privado:nico')).toBe(true);
  });

  it('corte final: uno por conversación cada 5 minutos', () => {
    expect(notices.claimRoomFailure('sala')).toBe(true);
    expect(notices.claimRoomFailure('sala')).toBe(false);
    jest.advanceTimersByTime(NOTICE_COOLDOWN_MS);
    expect(notices.claimRoomFailure('sala')).toBe(true);
  });

  it('fallo directo: uno por persona cada 5 minutos, sin distinguir mayúsculas', () => {
    expect(notices.claimUserFailure('Nico')).toBe(true);
    expect(notices.claimUserFailure(' nico')).toBe(false);
    expect(notices.claimUserFailure('Lyna')).toBe(true);
    jest.advanceTimersByTime(NOTICE_COOLDOWN_MS);
    expect(notices.claimUserFailure('nico')).toBe(true);
  });
});
