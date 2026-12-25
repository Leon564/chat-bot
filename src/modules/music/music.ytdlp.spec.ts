import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConfigService } from '@nestjs/config';
import YTDlpWrap from 'yt-dlp-wrap';
import { MusicService } from './music.service';
import { GraphCacheService } from '../graph/graph-cache.service';
import { GraphService } from '../graph/graph.service';
import { UploadChainService } from './upload-chain.service';

/** Qué contesta cada ejecución: `null` = sale bien; un texto = falla con ese error. */
type Run = (binary: string, args: string[]) => string | null;
let run: Run;
const calls: { binary: string; args: string[] }[] = [];

jest.mock('yt-dlp-wrap', () => {
  const ctor: any = jest.fn().mockImplementation(() => {
    let binary = 'yt-dlp';
    return {
      setBinaryPath: (p: string) => (binary = p),
      getBinaryPath: () => binary,
      exec: (args: string[]) => {
        calls.push({ binary, args });
        const emitter = new EventEmitter();
        const error = run(binary, args);
        setImmediate(() => (error ? emitter.emit('error', new Error(error)) : emitter.emit('close', 0)));
        return emitter;
      },
    };
  });
  ctor.downloadFromGithub = jest.fn();
  return { __esModule: true, default: ctor };
});

type Internals = {
  ytdlpAvailable: boolean;
  ytdlpChecking: Promise<void> | null;
  downloadAudioWithYtDlp(url: string, out: string): Promise<void>;
  transcodeToMp3(input: string, output: string): Promise<void>;
};

describe('MusicService — yt-dlp', () => {
  const download = (YTDlpWrap as unknown as { downloadFromGithub: jest.Mock }).downloadFromGithub;
  let cwd: string;
  let local: string;

  const build = async (ytdlpPath?: string) => {
    const config = { get: (k: string) => (k === 'music.ytdlpPath' ? ytdlpPath : undefined) };
    const service = new MusicService(
      config as unknown as ConfigService,
      {} as GraphCacheService,
      {} as GraphService,
      {} as UploadChainService,
    ) as unknown as Internals;
    await service.ytdlpChecking;
    return service;
  };

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ytdlp-'));
    jest.spyOn(process, 'cwd').mockReturnValue(cwd);
    local = path.join(cwd, 'bin', process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp');
    calls.length = 0;
    download.mockReset().mockImplementation(async (file: string) => fs.writeFileSync(file, 'x'));
    // Como en el servidor: no hay yt-dlp en el PATH.
    run = (binary) => (binary === 'yt-dlp' ? 'spawn yt-dlp ENOENT' : null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it('sin yt-dlp en el sistema lo baja a bin/ y usa ESE archivo', async () => {
    const service = await build();
    expect(download).toHaveBeenCalledWith(local);
    expect(calls.at(-1)).toEqual({ binary: local, args: ['--version'] });
    expect(service.ytdlpAvailable).toBe(true);
  });

  it('si ya lo había bajado no lo baja de nuevo', async () => {
    fs.mkdirSync(path.dirname(local));
    fs.writeFileSync(local, 'x');
    const service = await build();
    expect(download).not.toHaveBeenCalled();
    expect(service.ytdlpAvailable).toBe(true);
  });

  it('usa el del sistema si está', async () => {
    run = () => null;
    const service = await build();
    expect(calls).toEqual([{ binary: 'yt-dlp', args: ['--version'] }]);
    expect(service.ytdlpAvailable).toBe(true);
  });

  it('un YTDLP_PATH que no sirve no se reemplaza en silencio', async () => {
    const service = await build(path.join(cwd, 'no-existe'));
    expect(download).not.toHaveBeenCalled();
    expect(service.ytdlpAvailable).toBe(false);
  });

  describe('descarga', () => {
    const out = () => path.join(cwd, 'cancion.mp3');
    const raw = () => path.join(cwd, 'cancion.raw');
    const buildReady = async () => {
      const service = await build();
      calls.length = 0;
      const transcode = jest
        .spyOn(service, 'transcodeToMp3')
        .mockImplementation(async (_i, output) => fs.writeFileSync(output, 'mp3'));
      return { service, transcode };
    };

    it('yt-dlp sólo descarga; la conversión va aparte, fuera de su tope de tiempo', async () => {
      const { service, transcode } = await buildReady();
      run = () => (fs.writeFileSync(raw(), 'webm'), null);
      await service.downloadAudioWithYtDlp('https://youtu.be/x', out());
      expect(calls[0].args).not.toContain('--extract-audio');
      expect(transcode).toHaveBeenCalledWith(raw(), out());
      expect(fs.existsSync(out())).toBe(true);
      expect(fs.existsSync(raw())).toBe(false);
    });

    it('le pasa el ffmpeg empaquetado y Node', async () => {
      const { service } = await buildReady();
      run = () => (fs.writeFileSync(raw(), 'webm'), null);
      await service.downloadAudioWithYtDlp('https://youtu.be/x', out());
      const { args } = calls.at(-1)!;
      expect(fs.existsSync(args[args.indexOf('--ffmpeg-location') + 1])).toBe(true);
      expect(args[args.indexOf('--js-runtimes') + 1]).toBe(`node:${process.execPath}`);
    });

    it('reintenta una vez un 403', async () => {
      const { service } = await buildReady();
      run = () => {
        if (calls.length === 1) return 'ERROR: unable to download video data: HTTP Error 403: Forbidden';
        fs.writeFileSync(raw(), 'webm');
        return null;
      };
      await service.downloadAudioWithYtDlp('https://youtu.be/x', out());
      expect(calls).toHaveLength(2);
    });

    it('otro error no se reintenta y no deja archivos a medias', async () => {
      const { service } = await buildReady();
      run = () => (fs.writeFileSync(path.join(cwd, 'cancion.webm.part'), 'x'), 'Video unavailable');
      await expect(service.downloadAudioWithYtDlp('https://youtu.be/x', out())).rejects.toThrow('Video unavailable');
      expect(calls).toHaveLength(1);
      expect(fs.existsSync(path.join(cwd, 'cancion.webm.part'))).toBe(false);
    });
  });
});
