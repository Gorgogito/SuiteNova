/*
 * A small MP4 writer for one H.264 video track and one AAC audio track, from what the browser's encoders give (WebCodecs). The
 * samples go in one block and the index (`moov`) after them.
 */

export interface Mp4Sample {
  data: Uint8Array;
  /** when it is shown, in units of the track's timescale */
  time: number;
  duration: number;
  key: boolean;
}

export interface Mp4Video {
  width: number;
  height: number;
  /** units per second */
  timescale: number;
  /** `avcC`: the decoder configuration of the encoder */
  config: Uint8Array;
  samples: Mp4Sample[];
}

export interface Mp4Audio {
  sampleRate: number;
  channels: number;
  /** AudioSpecificConfig */
  config: Uint8Array;
  samples: Mp4Sample[];
}

const u8 = (...n: number[]) => new Uint8Array(n);
const u16 = (n: number) => u8((n >>> 8) & 255, n & 255);
const u32 = (n: number) => u8((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
const str = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));
const zeros = (n: number) => new Uint8Array(n);

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const box = (type: string, ...body: Uint8Array[]) => {
  const data = join(body);
  return join([u32(data.length + 8), str(type), data]);
};
const full = (type: string, version: number, flags: number, ...body: Uint8Array[]) => box(type, u32(version * 0x1000000 + flags), ...body);

/** The identity matrix of `mvhd` and `tkhd`. */
const MATRIX = join([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
const MOVIE_SCALE = 1000;

/** Runs of equal values, as the tables of an MP4 want them. */
function runs(values: number[]): [count: number, value: number][] {
  const out: [number, number][] = [];
  for (const v of values) {
    const last = out[out.length - 1];
    if (last && last[1] === v) last[0]++;
    else out.push([1, v]);
  }
  return out;
}

interface Track {
  id: number;
  handler: 'vide' | 'soun';
  timescale: number;
  samples: Mp4Sample[];
  entry: Uint8Array;
  width: number;
  height: number;
  offset: number;
}

const durationOf = (t: Track) => t.samples.reduce((n, s) => n + s.duration, 0);

function tables(t: Track): Uint8Array {
  const stts = runs(t.samples.map((s) => s.duration));
  // the order of decoding is the order of the samples; frames that are shown later or earlier carry the difference
  let decode = 0;
  const shift = t.samples.map((s) => {
    const d = s.time - decode;
    decode += s.duration;
    return d;
  });
  const parts = [
    full('stsd', 0, 0, u32(1), t.entry),
    full('stts', 0, 0, u32(stts.length), ...stts.flatMap(([n, v]) => [u32(n), u32(v)])),
  ];
  if (shift.some((v) => v !== 0)) {
    const ctts = runs(shift);
    parts.push(full('ctts', 1, 0, u32(ctts.length), ...ctts.flatMap(([n, v]) => [u32(n), u32(v >>> 0)])));
  }
  if (t.handler === 'vide') {
    const keys = t.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
    parts.push(full('stss', 0, 0, u32(keys.length), ...keys.map(u32)));
  }
  parts.push(
    full('stsc', 0, 0, u32(1), u32(1), u32(t.samples.length), u32(1)),
    full('stsz', 0, 0, u32(0), u32(t.samples.length), ...t.samples.map((s) => u32(s.data.length))),
    full('stco', 0, 0, u32(1), u32(t.offset)),
  );
  return box('stbl', ...parts);
}

function trak(t: Track): Uint8Array {
  const duration = durationOf(t);
  const movie = Math.round((duration * MOVIE_SCALE) / t.timescale);
  const video = t.handler === 'vide';
  const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(t.id), u32(0), u32(movie), zeros(8), u16(0), u16(0), u16(video ? 0 : 0x100), u16(0), MATRIX, u32(t.width * 0x10000), u32(t.height * 0x10000));
  const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(t.timescale), u32(duration), u16(0x55c4), u16(0));
  const hdlr = full('hdlr', 0, 0, u32(0), str(t.handler), zeros(12), str(video ? 'Video\0' : 'Sound\0'));
  const header = video ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4));
  const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
  return box('trak', tkhd, box('mdia', mdhd, hdlr, box('minf', header, dinf, tables(t))));
}

function videoEntry(v: Mp4Video): Uint8Array {
  return box('avc1', zeros(6), u16(1), zeros(16), u16(v.width), u16(v.height), u32(0x480000), u32(0x480000), u32(0), u16(1), zeros(32), u16(0x18), u16(0xffff), box('avcC', v.config));
}

/** A descriptor of `esds`: tag, length and body. */
const descriptor = (tag: number, ...body: Uint8Array[]) => {
  const data = join(body);
  return join([u8(tag, data.length), data]);
};

function audioEntry(a: Mp4Audio): Uint8Array {
  const esds = full('esds', 0, 0, descriptor(3, u16(0), u8(0), descriptor(4, u8(0x40, 0x15), zeros(3), u32(0), u32(0), descriptor(5, a.config)), descriptor(6, u8(2))));
  return box('mp4a', zeros(6), u16(1), zeros(8), u16(a.channels), u16(16), u16(0), u16(0), u32(a.sampleRate * 0x10000), esds);
}

export function writeMp4(video: Mp4Video, audio?: Mp4Audio): Uint8Array {
  const tracks: Track[] = [{ id: 1, handler: 'vide', timescale: video.timescale, samples: video.samples, entry: videoEntry(video), width: video.width, height: video.height, offset: 0 }];
  if (audio?.samples.length) tracks.push({ id: 2, handler: 'soun', timescale: audio.sampleRate, samples: audio.samples, entry: audioEntry(audio), width: 0, height: 0, offset: 0 });
  const ftyp = box('ftyp', str('isom'), u32(0x200), str('isomiso2avc1mp41'));
  let at = ftyp.length + 8;
  for (const t of tracks) {
    t.offset = at;
    at += t.samples.reduce((n, s) => n + s.data.length, 0);
  }
  const data = tracks.flatMap((t) => t.samples.map((s) => s.data));
  const mdat = join([u32(at - ftyp.length), str('mdat'), ...data]);
  const movie = Math.max(...tracks.map((t) => Math.round((durationOf(t) * MOVIE_SCALE) / t.timescale)));
  const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(MOVIE_SCALE), u32(movie), u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1));
  return join([ftyp, mdat, box('moov', mvhd, ...tracks.map(trak))]);
}
