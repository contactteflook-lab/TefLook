import { HERO_MAX_DIMENSION, HERO_VIDEO_MAX_SECONDS } from "@/lib/hero";

type Box = { type: string; start: number; end: number };

export function validHeroMp4(buffer: ArrayBufferLike, byteOffset = 0, byteLength = buffer.byteLength - byteOffset) {
  const bytes = new DataView(buffer, byteOffset, byteLength);
  function* boxes(start: number, end: number): Generator<Box> {
    while (start < end) {
      if (start + 8 > end) throw new Error("Incomplete MP4 box");
      let size = bytes.getUint32(start);
      const type = String.fromCharCode(...[4, 5, 6, 7].map((offset) => bytes.getUint8(start + offset)));
      let header = 8;
      if (size === 1) {
        if (start + 16 > end) throw new Error("Incomplete MP4 box size");
        size = Number(bytes.getBigUint64(start + 8));
        header = 16;
      }
      if (size === 0) size = end - start;
      if (size < header || size > end - start) throw new Error("Invalid MP4 box size");
      yield { type, start: start + header, end: start + size };
      start += size;
    }
  }

  function child(parent: Box, type: string, offset = 0) {
    return Array.from(boxes(parent.start + offset, parent.end)).find((box) => box.type === type);
  }

  function read(box: Box, offset: number, length = 4) {
    if (offset + length > box.end - box.start) throw new Error("Incomplete MP4 field");
    const start = box.start + offset;
    switch (length) {
      case 1: return bytes.getUint8(start);
      case 2: return bytes.getUint16(start);
      case 3: return bytes.getUint8(start) * 65536 + bytes.getUint16(start + 1);
      case 8: return Number(bytes.getBigUint64(start));
      default: return bytes.getUint32(start);
    }
  }

  function timing(box: Box) {
    const version = read(box, 0, 1);
    if (version > 1) throw new Error("Unsupported MP4 duration");
    const timescale = read(box, version ? 20 : 12);
    const duration = read(box, version ? 24 : 16, version ? 8 : 4);
    if (!timescale) throw new Error("Invalid MP4 timescale");
    return { timescale, duration };
  }

  try {
    const root = Array.from(boxes(0, bytes.byteLength));
    const movie = root.find((box) => box.type === "moov");
    if (root[0]?.type !== "ftyp" || !movie || !root.some((box) => box.type === "mdat" && box.end > box.start)) return false;
    const header = child(movie, "mvhd");
    if (!header) return false;
    const movieTime = timing(header);
    let seconds = movieTime.duration / movieTime.timescale;
    let videoTracks = 0;

    for (const track of boxes(movie.start, movie.end)) {
      if (track.type !== "trak") continue;
      const media = child(track, "mdia");
      const handler = media && child(media, "hdlr");
      const mediaHeader = media && child(media, "mdhd");
      if (!media || !handler || !mediaHeader) return false;
      const time = timing(mediaHeader);
      seconds = Math.max(seconds, time.duration / time.timescale);
      if (read(handler, 8) !== 0x76696465) continue; // vide
      videoTracks++;
      const info = child(media, "minf");
      const table = info && child(info, "stbl");
      const descriptions = table && child(table, "stsd");
      if (!descriptions || read(descriptions, 4) !== 1) return false;
      const sample = child(descriptions, "avc1", 8) ?? child(descriptions, "avc3", 8);
      if (!sample || !child(sample, "avcC", 78)) return false;
      const width = read(sample, 24, 2);
      const height = read(sample, 26, 2);
      if (!width || !height || Math.max(width, height) > HERO_MAX_DIMENSION) return false;
    }

    // MediaRecorder may leave the header duration at zero in fragmented MP4s.
    const fragments = root.filter((box) => box.type === "moof");
    if (fragments.length) {
      const extendsBox = child(movie, "mvex");
      if (!extendsBox) return false;
      const timescales = new Map<number, number>();
      const defaults = new Map<number, number>();
      const decodeEnds = new Map<number, number>();
      for (const track of boxes(movie.start, movie.end)) {
        if (track.type !== "trak") continue;
        const trackHeader = child(track, "tkhd");
        const media = child(track, "mdia");
        const mediaHeader = media && child(media, "mdhd");
        if (!trackHeader || !mediaHeader) return false;
        timescales.set(read(trackHeader, read(trackHeader, 0, 1) ? 20 : 12), timing(mediaHeader).timescale);
      }
      for (const box of boxes(extendsBox.start, extendsBox.end)) {
        if (box.type === "trex") defaults.set(read(box, 4), read(box, 12));
      }
      for (const fragment of fragments) {
        for (const track of boxes(fragment.start, fragment.end)) {
          if (track.type !== "traf") continue;
          const trackHeader = child(track, "tfhd");
          if (!trackHeader) return false;
          const id = read(trackHeader, 4);
          const scale = timescales.get(id);
          if (!scale) return false;
          const flags = read(trackHeader, 1, 3);
          const durationOffset = 8 + (flags & 1 ? 8 : 0) + (flags & 2 ? 4 : 0);
          const defaultDuration = flags & 8 ? read(trackHeader, durationOffset) : defaults.get(id);
          const decodeTime = child(track, "tfdt");
          let end = decodeTime ? read(decodeTime, 4, read(decodeTime, 0, 1) ? 8 : 4) : (decodeEnds.get(id) ?? 0);

          for (const run of boxes(track.start, track.end)) {
            if (run.type !== "trun") continue;
            const flags = read(run, 1, 3);
            const count = read(run, 4);
            if (count > 100_000) return false;
            const start = 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0);
            const stride = [0x100, 0x200, 0x400, 0x800].filter((flag) => flags & flag).length * 4;
            if (run.start + start + count * stride > run.end) return false;
            if (flags & 0x100) {
              for (let index = 0; index < count; index++) end += read(run, start + index * stride);
            } else {
              if (!defaultDuration && count) return false;
              end += (defaultDuration ?? 0) * count;
            }
          }
          seconds = Math.max(seconds, end / scale);
          if (seconds > HERO_VIDEO_MAX_SECONDS) return false;
          decodeEnds.set(id, end);
        }
      }
    }

    return videoTracks === 1 && seconds > 0 && seconds <= HERO_VIDEO_MAX_SECONDS;
  } catch {
    return false;
  }
}
