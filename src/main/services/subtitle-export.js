'use strict';

// Saves edited subtitles and exports them: burned into the video, as a subtitle track, or as a subtitle file.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { randomUUID } = require('crypto');
const { cuesToSrt } = require('./word-cues');

// extension, and for videos how each part is encoded. 'copy' keeps the picture and sound as they are.
const FORMATS = {
  burn: {
    'mp4-h264': { ext: 'mp4', video: 'h264' },
    'mp4-h265': { ext: 'mp4', video: 'h265' },
    'mkv-h264': { ext: 'mkv', video: 'h264' },
    webm: { ext: 'webm', video: 'vp9' },
  },
  track: {
    mkv: { ext: 'mkv', subtitle: 'srt' },
    mp4: { ext: 'mp4', subtitle: 'mov_text' },
  },
  file: { srt: { ext: 'srt' }, vtt: { ext: 'vtt' }, ass: { ext: 'ass' } },
};

const NVENC = (codec) => ['-c:v', codec, '-preset', 'p5', '-rc', 'vbr', '-b:v', '0', '-pix_fmt', 'yuv420p'];
const AMF = (codec) => ['-c:v', codec, '-quality', 'quality', '-rc', 'cqp', '-pix_fmt', 'nv12'];
const QSV = (codec) => ['-c:v', codec, '-preset', 'medium', '-pix_fmt', 'nv12'];
const MEDIA_FOUNDATION = (codec) => ['-c:v', codec, '-rate_control', 'quality', '-quality', '60', '-pix_fmt', 'nv12'];
// Tried in order (NVIDIA, AMD, Intel, then Windows' own or software): an encoder this PC cannot use fails before the
// first frame and the next one is tried. libopenh264 with rc_mode off encodes at a constant quality.
const ENCODERS = {
  h264: [
    [...NVENC('h264_nvenc'), '-cq', '21'],
    [...AMF('h264_amf'), '-qp_i', '26', '-qp_p', '26'],
    [...QSV('h264_qsv'), '-global_quality', '21'],
    MEDIA_FOUNDATION('h264_mf'),
    ['-c:v', 'libopenh264', '-rc_mode', 'off', '-profile:v', 'high', '-pix_fmt', 'yuv420p'],
  ],
  h265: [
    [...NVENC('hevc_nvenc'), '-cq', '24', '-tag:v', 'hvc1'],
    [...AMF('hevc_amf'), '-qp_i', '28', '-qp_p', '28', '-tag:v', 'hvc1'],
    [...QSV('hevc_qsv'), '-global_quality', '24', '-tag:v', 'hvc1'],
    // libkvazaar crashes in the Windows build. It takes only sizes that are a multiple of 8.
    process.platform === 'win32'
      ? [...MEDIA_FOUNDATION('hevc_mf'), '-hw_encoding', '1', '-tag:v', 'hvc1']
      : [
          ...['-c:v', 'libkvazaar', '-kvazaar-params', 'preset=veryfast,qp=22', '-pix_fmt', 'yuv420p'],
          ...['-tag:v', 'hvc1'],
        ],
  ],
  vp9: [
    [
      ...['-c:v', 'libvpx-vp9', '-crf', '31', '-b:v', '0', '-row-mt', '1', '-cpu-used', '4'],
      ...['-pix_fmt', 'yuv420p'],
    ],
  ],
};

// Subtitle tracks need the three-letter code: MP4 knows no other.
const LANGUAGE_CODES = {
  ...{ ko: 'kor', en: 'eng', ja: 'jpn', zh: 'zho', es: 'spa', fr: 'fra', de: 'deu', it: 'ita', pt: 'por', ru: 'rus' },
  ...{ hu: 'hun', ar: 'ara', pl: 'pol', tr: 'tur', fa: 'fas', uk: 'ukr', vi: 'vie', nl: 'nld', el: 'ell' },
};

// The font has Hangul and Latin letters; other scripts come from the system's other fonts.
const SUBTITLE_FONT = { win32: 'Malgun Gothic', darwin: 'Apple SD Gothic Neo' }[process.platform] || 'Noto Sans CJK KR';

const DEFAULT_STYLE = { size: 5.5, color: '#ffffff', edge: 'outline', bold: false, top: false, margin: 5 };

function cleanStyle(style = {}) {
  const number = (value, min, max, fallback) =>
    Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  return {
    size: number(style.size, 2, 15, DEFAULT_STYLE.size),
    color: /^#[0-9a-f]{6}$/i.test(style.color) ? style.color : DEFAULT_STYLE.color,
    edge: ['outline', 'box', 'none'].includes(style.edge) ? style.edge : DEFAULT_STYLE.edge,
    bold: style.bold === true,
    top: style.top === true,
    margin: number(style.margin, 0, 45, DEFAULT_STYLE.margin),
  };
}

// Times in seconds. A blank line would end the cue in the file, and a cue without text is not written.
function cleanCues(cues) {
  if (!Array.isArray(cues)) throw new Error('Invalid subtitles');
  return cues
    .filter((cue) => Number.isFinite(cue?.start) && Number.isFinite(cue?.end) && typeof cue.text === 'string')
    .map((cue) => ({
      start: Math.max(0, cue.start),
      end: Math.max(cue.start, cue.end),
      text: cue.text
        .replace(/\r\n?/g, '\n')
        .replace(/\n\s*\n/g, '\n')
        .trim(),
    }))
    .filter((cue) => cue.text)
    .sort((a, b) => a.start - b.start);
}

const toSrt = (cues) => cuesToSrt(cues.map((cue) => ({ ...cue, start: cue.start * 1000, end: cue.end * 1000 })));

// WebVTT is SRT with a header, dots in the times, and & and < written as entities (the i, b and u tags stay).
function toVtt(cues) {
  const escaped = cues.map((cue) => ({
    ...cue,
    text: cue.text.replace(/&/g, '&amp;').replace(/<(?!\/?[ibu]>)/gi, '&lt;'),
  }));
  const times = /^(\d+:\d\d:\d\d),(\d{3} --> \d+:\d\d:\d\d),(\d{3})$/gm;
  return `WEBVTT\n\n${toSrt(escaped).replace(times, '$1.$2.$3')}`;
}

function assText(text) {
  return (
    text
      // A backslash or brace in the text is not a command; a word joiner after the backslash keeps it apart.
      // The position tag {\an8} that subtitle files use is kept.
      .replace(/\{(\\an[1-9])\}|\\|\{/g, (match, position) => (position ? match : match === '{' ? '\\{' : '\\\u2060'))
      .replace(/<(\/?)([ibu])>/gi, (_match, close, tag) => `{\\${tag.toLowerCase()}${close ? 0 : 1}}`)
      .replace(/<\/?font[^>]*>/gi, '')
      .replace(/\n/g, '\\N')
  );
}

function assTime(seconds) {
  const cs = Math.round(seconds * 100);
  const pad = (n) => String(n).padStart(2, '0');
  return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
}

// Sizes are percentages of the picture's shorter side, so a portrait video does not get huge letters. The editor's
// preview (features/editor.js) follows the same numbers.
function toAss(cues, style, { width = 1920, height = 1080 } = {}) {
  const s = cleanStyle(style);
  const unit = (Math.min(width, height) / height) * 10.8; // 1 % of the shorter side on a 1080-line canvas
  const round = (value) => Math.round(value * 100) / 100;
  const color = `&H00${s.color.slice(5, 7)}${s.color.slice(3, 5)}${s.color.slice(1, 3)}`.toUpperCase();
  const size = s.size * unit;
  // BorderStyle 4 (libass) is one box behind all the lines; its Shadow value is the space around the text.
  const edge = { outline: [1, size * 0.06, 0], box: [4, 0, size * 0.2], none: [1, 0, 0] }[s.edge].map(round);
  const playResX = Math.round((1080 * width) / height);
  const side = Math.round(playResX * 0.05);
  const fields = [
    ...['Default', SUBTITLE_FONT, round(size), color, color, '&H00000000', '&H50000000', s.bold ? -1 : 0],
    ...[0, 0, 0, 100, 100, 0, 0, ...edge, s.top ? 8 : 2, side, side, Math.round(s.margin * 10.8), 1],
  ];
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${playResX}
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: ${fields.join(',')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${cues.map((cue) => `Dialogue: 0,${assTime(cue.start)},${assTime(cue.end)},Default,,0,0,0,,${assText(cue.text)}\n`).join('')}`;
}

// What ffmpeg prints about its input (run without an output it ends with exit code 1).
function parseProbe(text) {
  const time = /^\s*Duration: (\d+):(\d{2}):(\d{2}(?:\.\d+)?)/m.exec(text);
  const lines = text.split('\n').filter((line) => /^\s*Stream #/.test(line));
  const video = lines.find((line) => / Video: /.test(line) && !/attached pic/.test(line));
  const size = /, (\d{2,5})x(\d{2,5})/.exec(video || '');
  let [width, height] = size ? [Number(size[1]), Number(size[2])] : [0, 0];
  // A phone's portrait video is stored lying down; ffmpeg turns it before the subtitles are drawn.
  const turn = /rotation of (-?\d+)/.exec(text);
  if (turn && Math.abs(Math.round(Number(turn[1]) / 90)) % 2) [width, height] = [height, width];
  return {
    duration: time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0,
    hasVideo: !!size,
    width,
    height,
    fps: Number(/, (\d+(?:\.\d+)?) fps/.exec(video || '')?.[1]) || 0,
    hdr: /smpte2084|arib-std-b67/.test(video || ''),
    colorTagged: /\b(?:bt\d|smpte\d|fcc)/.test(video || ''),
    audio: / Audio: (\w+)/.exec(lines.find((line) => / Audio: /.test(line)) || '')?.[1] || '',
  };
}

function probeMedia(ffmpeg, filePath) {
  return new Promise((resolve) => {
    let text = '';
    const child = spawn(ffmpeg, ['-hide_banner', '-i', filePath], { windowsHide: true });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30_000);
    const done = () => {
      clearTimeout(timer);
      resolve(parseProbe(text));
    };
    child.stderr.on('data', (data) => (text = (text + data).slice(-50_000)));
    child.on('error', done);
    child.on('close', done);
  });
}

// The loudest sample of every 1/50 second (0 to 255) of the first sound track, for the editor's timeline. One at a time:
// opening another file stops the one before. null: no sound, or not readable.
let waveChild = null;
function readWaveform(ffmpeg, filePath) {
  waveChild?.kill('SIGKILL');
  return new Promise((resolve) => {
    // first_pts=0: sound that starts after the picture keeps its place.
    const args = ['-v', 'error', '-nostdin', '-i', filePath, '-map', '0:a:0', '-af', 'aresample=8000:first_pts=0'];
    const child = spawn(ffmpeg, [...args, '-ac', '1', '-f', 's16le', 'pipe:1'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    waveChild = child;
    const peaks = [];
    let peak = 0;
    let count = 0;
    let rest = Buffer.alloc(0);
    child.stdout.on('data', (data) => {
      const bytes = rest.length ? Buffer.concat([rest, data]) : data;
      const even = bytes.length - (bytes.length % 2);
      for (let i = 0; i < even; i += 2) {
        peak = Math.max(peak, Math.abs(bytes.readInt16LE(i)));
        if (++count < 160) continue;
        peaks.push(Math.min(255, peak >> 7));
        peak = count = 0;
      }
      rest = bytes.subarray(even);
    });
    child.on('error', () => resolve(null));
    child.on('close', (code) => {
      if (waveChild === child) waveChild = null;
      resolve(code === 0 && peaks.length ? Uint8Array.from(peaks) : null);
    });
  });
}

// HDR colours in an ordinary video look washed out, so they are converted to the ordinary range first.
const HDR_TO_SDR =
  'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,';

// One list of arguments per encoder to try.
function exportArguments({ kind, format, input, output, media, language }) {
  const spec = FORMATS[kind][format];
  const fast = spec.ext === 'mp4' ? ['-movflags', '+faststart'] : [];
  const start = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', '-i', input];
  if (kind === 'track') {
    const code = LANGUAGE_CODES[language];
    return [
      [
        ...start,
        ...['-i', 'cues.srt', '-map', '0:V?', '-map', '0:a?', '-map', '1:0', '-c', 'copy', '-c:s', spec.subtitle],
        ...(code ? ['-metadata:s:s:0', `language=${code}`] : []),
        ...['-disposition:s:0', 'default', ...fast, output],
      ],
    ];
  }
  // The subtitle file is named without a folder: ffmpeg runs in its folder, so no path needs filter escaping.
  const filter = (step) =>
    `${media.hdr ? HDR_TO_SDR : ''}scale=trunc(iw/${step})*${step}:trunc(ih/${step})*${step},ass=cues.ass`;
  const audio =
    spec.ext === 'webm'
      ? ['-c:a', 'libopus', '-b:a', '160k']
      : media.audio === 'aac'
        ? ['-c:a', 'copy']
        : ['-c:a', 'aac', '-b:a', '192k'];
  // h264_amf marks a video without colour information as BT.709, which shifts the colours of old SD videos.
  const unmark = ['-bsf:v', 'h264_metadata=matrix_coefficients=2'];
  return ENCODERS[spec.video].map((video) => [
    ...[...start, '-map', '0:V:0', '-map', '0:a?', '-vf', filter(video.includes('libkvazaar') ? 8 : 2), ...video],
    ...(video.includes('h264_amf') && !media.colorTagged ? unmark : []),
    ...[...audio, ...fast, output],
  ]);
}

// Why ffmpeg ended, from its messages. "no-h265": the H.265 encoder could not be opened or did not take a frame.
function failureCode(log) {
  if (/No space left/i.test(log)) return 'disk-full';
  return /\[enc:(?:hevc_\w+|libkvazaar)[^\n]*\] Error/.test(log) ? 'no-h265' : 'failed';
}

const failure = (code, detail = '') => Object.assign(new Error(detail || code), { code });

let running = null; // { child, cancelled } while a video is being exported

function runFfmpeg(ffmpeg, args, cwd, duration, onProgress) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { cwd, windowsHide: true });
    running.child = child;
    let log = '';
    let started = false;
    child.stdout.on('data', (data) => {
      const at = [...String(data).matchAll(/out_time_us=(\d+)/g)].pop();
      if (!at || !Number(at[1])) return;
      started = true;
      if (duration) onProgress(Math.min(99, Math.floor(Number(at[1]) / 1e4 / duration)));
    });
    child.stderr.on('data', (data) => (log = (log + data).slice(-4000)));
    child.on('error', (error) => reject(failure('failed', error.message)));
    child.on('close', (code) => {
      if (running?.cancelled) reject(failure('cancelled'));
      else if (code === 0) resolve();
      else reject(Object.assign(failure(failureCode(log), log), { started }));
    });
  });
}

function removeQuietly(target) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (error) {
    console.warn('[Export] Could not remove a temporary file:', error.message);
  }
}

// Returns the path of the video: another name when the chosen file cannot be replaced (open in a player on Windows).
async function exportVideo({ ffmpeg, kind, format, input, output, cues, style, language, onProgress = () => {} }) {
  if (running) throw failure('busy');
  running = { child: null, cancelled: false };
  // Written beside the chosen file and renamed when complete: a stopped export leaves an older file untouched.
  const partial = path.join(path.dirname(output), `.wst-${randomUUID()}${path.extname(output)}`);
  let work = null;
  try {
    work = fs.mkdtempSync(path.join(os.tmpdir(), 'cueaxis-export-'));
    const media = await probeMedia(ffmpeg, input);
    if (running.cancelled) throw failure('cancelled');
    if (!media.hasVideo) throw failure('no-video');
    if (kind === 'track') fs.writeFileSync(path.join(work, 'cues.srt'), toSrt(cues));
    else fs.writeFileSync(path.join(work, 'cues.ass'), toAss(cues, style, media));
    const attempts = exportArguments({ kind, format, input, output: partial, media, language });
    for (const [index, args] of attempts.entries()) {
      try {
        await runFfmpeg(ffmpeg, args, work, media.duration, onProgress);
        break;
      } catch (error) {
        const next = ['failed', 'no-h265'].includes(error.code) && !error.started && index < attempts.length - 1;
        if (!next) throw error;
      }
    }
    try {
      fs.renameSync(partial, output);
      return output;
    } catch (error) {
      const { dir, name, ext } = path.parse(output);
      let free = output;
      for (let i = 1; fs.existsSync(free); i++) free = path.join(dir, `${name} (${i})${ext}`);
      if (free === output) throw error;
      fs.renameSync(partial, free);
      return free;
    }
  } finally {
    running = null;
    removeQuietly(partial);
    if (work) removeQuietly(work);
  }
}

function cancelExport() {
  if (!running) return;
  running.cancelled = true;
  running.child?.kill('SIGKILL');
}

module.exports = {
  FORMATS,
  SUBTITLE_FONT,
  cancelExport,
  cleanCues,
  exportArguments,
  exportVideo,
  failureCode,
  parseProbe,
  probeMedia,
  readWaveform,
  toAss,
  toSrt,
  toVtt,
};
