export interface LyricSheet {
  lines: { time: number; text: string }[];
  offset: number;
  adjustment: number;
}

export const lyricsChanged = "orbitstart.lyrics";
export const songKey = (title: string, artist: string) =>
  title.trim() ? JSON.stringify([title, artist].map(value => value.normalize().trim().toLowerCase())) : "";

export async function parseLyrics(file: File): Promise<LyricSheet> {
  if (file.size > 512 * 1024 || !file.name.toLowerCase().endsWith(".lrc")) {
    throw new Error("请选择 512 KB 以内的 LRC 文件");
  }
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("gb18030", { fatal: true }).decode(bytes);
  }
  const offset = Number(text.match(/\[offset:\s*([+-]?\d{1,6})\s*\]/i)?.[1] ?? 0);
  const byTime = new Map<number, string>();
  let entries = 0;
  let length = 0;
  for (const line of text.split(/\r\n?|\n/)) {
    const times = line.matchAll(/\[(?:(\d{1,2}):(?=\d{2}:\d{2}\.))?(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g);
    let content = "";
    const stamps: number[] = [];
    for (const match of times) {
      if (++entries > 10000) throw new Error("歌词时间标签过多");
      const [, hours, minutes, seconds, fraction] = match;
      stamps.push(((Number(hours ?? 0) * 60 + Number(minutes)) * 60 + Number(seconds)) * 1000 +
        Number((fraction ?? "").padEnd(3, "0")));
      content = line.slice(match.index! + match[0].length);
    }
    if (!stamps.length) continue;
    content = content.replace(/<\d{1,3}:\d{2}(?:\.\d{1,3})?>/g, "").trim();
    length += content.length * stamps.length;
    if (content.length > 1024 || length > 512 * 1024) throw new Error("歌词内容太长");
    for (const time of stamps) {
      const previous = byTime.get(time);
      const combined = previous && content ? previous + "\n" + content : previous || content;
      if (combined.length > 1024) throw new Error("同一时间的歌词行太多");
      byTime.set(time, combined);
    }
  }
  if (!length) throw new Error("没有找到带时间标签的歌词，请确认文件内容");
  const lines = Array.from(byTime, ([time, text]) => ({ time, text })).sort((a, b) => a.time - b.time);
  return { lines, offset, adjustment: 0 };
}

// Return the most recent line and its next boundary, including timed blanks.
export function lyricAt(sheet: LyricSheet, position: number) {
  const { lines } = sheet;
  const time = position + sheet.offset + sheet.adjustment;
  let lo = 0;
  let hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return { text: lines[lo - 1]?.text ?? "", delay: lo < lines.length ? lines[lo].time - time : null };
}

export function localLyrics(key: string, sheet?: LyricSheet | null): Promise<LyricSheet | null> {
  if (!key) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(lyricsChanged, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("songs");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction("songs", sheet === undefined ? "readonly" : "readwrite");
        const store = tx.objectStore("songs");
        if (sheet === null) store.delete(key);
        else if (sheet) store.put(sheet, key);
        const read = sheet === undefined ? store.get(key) : null;
        tx.oncomplete = () => resolve(read ? read.result ?? null : sheet ?? null);
        tx.onabort = () => reject(tx.error);
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}
