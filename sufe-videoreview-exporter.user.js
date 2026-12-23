// ==UserScript==
// @name         上财空中课堂导出助手
// @namespace    https://github.com/pigzzz104/sufe-videoreview-exporter
// @version      3.3.0
// @description  上财全版本空中课堂回放页极简导出工具（本研/新旧三代通用）：转写稿、平台提纲概述、字幕、MP4与零FFmpeg纯浏览器纯音频/音画合流
// @author       pigzzz104
// @license      MIT
// @homepageURL  https://github.com/pigzzz104/sufe-videoreview-exporter
// @supportURL   https://github.com/pigzzz104/sufe-videoreview-exporter/issues
// @downloadURL  https://raw.githubusercontent.com/pigzzz104/sufe-videoreview-exporter/main/sufe-videoreview-exporter.user.js
// @updateURL    https://raw.githubusercontent.com/pigzzz104/sufe-videoreview-exporter/main/sufe-videoreview-exporter.user.js
// @match        https://dm.sufe.edu.cn/learn/videoreview/*
// @match        https://courses.sufe.edu.cn/jy-application-resourcemanage-ui*
// @match        https://courses.sufe.edu.cn/jy-application-vod-he-ui*
// @icon         https://dm.sufe.edu.cn/favicon.ico
// @connect      dm.sufe.edu.cn
// @connect      courses.sufe.edu.cn
// @connect      kdvod.sufe.edu.cn
// @grant        GM_setClipboard
// @grant        GM_download
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const PLATFORM = location.hostname === "courses.sufe.edu.cn" ? "legacy" : "new";
  const LEGACY_APP = location.pathname.startsWith("/jy-application-vod-he-ui") ? "vod-he" : "resourcemanage";
  const LEGACY_API = "/jy-application-resourcemanage/v1";
  const LEGACY_VOD_HE_API = "/jy-application-vod-he/v1";
  const LEGACY_VIEW_NAMES = {
    1: "教师1",
    2: "教师2",
    3: "学生1",
    4: "学生2",
    5: "PPT",
    6: "电子白板",
    7: "合成通道",
  };
  const WEEKDAY_NAMES = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

  function isSupportedRoute() {
    if (PLATFORM === "legacy") {
      const h = location.hash || "";
      if (LEGACY_APP === "vod-he") return /^#\/(video-detail|vod-detail|application-play|videoShare)\b/.test(h);
      return /^#\/(play-center|play-video|video-detail|vod-share)\b/.test(h);
    }
    return /\/learn\/videoreview\/[^/?#]+/.test(location.pathname);
  }

  function formatBytes(bytes) {
    const n = Number(bytes);
    if (!Number.isFinite(n) || n <= 0) return "";
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    return `${Math.round(n / 1024)} KB`;
  }

  function secFetchSite(url) {
    try {
      const target = new URL(url, location.origin);
      if (target.origin === location.origin) return "same-origin";
      if (target.hostname.endsWith(".sufe.edu.cn")) return "same-site";
    } catch (_) {}
    return "cross-site";
  }

  function safeReferer(url) {
    try {
      const target = new URL(url, location.origin);
      if (target.origin !== location.origin) return `${location.origin}/`;
    } catch (_) {}
    return `${location.origin}${location.pathname}${location.search}`;
  }

  const IDS = {
    style: "sufe-exp-style",
    btn: "sufe-exp-trigger",
    dialog: "sufe-exp-dialog",
    toast: "sufe-exp-toast",
  };

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    const now = new Date();
    const dosTime = ((now.getHours() & 0x1f) << 11) | ((now.getMinutes() & 0x3f) << 5) | ((now.getSeconds() >> 1) & 0x1f);
    const dosDate = (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) | (((now.getMonth() + 1) & 0x0f) << 5) | (now.getDate() & 0x1f);
    let offset = 0;

    for (const file of files) {
      const nameBytes = enc.encode(file.name);
      const dataBytes = typeof file.content === "string" ? enc.encode(file.content) : new Uint8Array(file.content);
      const crc = crc32(dataBytes);
      const size = dataBytes.length;

      const lh = new ArrayBuffer(30 + nameBytes.length);
      const lv = new DataView(lh);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      new Uint8Array(lh, 30).set(nameBytes);
      localParts.push(new Uint8Array(lh), dataBytes);

      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cv = new DataView(ch);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centralParts.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + size;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new ArrayBuffer(22);
    const ev = new DataView(eocd);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...localParts, ...centralParts, new Uint8Array(eocd)], { type: "application/zip" });
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const humanPause = (minMs, maxMs) => sleep(minMs + Math.floor(Math.random() * (maxMs - minMs + 1)));
  const pad2 = (n) => String(n).padStart(2, "0");
  const sanitizeName = (name) => String(name || "").replace(/[\\/:*?"<>|\r\n]+/g, "_").replace(/\s+/g, " ").trim();
  const escHtml = (str) =>
    String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function buildAcceptLanguage() {
    const langs = Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language || "zh-CN"];
    return langs
      .slice(0, 4)
      .map((l, i) => (i === 0 ? l : `${l};q=${Math.max(0.5, 1 - i * 0.1).toFixed(1)}`))
      .join(",");
  }

  function buildRequestHeaders(kind = "json", extra = {}) {
    const acceptMap = {
      json: "application/json, text/plain, */*",
      vtt: "text/vtt, text/plain, */*",
      media: "*/*",
    };
    const headers = {
      Accept: acceptMap[kind] || "*/*",
      "Accept-Language": buildAcceptLanguage(),
    };
    if (kind === "json") headers["X-Requested-With"] = "XMLHttpRequest";
    return { ...headers, ...extra };
  }

  async function humanFetch(url, options = {}, kind = "json") {
    const { headers: extraHeaders = {}, signal, ...rest } = options;
    let sameOrigin = true;
    try {
      sameOrigin = new URL(url, location.origin).origin === location.origin;
    } catch (_) {}
    const authHeaders = {};
    if (sameOrigin && PLATFORM === "legacy" && kind !== "media") {
      const token =
        sessionStorage.getItem("jy-application-resourcemanage-ui_STORAGE_KEY_JWT_TOKEN") ||
        sessionStorage.getItem("jy-application-vod-he-ui_STORAGE_KEY_JWT_TOKEN") ||
        "";
      if (token) authHeaders.token = token;
    }
    const reqInit = {
      credentials: sameOrigin ? "include" : "omit",
      mode: sameOrigin ? "same-origin" : "cors",
      referrer: location.href,
      referrerPolicy: "strict-origin-when-cross-origin",
      ...rest,
      signal,
      headers: buildRequestHeaders(kind, { ...authHeaders, ...extraHeaders }),
    };
    let lastRes = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      lastRes = await fetch(url, reqInit);
      if (lastRes.status !== 429 && lastRes.status !== 503) return lastRes;
      if (attempt < 2) {
        const waitMs = 1500 * (attempt + 1) + Math.floor(Math.random() * 1200);
        await sleep(waitMs);
        if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      }
    }
    return lastRes;
  }

  function fmtTs(ticks) {
    const sec = Math.max(0, Math.round((Number(ticks) || 0) / 1e7));
    return `${pad2(Math.floor(sec / 3600))}:${pad2(Math.floor((sec % 3600) / 60))}:${pad2(sec % 60)}`;
  }

  function fmtSrtTime(ticks) {
    const msTotal = Math.max(0, Math.round((Number(ticks) || 0) / 1e4));
    const secTotal = Math.floor(msTotal / 1000);
    return `${pad2(Math.floor(secTotal / 3600))}:${pad2(Math.floor((secTotal % 3600) / 60))}:${pad2(secTotal % 60)},${String(msTotal % 1000).padStart(3, "0")}`;
  }

  function fmtVttTime(ticks) {
    return fmtSrtTime(ticks).replace(",", ".");
  }

  function buildVttFromSegments(segments) {
    if (!segments?.length) return "";
    const body = segments
      .map((s) => `${fmtVttTime(s._in)} --> ${fmtVttTime(s._out)}\n${(s.text || "").trim()}`)
      .join("\n\n");
    return `WEBVTT\n\n${body}\n`;
  }

  function copyText(text) {
    if (typeof GM_setClipboard === "function") {
      GM_setClipboard(text, "text");
      return Promise.resolve();
    }
    return navigator.clipboard.writeText(text);
  }

  function saveBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  }

  function saveText(text, filename, mime = "text/plain;charset=utf-8") {
    saveBlob(new Blob([text], { type: mime }), filename);
  }

  function triggerDirectDownload(url, filename) {
    const absUrl = new URL(url, location.origin).href;
    if (typeof GM_download === "function") {
      try {
        GM_download({
          url: absUrl,
          name: filename,
          saveAs: false,
          headers: {
            Referer: safeReferer(absUrl),
            Origin: location.origin,
            Accept: "*/*",
            "Accept-Language": buildAcceptLanguage(),
          },
        });
        return;
      } catch (_) {}
    }
    const a = document.createElement("a");
    a.href = absUrl;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function parsePageParams() {
    const m = location.pathname.match(/\/learn\/videoreview\/([^/?#]+)/);
    const sp = new URLSearchParams(location.search);
    return {
      courseId: m ? m[1] : "",
      id: sp.get("id") || "",
      schoolYear: sp.get("schoolYear") || "",
      semester: sp.get("semester") || "",
      week: sp.get("week") || "",
      weekDay: sp.get("weekDay") || "",
      realSection: sp.get("realSection") || sp.get("section") || "",
    };
  }

  const readU32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const writeU32 = (b, o, v) => {
    b[o] = (v >>> 24) & 0xff;
    b[o + 1] = (v >>> 16) & 0xff;
    b[o + 2] = (v >>> 8) & 0xff;
    b[o + 3] = v & 0xff;
  };
  const readU64 = (b, o) => (BigInt(readU32(b, o)) << 32n) | BigInt(readU32(b, o + 4));
  const writeU64 = (b, o, v) => {
    const bi = BigInt(v);
    writeU32(b, o, Number((bi >> 32n) & 0xffffffffn));
    writeU32(b, o + 4, Number(bi & 0xffffffffn));
  };
  const boxType = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);

  function concatBytes(parts) {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }
    return out;
  }

  function makeBox(type, payload) {
    const out = new Uint8Array(8 + payload.length);
    writeU32(out, 0, out.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(payload, 8);
    return out;
  }

  function listBoxes(buf, start = 0, end = buf.length) {
    const out = [];
    let pos = start;
    while (pos + 8 <= end) {
      let size = readU32(buf, pos);
      const type = boxType(buf, pos + 4);
      let hdr = 8;
      if (size === 1) {
        if (pos + 16 > end) break;
        size = Number(readU64(buf, pos + 8));
        hdr = 16;
      } else if (size === 0) {
        size = end - pos;
      }
      if (size < hdr || pos + size > end) break;
      out.push({ type, start: pos, hdr, size, end: pos + size });
      pos += size;
    }
    return out;
  }

  const findBox = (buf, type, s = 0, e = buf.length) => listBoxes(buf, s, e).find((b) => b.type === type) || null;

  async function fetchRangeBytes(url, start, end, signal) {
    const res = await humanFetch(url, { headers: { Range: `bytes=${start}-${end}` }, signal }, "media");
    if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const m = (res.headers.get("content-range") || "").match(/\/(\d+)$/);
    const totalSize = m ? Number(m[1]) : Number(res.headers.get("content-length") || 0);
    return { data: new Uint8Array(await res.arrayBuffer()), totalSize, hasContentRange: Boolean(m) };
  }

  async function fetchMediaSize(url, signal) {
    try {
      const res = await humanFetch(url, { method: "HEAD", signal }, "media");
      if (!res.ok) return 0;
      return Number(res.headers.get("content-length") || 0);
    } catch (_) {
      return 0;
    }
  }

  async function fetchMp4Structure(url, signal) {
    const first = await fetchRangeBytes(url, 0, 65535, signal);
    const head = first.data;
    let totalSize = first.totalSize;
    if (!first.hasContentRange || totalSize <= head.length) {
      const headSize = await fetchMediaSize(url, signal);
      if (headSize > totalSize) totalSize = headSize;
    }
    let pos = 0;
    let ftyp = null;
    let moov = null;

    while (pos + 8 <= head.length) {
      let size = readU32(head, pos);
      const type = boxType(head, pos + 4);
      if (size === 1 && pos + 16 <= head.length) size = Number(readU64(head, pos + 8));
      else if (size === 0) size = totalSize - pos;
      if (type === "ftyp" && pos + size <= head.length) ftyp = head.slice(pos, pos + size);
      if (type === "moov") {
        moov = pos + size <= head.length ? head.slice(pos, pos + size) : (await fetchRangeBytes(url, pos, pos + size - 1, signal)).data;
        break;
      }
      pos += size;
      if (pos >= head.length && pos < totalSize) {
        let probe = pos;
        while (probe + 8 <= totalSize) {
          const { data: pb } = await fetchRangeBytes(url, probe, Math.min(totalSize - 1, probe + 15), signal);
          let psz = readU32(pb, 0);
          const ptype = boxType(pb, 4);
          if (psz === 1) psz = Number(readU64(pb, 8));
          else if (psz === 0) psz = totalSize - probe;
          if (ptype === "moov") {
            moov = (await fetchRangeBytes(url, probe, probe + psz - 1, signal)).data;
            break;
          }
          probe += psz;
        }
        break;
      }
    }
    if (!moov) throw new Error("未找到 MP4 索引盒");
    return { totalSize, ftyp, moov };
  }

  function parseMp4Track(moov, trakBox) {
    const mdia = findBox(moov, "mdia", trakBox.start + trakBox.hdr, trakBox.end);
    const hdlr = mdia && findBox(moov, "hdlr", mdia.start + mdia.hdr, mdia.end);
    const minf = mdia && findBox(moov, "minf", mdia.start + mdia.hdr, mdia.end);
    const stbl = minf && findBox(moov, "stbl", minf.start + minf.hdr, minf.end);
    if (!hdlr || !stbl) return null;

    const handler = boxType(moov, hdlr.start + hdlr.hdr + 8);
    const stsc = findBox(moov, "stsc", stbl.start + stbl.hdr, stbl.end);
    const stsz = findBox(moov, "stsz", stbl.start + stbl.hdr, stbl.end);
    const offsetBox = findBox(moov, "co64", stbl.start + stbl.hdr, stbl.end) || findBox(moov, "stco", stbl.start + stbl.hdr, stbl.end);
    if (!stsc || !stsz || !offsetBox) return null;

    const is64 = offsetBox.type === "co64";
    const chunkCount = readU32(moov, offsetBox.start + offsetBox.hdr + 4);
    const chunkOffsets = new Float64Array(chunkCount);
    let p = offsetBox.start + offsetBox.hdr + 8;
    for (let i = 0; i < chunkCount; i++) {
      chunkOffsets[i] = is64 ? Number(readU64(moov, p)) : readU32(moov, p);
      p += is64 ? 8 : 4;
    }

    const stscCount = readU32(moov, stsc.start + stsc.hdr + 4);
    const stscEntries = [];
    p = stsc.start + stsc.hdr + 8;
    for (let i = 0; i < stscCount; i++) {
      stscEntries.push({ firstChunk: readU32(moov, p), samplesPerChunk: readU32(moov, p + 4) });
      p += 12;
    }

    const defSz = readU32(moov, stsz.start + stsz.hdr + 4);
    const sampleCount = readU32(moov, stsz.start + stsz.hdr + 8);
    const szStart = stsz.start + stsz.hdr + 12;
    const chunkSizes = new Uint32Array(chunkCount);
    let sampleIdx = 0;
    let totalBytes = 0;
    for (let e = 0; e < stscEntries.length; e++) {
      const first = stscEntries[e].firstChunk - 1;
      const next = e + 1 < stscEntries.length ? stscEntries[e + 1].firstChunk - 1 : chunkCount;
      const spc = stscEntries[e].samplesPerChunk;
      for (let c = first; c < next && c < chunkCount; c++) {
        let cBytes = 0;
        if (defSz > 0) {
          cBytes = defSz * spc;
          sampleIdx += spc;
        } else {
          for (let k = 0; k < spc && sampleIdx < sampleCount; k++, sampleIdx++) {
            cBytes += readU32(moov, szStart + sampleIdx * 4);
          }
        }
        chunkSizes[c] = cBytes;
        totalBytes += cBytes;
      }
    }
    return { handler, trakBytes: moov.slice(trakBox.start, trakBox.end), chunkCount, chunkOffsets, chunkSizes, totalBytes };
  }

  function rebuildTrakBox(trakBytes, newOffsets, newTrackId, force64) {
    const newChildren = [];
    for (const b of listBoxes(trakBytes, 8, trakBytes.length)) {
      if (b.type === "tkhd") {
        const tk = trakBytes.slice(b.start, b.end);
        writeU32(tk, tk[8] === 1 ? 28 : 20, newTrackId);
        newChildren.push(tk);
      } else if (b.type === "mdia") {
        const mdiaChildren = [];
        for (const mb of listBoxes(trakBytes, b.start + b.hdr, b.end)) {
          if (mb.type !== "minf") {
            mdiaChildren.push(trakBytes.slice(mb.start, mb.end));
            continue;
          }
          const minfChildren = [];
          for (const mib of listBoxes(trakBytes, mb.start + mb.hdr, mb.end)) {
            if (mib.type !== "stbl") {
              minfChildren.push(trakBytes.slice(mib.start, mib.end));
              continue;
            }
            let maxOff = 0;
            for (let i = 0; i < newOffsets.length; i++) if (newOffsets[i] > maxOff) maxOff = newOffsets[i];
            const use64 = force64 || maxOff > 0xffffffff;
            const stblChildren = [];
            for (const sb of listBoxes(trakBytes, mib.start + mib.hdr, mib.end)) {
              if (sb.type === "stco" || sb.type === "co64") {
                const payload = new Uint8Array(8 + newOffsets.length * (use64 ? 8 : 4));
                writeU32(payload, 4, newOffsets.length);
                let p = 8;
                for (let i = 0; i < newOffsets.length; i++) {
                  if (use64) {
                    writeU64(payload, p, newOffsets[i]);
                    p += 8;
                  } else {
                    writeU32(payload, p, newOffsets[i]);
                    p += 4;
                  }
                }
                stblChildren.push(makeBox(use64 ? "co64" : "stco", payload));
              } else {
                stblChildren.push(trakBytes.slice(sb.start, sb.end));
              }
            }
            minfChildren.push(makeBox("stbl", concatBytes(stblChildren)));
          }
          mdiaChildren.push(makeBox("minf", concatBytes(minfChildren)));
        }
        newChildren.push(makeBox("mdia", concatBytes(mdiaChildren)));
      } else {
        newChildren.push(trakBytes.slice(b.start, b.end));
      }
    }
    return makeBox("trak", concatBytes(newChildren));
  }

  function buildMoovBox(baseMoov, rebuiltTraks, nextTrackId) {
    const mvhdBox = findBox(baseMoov, "mvhd", 8, baseMoov.length);
    const mvhd = baseMoov.slice(mvhdBox.start, mvhdBox.end);
    writeU32(mvhd, mvhd.length - 4, nextTrackId);
    const udtaBox = findBox(baseMoov, "udta", 8, baseMoov.length);
    const parts = [mvhd, ...rebuiltTraks];
    if (udtaBox) parts.push(baseMoov.slice(udtaBox.start, udtaBox.end));
    return makeBox("moov", concatBytes(parts));
  }

  function makeM4aFtyp() {
    const payload = new Uint8Array(16);
    const str = "M4A \0\0\0\0M4A mp42";
    for (let i = 0; i < 16; i++) payload[i] = str.charCodeAt(i);
    return makeBox("ftyp", payload);
  }

  function makeMdatHeader64(dataBytes) {
    const h = new Uint8Array(16);
    writeU32(h, 0, 1);
    h[4] = 109;
    h[5] = 100;
    h[6] = 97;
    h[7] = 116;
    writeU64(h, 8, 16 + dataBytes);
    return h;
  }

  async function streamExtractTrack(url, track, onChunkSlice, onProgress, signal) {
    if (!track.chunkCount) return;
    let minOff = Infinity;
    let maxEnd = 0;
    for (let i = 0; i < track.chunkCount; i++) {
      const s = track.chunkOffsets[i];
      const e = s + track.chunkSizes[i];
      if (s < minOff) minOff = s;
      if (e > maxEnd) maxEnd = e;
    }

    const totalSpan = Math.max(1, maxEnd - minOff);
    const res = await humanFetch(url, { headers: { Range: `bytes=${minOff}-${maxEnd - 1}` }, signal }, "media");
    if (res.status !== 206 && res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.getReader();

    let streamPos = minOff;
    let ci = 0;
    const t0 = performance.now();
    let lastReport = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const netEnd = streamPos + value.length;
        while (ci < track.chunkCount && track.chunkOffsets[ci] + track.chunkSizes[ci] <= streamPos) ci++;
        let k = ci;
        while (k < track.chunkCount && track.chunkOffsets[k] < netEnd) {
          const cs = track.chunkOffsets[k];
          const ce = cs + track.chunkSizes[k];
          const ovS = cs > streamPos ? cs : streamPos;
          const ovE = ce < netEnd ? ce : netEnd;
          if (ovE > ovS) {
            await onChunkSlice(k, ovS - cs, value.subarray(ovS - streamPos, ovE - streamPos), ce === ovE);
          }
          if (ce <= netEnd) ci = k + 1;
          k++;
        }
        streamPos = netEnd;
        const now = performance.now();
        if (onProgress && now - lastReport >= 250) {
          lastReport = now;
          const loaded = streamPos - minOff;
          const speed = loaded / Math.max(0.1, (now - t0) / 1000);
          onProgress(loaded / totalSpan, speed);
        }
      }
    } catch (e) {
      try {
        await reader.cancel();
      } catch (_) {}
      throw e;
    }
  }

  async function extractAudioToBuffer(url, onProgress, signal) {
    const struct = await fetchMp4Structure(url, signal);
    const audioTrack = listBoxes(struct.moov, 8, struct.moov.length)
      .filter((b) => b.type === "trak")
      .map((b) => parseMp4Track(struct.moov, b))
      .find((t) => t?.handler === "soun");
    if (!audioTrack || !audioTrack.totalBytes) throw new Error("该视频不含有效音频流");

    const audioBuf = new Uint8Array(audioTrack.totalBytes);
    const relOffsets = new Float64Array(audioTrack.chunkCount);
    let rel = 0;
    for (let i = 0; i < audioTrack.chunkCount; i++) {
      relOffsets[i] = rel;
      rel += audioTrack.chunkSizes[i];
    }

    await streamExtractTrack(
      url,
      audioTrack,
      (idx, innerOff, slice) => audioBuf.set(slice, relOffsets[idx] + innerOff),
      onProgress,
      signal
    );

    return { struct, audioTrack, audioBuf, relOffsets };
  }

  function buildM4aBlob({ struct, audioTrack, audioBuf, relOffsets }) {
    const ftyp = makeM4aFtyp();
    const mdatHdr = makeMdatHeader64(audioTrack.totalBytes);
    const force64 = audioTrack.totalBytes + struct.moov.length + 1024 > 0xffffffff;
    const dummyMoov = buildMoovBox(struct.moov, [rebuildTrakBox(audioTrack.trakBytes, relOffsets, 1, force64)], 2);
    const dataBase = ftyp.length + dummyMoov.length + mdatHdr.length;
    const finalOffsets = new Float64Array(audioTrack.chunkCount);
    for (let i = 0; i < audioTrack.chunkCount; i++) finalOffsets[i] = dataBase + relOffsets[i];
    const finalMoov = buildMoovBox(struct.moov, [rebuildTrakBox(audioTrack.trakBytes, finalOffsets, 1, force64)], 2);
    return new Blob([ftyp, finalMoov, mdatHdr, audioBuf], { type: "audio/mp4" });
  }

  function createBufferedWriter(writable, cap = 4 * 1024 * 1024) {
    const buf = new Uint8Array(cap);
    let used = 0;
    return {
      async write(bytes) {
        let off = 0;
        while (off < bytes.length) {
          const take = Math.min(cap - used, bytes.length - off);
          buf.set(bytes.subarray(off, off + take), used);
          used += take;
          off += take;
          if (used === cap) {
            await writable.write(buf);
            used = 0;
          }
        }
      },
      async flush() {
        if (used > 0) {
          await writable.write(buf.subarray(0, used));
          used = 0;
        }
      },
    };
  }

  async function apiFetch(url, options = {}, asText = false) {
    const res = await humanFetch(url, options, asText ? "vtt" : "json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return asText ? res.text() : res.json();
  }

  async function fetchCourseCatalog(params) {
    const qs = new URLSearchParams({ courseId: params.courseId });
    for (const k of ["id", "schoolYear", "semester"]) {
      if (params[k]) qs.set(k, params[k]);
    }
    const json = await apiFetch(`/learn/v1/course/recording/video/info?${qs}`);
    if (!json?.data) throw new Error(json?.message || "未获取到课程录播信息");
    return json.data;
  }

  async function fetchFileInfos(videoIds) {
    const map = new Map();
    for (let i = 0; i < videoIds.length; i += 30) {
      const chunk = videoIds.slice(i, i + 30);
      const opts = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(chunk) };
      const json = await apiFetch("/rman/v1/entity/download/fileinfo", opts).catch(() =>
        apiFetch("/rman/v1/entity/display/fileinfo", opts)
      );
      for (const item of json?.data || []) {
        const file0 = item.fileGroups?.[0]?.files?.[0];
        const addr = item.downloadAddress?.[0] || item.fileAddress?.[0] || file0?.downloadAddress || file0?.fileAddress || "";
        map.set(item.contentId, {
          seat: item.seat || "",
          fileSize: file0?.fileSize || "",
          url: addr ? new URL(addr, location.origin).href : "",
        });
      }
      if (i + 30 < videoIds.length) await humanPause(260, 520);
    }
    return map;
  }

  async function fetchRelationMeta(scheduleIds) {
    const uniq = [...new Set(scheduleIds.filter(Boolean).map(String))];
    const map = new Map();
    for (let i = 0; i < uniq.length; i += 20) {
      try {
        const json = await apiFetch("/rman/v1/search/new/relation/videos", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ scheduleIds: uniq.slice(i, i + 20), isGetCut: true }),
        });
        for (const item of json?.data?.data || []) {
          const cid = item.contentId_ || item.contentId;
          if (!cid) continue;
          map.set(cid, {
            audioFormat: String(item.audioformat || "").trim(),
            subtype: String(item.subtype || "").trim().toLowerCase(),
            asrStatus: String(item.asr_status ?? "").trim(),
          });
        }
      } catch (_) {}
      if (i + 20 < uniq.length) await humanPause(260, 520);
    }
    return map;
  }

  function detectSeat(videoName, fallbackSeat) {
    if (fallbackSeat) return fallbackSeat;
    if (/屏幕/.test(videoName)) return "屏幕画面";
    if (/教师/.test(videoName)) return "教师画面";
    if (/学生/.test(videoName)) return "学生画面";
    return "视频";
  }

  function shortAudioFmt(fmt) {
    if (!fmt) return "";
    const m = fmt.match(/([A-Z0-9]+)\s+(\d+ch)/i);
    return m ? `${m[1]} ${m[2]}` : fmt.split(/\s+/).slice(0, 2).join(" ");
  }

  function classifySessionAudio(videos) {
    const hasMainAsr = videos.some((v) => v.asrStatus === "2");
    for (const v of videos) {
      if (v.audioProbe) continue;
      const hasTrackMeta = Boolean(v.audioFormat) || v.subtype === "av";
      if ((v.subtype && v.subtype !== "av" && !v.audioFormat) || (v.metaChecked && !hasTrackMeta)) {
        v.audioStatus = "none";
      } else if (v.asrStatus === "2") {
        v.audioStatus = "main";
      } else if (hasMainAsr) {
        v.audioStatus = "likely_silent";
      } else {
        v.audioStatus = "unknown";
      }
    }
  }

  function isAudioUnavailable(status) {
    return status === "none" || status === "verified_silent" || status === "likely_silent";
  }

  function getAudioMeta(v) {
    const fmt = shortAudioFmt(v.audioFormat);
    switch (v.audioStatus) {
      case "verified_ok":
        return { tone: "ok", label: "有声", detail: `${v.audioProbe.peakDb} dB`, codec: fmt };
      case "verified_low":
        return { tone: "warn", label: "声音微弱", detail: `${v.audioProbe.peakDb} dB`, codec: fmt };
      case "verified_silent":
        return { tone: "mute", label: "无声", detail: `${v.audioProbe.peakDb} dB`, codec: fmt };
      case "none":
        return { tone: "mute", label: "无音轨", detail: "", codec: "" };
      case "main":
        return { tone: "ok", label: "主音源", detail: "", codec: fmt };
      case "likely_silent":
        return { tone: "warn", label: "疑似无声", detail: "", codec: fmt };
      default:
        return { tone: "neutral", label: "待检测", detail: "", codec: fmt };
    }
  }

  function getMainAudioVideo(session) {
    const valid = session.videos.filter((v) => v.url);
    return (
      valid.find((v) => v.audioStatus === "verified_ok") ||
      valid.find((v) => v.audioStatus === "main") ||
      valid.find((v) => v.audioStatus === "verified_low") ||
      valid.find((v) => v.audioStatus === "unknown") ||
      null
    );
  }

  function probeVideoAudioInContext(ctx, url) {
    return new Promise((resolve) => {
      const video = document.createElement("video");
      video.crossOrigin = "anonymous";
      video.preload = "metadata";
      video.playsInline = true;
      video.src = url;

      let srcNode = null;
      let analyser = null;
      let gain = null;
      let rafId = 0;
      let maxPeak = 0;

      const cleanup = (res) => {
        clearTimeout(timer);
        if (rafId) cancelAnimationFrame(rafId);
        try {
          video.pause();
          video.removeAttribute("src");
          video.load();
        } catch (_) {}
        try {
          srcNode?.disconnect();
          analyser?.disconnect();
          gain?.disconnect();
        } catch (_) {}
        resolve(res);
      };

      const timer = setTimeout(() => cleanup({ status: "timeout" }), 9000);
      video.onerror = () => cleanup({ status: "error" });
      video.onloadedmetadata = () => {
        const dur = Number(video.duration) || 0;
        video.currentTime = dur > 600 ? Math.min(365, dur * 0.12) : Math.max(1, dur * 0.25);
      };

      video.onseeked = async () => {
        try {
          srcNode = ctx.createMediaElementSource(video);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;
          gain = ctx.createGain();
          gain.gain.value = 0;
          srcNode.connect(analyser);
          analyser.connect(gain);
          gain.connect(ctx.destination);

          const buf = new Float32Array(analyser.fftSize);
          await video.play();
          const t0 = performance.now();

          const tick = () => {
            analyser.getFloatTimeDomainData(buf);
            for (let i = 0; i < buf.length; i++) {
              const a = Math.abs(buf[i]);
              if (a > maxPeak) maxPeak = a;
            }
            if (performance.now() - t0 >= 1200) {
              cleanup({ status: "ok", peakDb: maxPeak > 0 ? +(20 * Math.log10(maxPeak)).toFixed(1) : -120 });
            } else {
              rafId = requestAnimationFrame(tick);
            }
          };
          rafId = requestAnimationFrame(tick);
        } catch (e) {
          cleanup({ status: "error", err: String(e) });
        }
      };
    });
  }

  async function runSessionAudioProbe(session) {
    if (state.busy || state.probingAudio) return;
    const targets = session.videos.filter((v) => v.url && v.audioStatus !== "none");
    if (!targets.length) return showToast("无可检测音轨");

    state.probingAudio = true;
    render();
    setProgress("检测各机位响度", 45);

    const AC = window.AudioContext || window.webkitAudioContext;
    let ctx = null;
    try {
      ctx = new AC();
      if (ctx.state === "suspended") await ctx.resume();
      const results = await Promise.all(targets.map((v) => probeVideoAudioInContext(ctx, v.url)));
      results.forEach((r, idx) => {
        if (r.status !== "ok") return;
        const v = targets[idx];
        v.audioProbe = r;
        v.audioStatus = r.peakDb >= -45 ? "verified_ok" : r.peakDb >= -58 ? "verified_low" : "verified_silent";
      });
      showToast("音源实测完成");
    } catch (e) {
      showToast(`检测失败：${e.message || e}`);
    } finally {
      try {
        await ctx?.close();
      } catch (_) {}
      state.probingAudio = false;
      setProgress("", 0);
      render();
    }
  }

  function sortVideosForAsr(videos) {
    const rank = (v) =>
      v.audioStatus === "verified_ok" || v.audioStatus === "main" || v.asrStatus === "2"
        ? 0
        : v.seat.includes("屏幕")
          ? 1
          : v.seat.includes("教师")
            ? 2
            : 3;
    return [...videos].sort((a, b) => rank(a) - rank(b));
  }

  function getLegacyRouteQuery() {
    const q = document.querySelector("#app")?.__vue_app__?.config?.globalProperties?.$route?.query || {};
    const hashParams = new URLSearchParams((location.hash || "").split("?")[1] || "");
    let teclId = String(q.teclId || q.id || hashParams.get("teclId") || hashParams.get("id") || "").trim();
    const courId = String(q.courId || q.courseId || hashParams.get("courId") || hashParams.get("courseId") || "").trim();
    if (!teclId) {
      const entries = performance.getEntriesByType("resource");
      for (let i = entries.length - 1; i >= 0; i--) {
        const name = entries[i].name || "";
        const m = name.match(/\/teachingClass\/(\d+)\/lite|[?&]teclIds?=(\d+)/);
        if (m) {
          teclId = m[1] || m[2] || "";
          break;
        }
      }
    }
    return {
      teclId,
      courId,
      teclCode: String(q.teclCode || ""),
      subjId: String(q.subjId || ""),
    };
  }

  async function ensureLegacySessionVideos(session, force = false) {
    if (PLATFORM !== "legacy" || !session?.courseId) return session?.videos || [];
    const stale = Date.now() - (session._vodLoadedAt || 0) > 10 * 60 * 1000;
    if (!force && session._vodLoadedAt && !stale && session.videos.length) return session.videos;

    const json = await apiFetch(`${LEGACY_API}/course_vod_urls_new?courseId=${encodeURIComponent(session.courseId)}`);
    const data = json?.data || {};
    const voiceChannel = Number(data.voiceChannel) || 0;
    const prevMap = new Map(session.videos.map((v) => [v.videoId, v]));
    const rawViews = Array.isArray(data.courseVodViewList) ? data.courseVodViewList : [];

    const videos = rawViews
      .filter((vw) => vw && vw.url)
      .map((vw) => {
        const vid = String(vw.vodId || `${session.courseId}_${vw.viewNum}`);
        const prev = prevMap.get(vid);
        const viewNum = Number(vw.viewNum) || 0;
        const isMain = voiceChannel > 0 && viewNum === voiceChannel;
        return {
          videoId: vid,
          viewNum,
          scheduleId: String(session.courseId),
          videoName: LEGACY_VIEW_NAMES[viewNum] || `机位 ${viewNum}`,
          seat: LEGACY_VIEW_NAMES[viewNum] || `机位 ${viewNum}`,
          fileSize: prev?.fileSize || "",
          url: vw.url,
          audioFormat: prev?.audioFormat || "",
          subtype: "av",
          asrStatus: isMain ? "2" : "",
          metaChecked: voiceChannel > 0,
          audioStatus: prev?.audioProbe ? prev.audioStatus : isMain ? "main" : voiceChannel > 0 ? "likely_silent" : "unknown",
          audioProbe: prev?.audioProbe || null,
        };
      });

    await Promise.all(
      videos.map(async (v) => {
        if (!v.fileSize) {
          const bytes = await fetchMediaSize(v.url);
          if (bytes > 0) v.fileSize = formatBytes(bytes);
        }
      })
    );

    videos.sort((a, b) => {
      const ord = (x) =>
        x.audioStatus === "main" || x.audioStatus === "verified_ok" ? 0 : x.viewNum === 1 ? 1 : x.viewNum === 5 ? 2 : 3;
      return ord(a) - ord(b);
    });

    session.videos = videos;
    session._vodLoadedAt = Date.now();
    return videos;
  }

  async function ensureSessionsVideos(sessions, onProgress) {
    if (PLATFORM !== "legacy") return;
    for (let i = 0; i < sessions.length; i++) {
      if (state.cancelled) break;
      const s = sessions[i];
      const stale = Date.now() - (s._vodLoadedAt || 0) > 10 * 60 * 1000;
      if (!s._vodLoadedAt || stale || !s.videos.length) {
        onProgress?.(`读取第${s.week}周直链 ${i + 1}/${sessions.length}`, ((i + 0.5) / sessions.length) * 100);
        try {
          await ensureLegacySessionVideos(s, true);
        } catch (_) {}
        if (i < sessions.length - 1 && !state.cancelled) await humanPause(220, 460);
      }
    }
  }

  function collectMindmapLeaves(nodes, out = []) {
    for (const node of nodes || []) {
      const label = (node?.label || "").trim();
      const range = Array.isArray(node?.timeRanges) ? node.timeRanges[0] : null;
      if (Array.isArray(node?.children) && node.children.length) {
        collectMindmapLeaves(node.children, out);
      } else if (label) {
        out.push({
          title: label,
          inPoint: Math.max(0, Number(range?.start || 0)) * 1e7,
          outPoint: Math.max(0, Number(range?.end || range?.start || 0)) * 1e7,
        });
      }
    }
    return out;
  }

  function mapLegacySummaryToChapters(sumData) {
    const summaryObj = sumData?.summary || {};
    const description = (summaryObj.fullOverview || "").trim();
    const keywords = Array.isArray(summaryObj.keyPoints) ? summaryObj.keyPoints.filter(Boolean) : [];
    const mindNodes = sumData?.mindmap?.nodes || [];
    const leaves = collectMindmapLeaves(mindNodes);
    const skims = Array.isArray(summaryObj.documentSkims) ? summaryObj.documentSkims : [];
    let chapters = [];

    if (skims.length) {
      chapters = skims.map((sk) => {
        const range = Array.isArray(sk.timeRanges) ? sk.timeRanges[0] : null;
        const startTicks = Math.max(0, Number(range?.start || 0)) * 1e7;
        const endTicks = Math.max(startTicks, Number(range?.end || range?.start || 0)) * 1e7;
        const kps = leaves.filter((lf) => lf.inPoint >= startTicks && lf.inPoint <= endTicks).slice(0, 8);
        return {
          chapterTitle: (sk.overview || "").trim() || "本段内容",
          chapterContent: (sk.content || "").trim(),
          inPoint: startTicks,
          outPoint: endTicks,
          knowledgePoints: kps,
        };
      });
    } else if (mindNodes.length) {
      const topChildren = mindNodes[0]?.children || mindNodes;
      chapters = topChildren
        .filter((n) => (n?.label || "").trim())
        .map((n) => {
          const range = Array.isArray(n.timeRanges) ? n.timeRanges[0] : null;
          const startTicks = Math.max(0, Number(range?.start || 0)) * 1e7;
          const endTicks = Math.max(startTicks, Number(range?.end || range?.start || 0)) * 1e7;
          return {
            chapterTitle: n.label.trim(),
            chapterContent: "",
            inPoint: startTicks,
            outPoint: endTicks,
            knowledgePoints: collectMindmapLeaves(n.children || []).slice(0, 10),
          };
        });
    }

    return { chapters, description, keywords };
  }

  async function fetchLegacyTranscriptData(session) {
    if (session._transcriptCache) return session._transcriptCache;
    const cid = encodeURIComponent(session.courseId);
    const [trRes, sumRes] = await Promise.allSettled([
      apiFetch(`${LEGACY_API}/course/ai/translate/${cid}?useOriginal=true`),
      apiFetch(`${LEGACY_API}/course/ai/textSummary/${cid}`),
    ]);

    let segments = [];
    if (trRes.status === "fulfilled" && trRes.value?.data) {
      const d = trRes.value.data;
      const rawList =
        Array.isArray(d.beforeAssemblyList) && d.beforeAssemblyList.length
          ? d.beforeAssemblyList
          : Array.isArray(d.afterAssemblyList)
            ? d.afterAssemblyList
            : [];
      segments = rawList
        .filter((m) => (m?.res || "").trim())
        .map((m) => ({
          _in: Math.max(0, Number(m.bg) || 0) * 1e4,
          _out: Math.max(Number(m.bg) || 0, Number(m.ed) || Number(m.bg) || 0) * 1e4,
          text: String(m.res || "").trim(),
        }))
        .sort((a, b) => a._in - b._in);
    }

    if (!segments.length) {
      for (const fallbackUrl of [
        `${LEGACY_API}/course_vod_subtitle_with_keyword?courseId=${cid}`,
        `${LEGACY_VOD_HE_API}/course_vod_subtitle?courseId=${cid}`,
      ]) {
        try {
          const fb = await apiFetch(fallbackUrl);
          const list = fb?.data?.courseTransferEsDtoList || (Array.isArray(fb?.data) ? fb.data : []);
          if (Array.isArray(list) && list.length) {
            segments = list
              .filter((m) => (m?.res || m?.text || "").trim())
              .map((m) => ({
                _in: Math.max(0, Number(m.bg ?? m.startTime) || 0) * 1e4,
                _out: Math.max(Number(m.bg ?? m.startTime) || 0, Number(m.ed ?? m.endTime ?? m.bg ?? m.startTime) || 0) * 1e4,
                text: String(m.res || m.text || "").trim(),
              }))
              .sort((a, b) => a._in - b._in);
            if (segments.length) break;
          }
        } catch (_) {}
      }
    }

    const vtt = buildVttFromSegments(segments);
    const { chapters, description, keywords } =
      sumRes.status === "fulfilled" && sumRes.value?.data
        ? mapLegacySummaryToChapters(sumRes.value.data)
        : { chapters: [], description: "", keywords: [] };

    session._transcriptCache = { chosenVideo: session.videos[0] || null, segments, vtt, chapters, description, keywords };
    return session._transcriptCache;
  }

  async function fetchSessionTranscriptData(session) {
    if (PLATFORM === "legacy") return fetchLegacyTranscriptData(session);
    if (session._transcriptCache) return session._transcriptCache;
    const ordered = sortVideosForAsr(session.videos);

    let chosenVideo = null;
    let segments = [];
    let vtt = "";

    for (const v of ordered) {
      try {
        const json = await apiFetch("/rman/v1/smart/voice/select", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ contentid: v.videoId, metadataType: "model_sobey_smart_voice_" }),
        });
        const meta = json?.data?.data?.[0]?.metadata;
        if (Array.isArray(meta) && meta.length) {
          segments = meta
            .filter((m) => (m.delete ?? 0) === 0 && (m.text || "").trim())
            .sort((a, b) => (a._in || 0) - (b._in || 0));
          chosenVideo = v;
          break;
        }
      } catch (_) {}
    }

    for (const v of chosenVideo ? [chosenVideo] : ordered) {
      try {
        const txt = await apiFetch(
          `/rman/v1/search/webvtt?contentId=${encodeURIComponent(v.videoId)}&voice=true&isSysAuth=true&lang=source`,
          {},
          true
        );
        if (txt && txt.trim().startsWith("WEBVTT") && txt.trim().length > 20) {
          vtt = txt;
          if (!chosenVideo) chosenVideo = v;
          break;
        }
      } catch (_) {}
    }

    let chapters = [];
    let description = "";
    let keywords = [];
    if (chosenVideo) {
      const [sumRes, kwRes] = await Promise.allSettled([
        apiFetch(`/rman/v1/intelligent/select/knowledge/summary?contentId=${encodeURIComponent(chosenVideo.videoId)}&isGetCut=false`),
        apiFetch(`/learn/v1/homepage/course/keywordAndAbstract?videoId=${encodeURIComponent(chosenVideo.videoId)}`),
      ]);
      if (sumRes.status === "fulfilled" && Array.isArray(sumRes.value?.data)) chapters = sumRes.value.data;
      if (kwRes.status === "fulfilled" && kwRes.value?.data) {
        description = (kwRes.value.data.description || "").trim();
        keywords = Array.isArray(kwRes.value.data.keyword) ? kwRes.value.data.keyword : [];
      }
    }

    session._transcriptCache = { chosenVideo, segments, vtt, chapters, description, keywords };
    return session._transcriptCache;
  }

  function groupParagraphs(segments) {
    const paras = [];
    let curStart = null;
    let curLastOut = null;
    let curTexts = [];
    let curLen = 0;

    for (const seg of segments) {
      const txt = (seg.text || "").trim();
      if (!txt) continue;
      const tIn = Number(seg._in) || 0;
      const tOut = Number(seg._out) || tIn;
      if (curStart === null) {
        curStart = tIn;
        curLastOut = tOut;
        curTexts = [txt];
        curLen = txt.length;
      } else {
        if ((tIn - curLastOut) / 1e7 >= 4 || curLen >= 450 || (tIn - curStart) / 1e7 >= 60) {
          paras.push({ start: curStart, text: curTexts.join("") });
          curStart = tIn;
          curTexts = [txt];
          curLen = txt.length;
        } else {
          curTexts.push(txt);
          curLen += txt.length;
        }
        curLastOut = Math.max(curLastOut, tOut);
      }
    }
    if (curTexts.length) paras.push({ start: curStart, text: curTexts.join("") });
    return paras;
  }

  function stripVtt(vtt) {
    return vtt
      .replace(/^WEBVTT.*$/gm, "")
      .replace(/^\d{2}:\d{2}:\d{2}\.\d{3}\s*-->.*$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function formatMarkdown(courseMeta, session, tData, opts = {}) {
    const contentMode = opts.contentMode || "combined";
    const includeTs = opts.includeTimestamps !== false;
    const paras = groupParagraphs(tData.segments);
    const totalChars = tData.segments.reduce((acc, s) => acc + (s.text || "").trim().length, 0);
    const endTs = tData.segments.length ? fmtTs(tData.segments[tData.segments.length - 1]._out) : "00:00:00";
    const titleSuffix =
      contentMode === "summary" ? "平台AI提纲与概述" : contentMode === "transcript" ? "线下课文字转写稿" : "线下课提纲与文字转写稿";

    const lines = [
      `# ${courseMeta.courseName}｜第${session.week}周${titleSuffix}`,
      "",
      `- **课程名称**：${courseMeta.courseName}`,
      `- **授课教师**：${courseMeta.teachers || "未知"}`,
      `- **上课时间**：${courseMeta.schoolYear} ${courseMeta.semester} 第${session.week}周 ${session.weekDate} ${session.weekDay} 第${session.section}节`,
      `- **上课地点**：${session.location || courseMeta.location || "未知"}`,
    ];
    if (contentMode !== "summary") {
      lines.push(`- **视频时长**：${endTs}`, `- **转写统计**：共 ${tData.segments.length} 句，约 ${totalChars.toLocaleString()} 字`);
    }
    if (contentMode !== "transcript" && tData.keywords.length) {
      lines.push(`- **关键词**：${tData.keywords.join("、")}`);
    }
    lines.push("");

    if (contentMode !== "transcript") {
      const hasSummary = Boolean(tData.description || tData.chapters.length);
      if (tData.description) lines.push("## 本节概述（平台自动生成）", "", tData.description, "");
      if (tData.chapters.length) {
        lines.push("## 章节提纲（平台自动生成）", "");
        for (const ch of tData.chapters) {
          const title = (ch.chapterTitle || "").trim();
          const content = (ch.chapterContent || "").trim();
          lines.push(includeTs ? `### [${fmtTs(ch.inPoint)} - ${fmtTs(ch.outPoint)}] ${title}` : `### ${title}`);
          if (content) lines.push("", content);
          const kps = (ch.knowledgePoints || [])
            .filter((kp) => kp.title)
            .map((kp) => (includeTs ? `\`${fmtTs(kp.inPoint)}\` ${kp.title}` : kp.title));
          if (kps.length) lines.push("", `- 要点：${kps.join("；")}`);
          lines.push("");
        }
      }
      if (!hasSummary && contentMode === "summary") {
        lines.push("## 本节提纲与概述", "", "（该课次平台智能分析尚未生成或暂无提纲与概述数据）", "");
      }
    }

    if (contentMode !== "summary") {
      lines.push("## 完整语音转写稿", "");
      if (paras.length) {
        for (const p of paras) lines.push(includeTs ? `**[${fmtTs(p.start)}]** ${p.text}` : p.text, "");
      } else if (tData.vtt) {
        lines.push(...(includeTs ? ["```vtt", tData.vtt.trim(), "```", ""] : [stripVtt(tData.vtt), ""]));
      } else {
        lines.push("（该课次暂无语音转写数据）", "");
      }
    }

    return lines.join("\n").trimEnd() + "\n";
  }

  function formatPlainText(courseMeta, session, tData, opts = {}) {
    const contentMode = opts.contentMode || "combined";
    const includeTs = opts.includeTimestamps !== false;
    const paras = groupParagraphs(tData.segments);
    const out = [
      `${courseMeta.courseName} - 第${session.week}周 ${session.weekDate} ${session.weekDay} 第${session.section}节`,
      "=".repeat(50),
      "",
    ];

    if (contentMode !== "transcript") {
      const hasSummary = Boolean(tData.description || tData.chapters.length);
      if (tData.keywords.length) out.push(`关键词：${tData.keywords.join("、")}`, "");
      if (tData.description) out.push("【本节概述】", tData.description, "");
      if (tData.chapters.length) {
        out.push("【章节提纲】");
        for (const ch of tData.chapters) {
          const title = (ch.chapterTitle || "").trim();
          const content = (ch.chapterContent || "").trim();
          out.push(includeTs ? `[${fmtTs(ch.inPoint)} - ${fmtTs(ch.outPoint)}] ${title}` : title);
          if (content) out.push(content);
          const kps = (ch.knowledgePoints || [])
            .filter((kp) => kp.title)
            .map((kp) => (includeTs ? `[${fmtTs(kp.inPoint)}] ${kp.title}` : kp.title));
          if (kps.length) out.push(`要点：${kps.join("；")}`);
          out.push("");
        }
      }
      if (!hasSummary && contentMode === "summary") {
        out.push("（该课次平台智能分析尚未生成或暂无提纲与概述数据）", "");
      }
    }

    if (contentMode !== "summary") {
      if (contentMode === "combined") out.push("【完整语音转写稿】", "");
      if (paras.length) {
        for (const p of paras) out.push(includeTs ? `[${fmtTs(p.start)}] ${p.text}` : p.text, "");
      } else if (tData.vtt) {
        out.push(stripVtt(tData.vtt), "");
      } else {
        out.push("（该课次暂无语音转写数据）", "");
      }
    }

    return out.join("\n").trimEnd() + "\n";
  }

  function formatSrt(tData) {
    if (tData.segments.length) {
      return tData.segments
        .map((s, i) => `${i + 1}\n${fmtSrtTime(s._in)} --> ${fmtSrtTime(s._out)}\n${(s.text || "").trim()}\n`)
        .join("\n");
    }
    if (!tData.vtt) return "";
    let idx = 1;
    const out = [];
    for (const block of tData.vtt.replace(/^WEBVTT[^\n]*\n+/, "").trim().split(/\r?\n\r?\n+/)) {
      const ls = block.split(/\r?\n/).filter(Boolean);
      if (ls.length < 2) continue;
      const ts = ls[0].replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, "$1,$2").replace(/\s+size:.*$/, "");
      out.push(`${idx++}\n${ts}\n${ls.slice(1).join("\n")}\n`);
    }
    return out.join("\n");
  }

  const sessionBaseName = (s) => sanitizeName(`第${pad2(s.week)}周_${s.weekDate}_${s.weekDay}${s.section}节`);
  const contentModeLabel = (mode) => (mode === "transcript" ? "仅转写" : mode === "summary" ? "提纲概述" : "合并稿");
  const contentModeFileTag = (mode, ts) => `${mode === "combined" ? "" : `_${contentModeLabel(mode)}`}${ts ? "" : "_无时间戳"}`;

  const state = {
    courseKey: "",
    loading: false,
    loaded: false,
    error: "",
    courseMeta: null,
    sessions: [],
    lastPlayCourId: "",
    scope: "current",
    selectedKeys: new Set(),
    category: "doc",
    contentMode: "combined",
    docFormat: "md",
    batchPack: "zip",
    includeTimestamps: true,
    mediaKind: "video",
    selectedSeat: "auto",
    autoMuxAudio: true,
    busy: false,
    probingAudio: false,
    cancelled: false,
    abortCtrl: null,
  };

  function getCurrentSession() {
    if (!state.sessions.length) return null;
    const activeSrcs = [...document.querySelectorAll("video")].map((v) => v.currentSrc || v.src || "").filter(Boolean);
    if (PLATFORM === "legacy") {
      for (const src of activeSrcs) {
        const m = src.match(/CloudIPC-(\d+)-/);
        if (m) {
          const hit = state.sessions.find((s) => s.courseId === m[1]);
          if (hit) return hit;
        }
        const byUrl = state.sessions.find((s) => s.videos.some((v) => v.url && src.split("?")[0] === v.url.split("?")[0]));
        if (byUrl) return byUrl;
      }
      const selText = (
        document.querySelector(".list-item.selected, .vod-he-app-detail-top-header, .play-header")?.innerText || ""
      ).replace(/\s+/g, " ");
      const dtMatch = selText.match(/(\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2})/);
      if (dtMatch) {
        const hit = state.sessions.find((s) => (s.courBeginTime || "").startsWith(dtMatch[1]));
        if (hit) return hit;
      }
      const routeCourId = getLegacyRouteQuery().courId;
      if (routeCourId) {
        const hit = state.sessions.find((s) => s.courseId === routeCourId);
        if (hit) return hit;
      }
      if (state.lastPlayCourId) {
        const hit = state.sessions.find((s) => s.courseId === state.lastPlayCourId);
        if (hit) return hit;
      }
      return state.sessions[0];
    }
    if (activeSrcs.length) {
      const byVideo = state.sessions.find((s) => s.videos.some((v) => activeSrcs.some((src) => src.includes(v.videoId))));
      if (byVideo) return byVideo;
    }
    const p = parsePageParams();
    return (
      state.sessions.find(
        (s) =>
          String(s.week) === String(p.week) &&
          (!p.weekDay || s.weekDay === p.weekDay) &&
          (!p.realSection || s.section === p.realSection)
      ) || state.sessions[state.sessions.length - 1]
    );
  }

  function getTargetSessions() {
    if (state.scope === "current") {
      const cur = getCurrentSession();
      return cur ? [cur] : [];
    }
    return state.sessions.filter((s) => state.selectedKeys.has(s.key));
  }

  function resolveSessionVideo(session, seatChoice) {
    const valid = session.videos.filter((v) => v.url);
    if (!valid.length) return null;
    if (seatChoice === "auto") return getMainAudioVideo(session) || valid[0];
    return valid.find((v) => v.seat === seatChoice) || valid.find((v) => v.seat.includes(seatChoice.replace("画面", ""))) || valid[0];
  }

  async function loadLegacyCourseData() {
    const q = getLegacyRouteQuery();
    if (!q.teclId) throw new Error("未识别到当前课程 ID，请等待页面加载完成后重试");

    const [teclRes, listRes, lastPlayRes] = await Promise.all([
      apiFetch(`${LEGACY_API}/teachingClass/${encodeURIComponent(q.teclId)}/lite`),
      apiFetch(
        `${LEGACY_API}/subject_vod_list_new?page.pageIndex=1&page.pageSize=1000&teclIds=${encodeURIComponent(q.teclId)}&page.orders%5B0%5D.asc=false&page.orders%5B0%5D.field=courBeginTime&schoolOpenStatusFlag=false`
      ),
      apiFetch(`${LEGACY_API}/source/vod/lastPlayInfoByTeclId?teclId=${encodeURIComponent(q.teclId)}`).catch(() => null),
    ]);

    const tecl = teclRes?.data || {};
    const records = (listRes?.data?.records || [])
      .filter((r) => r && r.id && r.vodEnable !== 0 && r.courVodOpen !== 0)
      .sort((a, b) => String(a.courBeginTime || "").localeCompare(String(b.courBeginTime || "")));

    const firstRec = records[0] || {};
    const termStr = tecl.acteName || "";
    const termMatch = termStr.match(/(\d{4}-\d{4})[^\d]*第?(\d)学期/);
    const schoolYear = termMatch ? termMatch[1] : firstRec.acyeBeginYear ? `${firstRec.acyeBeginYear}-${firstRec.acyeEndYear}` : "";
    const semester = termMatch ? `第${termMatch[2]}学期` : termStr || "";
    const teachers =
      (tecl.teacherList || []).map((t) => t.userName).filter(Boolean).join("、") ||
      (firstRec.teacNames || []).filter(Boolean).join("、");

    state.courseMeta = {
      courseName: tecl.subjName || tecl.teclName || firstRec.subjName || "课程回放",
      schoolYear,
      semester,
      teachers,
      location: firstRec.clroName || "",
    };
    state.lastPlayCourId = lastPlayRes?.data?.courId ? String(lastPlayRes.data.courId) : "";

    state.sessions = records.map((r) => ({
      key: String(r.id),
      courseId: String(r.id),
      week: String(r.weekNumber ?? r.weekNo ?? ""),
      weekDay: WEEKDAY_NAMES[Number(r.week)] || "",
      weekDate: String(r.courBeginTime || "").slice(0, 10),
      courBeginTime: String(r.courBeginTime || ""),
      section: String(r.letiNumber || ""),
      location: r.clroName || "",
      videos: [],
      _vodLoadedAt: 0,
      _transcriptCache: null,
    }));
    state.selectedKeys = new Set(state.sessions.map((s) => s.key));

    const cur = getCurrentSession();
    if (cur) {
      await ensureLegacySessionVideos(cur, true);
      if (cur.videos[0]) state.selectedSeat = cur.videos[0].seat;
    }
    state.loaded = true;
  }

  async function ensureCourseData(force = false) {
    const key =
      PLATFORM === "legacy"
        ? `legacy|${getLegacyRouteQuery().teclId}`
        : (() => {
            const params = parsePageParams();
            return `new|${params.courseId}|${params.id}|${params.schoolYear}|${params.semester}`;
          })();
    if (!force && state.loaded && state.courseKey === key) {
      if (PLATFORM === "legacy") {
        const cur = getCurrentSession();
        if (cur && (!cur._vodLoadedAt || Date.now() - cur._vodLoadedAt > 10 * 60 * 1000)) {
          state.loading = true;
          render();
          try {
            await ensureLegacySessionVideos(cur, true);
            if (cur.videos.length && !cur.videos.some((v) => v.seat === state.selectedSeat) && state.selectedSeat !== "auto") {
              state.selectedSeat = cur.videos[0].seat;
            }
          } catch (_) {}
          state.loading = false;
          render();
        }
      }
      return;
    }

    state.loading = true;
    state.error = "";
    state.courseKey = key;
    render();

    try {
      if (PLATFORM === "legacy") {
        await loadLegacyCourseData();
        return;
      }
      const params = parsePageParams();
      const data = await fetchCourseCatalog(params);
      const pos = data.coursePositionList?.[0];
      state.courseMeta = {
        courseName: data.courseName || document.title.replace(/-上财空中课堂.*$/, "").trim() || "课程回放",
        schoolYear: data.schoolYear || params.schoolYear,
        semester: data.semester || params.semester,
        teachers: (data.teacherList || []).map((t) => t.userName).filter(Boolean).join("、"),
        location: pos ? [pos.xqShowName || pos.campus, pos.jxlShowName || pos.academicBuilding, pos.jsShowName || pos.classroomNumber].filter(Boolean).join(" ") : "",
      };

      const publicFramesMap = new Map();
      for (const pub of data.coursePublicSectionsList || []) {
        try {
          const parsed = typeof pub.frames === "string" ? JSON.parse(pub.frames) : pub.frames;
          const allowed = (Array.isArray(parsed) ? parsed : [])
            .filter((f) => Number(f.ifPublic) === 1)
            .map((f) => String(f.frame || f.settingFrame || "").trim())
            .filter(Boolean);
          if (allowed.length) publicFramesMap.set(`${pub.week}_${pub.weekDay || ""}_${pub.section || ""}`, allowed);
        } catch (_) {}
      }

      const sessions = [];
      const allVideoIds = [];
      const allScheduleIds = [];
      for (const w of data.recordingVideoInfoShows || []) {
        for (const d of w.recordInfoDetailList || []) {
          const sec = d.realSection || d.section || "";
          const allowed = publicFramesMap.get(`${w.week}_${d.weekDay || ""}_${d.section || sec}`);
          const allVideos = (d.videoInfoList || []).map((v) => ({
            videoId: v.videoId,
            scheduleId: v.scheduleId ? String(v.scheduleId) : "",
            videoName: v.videoName || "",
            seat: detectSeat(v.videoName || "", ""),
            fileSize: "",
            url: "",
            audioFormat: "",
            subtype: "",
            asrStatus: "",
            metaChecked: false,
            audioStatus: "unknown",
            audioProbe: null,
          }));
          const publicVideos = allVideos.filter((v) =>
            allowed ? allowed.some((af) => v.seat.includes(af) || v.videoName.includes(af)) : !v.seat.includes("学生")
          );
          const visible = publicVideos.length ? publicVideos : allVideos;
          if (!visible.length) continue;
          for (const v of visible) {
            allVideoIds.push(v.videoId);
            if (v.scheduleId) allScheduleIds.push(v.scheduleId);
          }
          sessions.push({
            key: `${w.week}_${d.weekDate}_${sec}`,
            week: w.week,
            weekDay: d.weekDay || "",
            weekDate: d.weekDate || "",
            section: sec,
            videos: visible,
            _transcriptCache: null,
          });
        }
      }

      const [fileInfoMap, relMetaMap] = await Promise.all([fetchFileInfos(allVideoIds), fetchRelationMeta(allScheduleIds)]);
      for (const s of sessions) {
        for (const v of s.videos) {
          const fi = fileInfoMap.get(v.videoId);
          if (fi) {
            v.seat = detectSeat(v.videoName, fi.seat);
            v.fileSize = fi.fileSize;
            v.url = fi.url;
          }
          const rm = relMetaMap.get(v.videoId);
          if (rm) {
            v.audioFormat = rm.audioFormat;
            v.subtype = rm.subtype;
            v.asrStatus = rm.asrStatus;
            v.metaChecked = true;
          }
        }
        classifySessionAudio(s.videos);
        s.videos.sort((a, b) => {
          const ord = (x) =>
            x.audioStatus === "main" || x.audioStatus === "verified_ok" ? 0 : x.seat.includes("屏幕") ? 1 : x.seat.includes("教师") ? 2 : 3;
          return ord(a) - ord(b);
        });
      }

      state.sessions = sessions;
      state.selectedKeys = new Set(sessions.map((s) => s.key));
      const cur = getCurrentSession();
      if (cur && cur.videos[0]) state.selectedSeat = cur.videos[0].seat;
      state.loaded = true;
    } catch (err) {
      state.error = err?.message || String(err);
    } finally {
      state.loading = false;
      render();
    }
  }

  function setProgress(text, pct) {
    const box = document.getElementById("sufe-exp-progress");
    if (!box) return;
    box.hidden = !text;
    const label = box.querySelector(".sufe-exp-prog-text");
    const bar = box.querySelector(".sufe-exp-prog-fill");
    if (label) label.textContent = text;
    if (bar) bar.style.width = `${Math.min(100, Math.max(0, pct))}%`;
  }

  function showToast(msg) {
    let el = document.getElementById(IDS.toast);
    if (!el) {
      el = document.createElement("div");
      el.id = IDS.toast;
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      if ("popover" in HTMLElement.prototype) el.setAttribute("popover", "manual");
      document.body.appendChild(el);
    }
    el.textContent = msg;
    if (typeof el.showPopover === "function") {
      try {
        if (el.matches(":popover-open")) el.hidePopover();
        el.showPopover();
      } catch (_) {}
    }
    el.classList.add("show");
    clearTimeout(el._timer);
    el._timer = setTimeout(() => {
      el.classList.remove("show");
      if (typeof el.hidePopover === "function") {
        setTimeout(() => {
          try {
            if (!el.classList.contains("show") && el.matches(":popover-open")) el.hidePopover();
          } catch (_) {}
        }, 180);
      }
    }, 2600);
  }

  async function executeDocExport() {
    if (state.busy) return;
    const targets = getTargetSessions();
    if (!targets.length) return showToast("请先勾选课次");

    const fmt = state.contentMode === "summary" && (state.docFormat === "vtt" || state.docFormat === "srt") ? "md" : state.docFormat;
    const opts = { contentMode: state.contentMode, includeTimestamps: state.includeTimestamps };
    const courseClean = sanitizeName(state.courseMeta.courseName);

    state.busy = true;
    state.cancelled = false;
    render();

    try {
      if (targets.length === 1) {
        const s = targets[0];
        setProgress(`拉取第${s.week}周文稿`, 40);
        const tData = await fetchSessionTranscriptData(s);
        const tag = fmt === "md" || fmt === "txt" ? contentModeFileTag(opts.contentMode, opts.includeTimestamps) : "";
        const base = `${courseClean}_${sessionBaseName(s)}${tag}`;
        setProgress("生成文件", 90);
        if (fmt === "md") saveText(formatMarkdown(state.courseMeta, s, tData, opts), `${base}.md`, "text/markdown;charset=utf-8");
        else if (fmt === "txt") saveText(formatPlainText(state.courseMeta, s, tData, opts), `${base}.txt`);
        else if (fmt === "vtt") {
          if (!tData.vtt) throw new Error("该课次暂无 VTT 字幕");
          saveText(tData.vtt, `${base}.vtt`, "text/vtt;charset=utf-8");
        } else if (fmt === "srt") {
          const srt = formatSrt(tData);
          if (!srt) throw new Error("该课次暂无 SRT 字幕");
          saveText(srt, `${base}.srt`);
        }
        showToast(`已导出 ${base}.${fmt}`);
        return;
      }

      const files = [];
      const merged = [];
      const indexRows = [];
      const modeLabel = contentModeLabel(opts.contentMode);
      const tsTag = opts.includeTimestamps ? "" : "_无时间戳";

      for (let i = 0; i < targets.length; i++) {
        if (state.cancelled) break;
        const s = targets[i];
        setProgress(`拉取文稿 ${i + 1}/${targets.length}`, ((i + 0.5) / targets.length) * 90);
        const tData = await fetchSessionTranscriptData(s);
        if (i < targets.length - 1 && !state.cancelled) await humanPause(380, 760);
        const base = sessionBaseName(s);
        const charCount = tData.segments.reduce((a, b) => a + (b.text || "").trim().length, 0);

        if (fmt === "md") {
          const md = formatMarkdown(state.courseMeta, s, tData, opts);
          if (state.batchPack === "merge") {
            merged.push(md);
          } else {
            files.push({ name: `${base}.md`, content: md });
            const topics = tData.chapters.slice(0, 4).map((c) => c.chapterTitle).filter(Boolean).join(" / ");
            indexRows.push(`| 第${s.week}周 | ${s.weekDate}（${s.weekDay}） | ${s.section}节 | ${tData.segments.length} | ${charCount.toLocaleString()} | [${base}.md](./${base}.md) | ${topics || "-"} |`);
          }
        } else if (fmt === "txt") {
          files.push({ name: `${base}.txt`, content: formatPlainText(state.courseMeta, s, tData, opts) });
        } else if (fmt === "vtt") {
          if (tData.vtt) files.push({ name: `${base}.vtt`, content: tData.vtt });
        } else if (fmt === "srt") {
          const srt = formatSrt(tData);
          if (srt) files.push({ name: `${base}.srt`, content: srt });
        }
      }

      if (state.cancelled) return showToast("已取消导出");

      setProgress("打包文件", 96);
      if (fmt === "md" && state.batchPack === "merge") {
        const fname = `${courseClean}_${modeLabel}${tsTag}_合集.md`;
        saveText(`# ${state.courseMeta.courseName}｜${modeLabel}合集（共 ${targets.length} 节）\n\n---\n\n${merged.join("\n---\n\n")}`, fname, "text/markdown;charset=utf-8");
        showToast(`已导出 ${fname}`);
      } else {
        if (fmt === "md") {
          files.unshift({
            name: "00_目录总览.md",
            content: [
              `# ${state.courseMeta.courseName} ${modeLabel}目录`,
              "",
              `- **教师**：${state.courseMeta.teachers || "-"}`,
              `- **学期**：${state.courseMeta.schoolYear} ${state.courseMeta.semester}`,
              `- **导出内容**：${modeLabel}（${opts.includeTimestamps ? "含时间戳" : "不含时间戳"}）`,
              `- **导出节数**：${targets.length} 节`,
              "",
              "| 周次 | 日期 | 节次 | 句数 | 字数 | 文件 | 主题概览 |",
              "| :--- | :--- | :--- | ---: | ---: | :--- | :--- |",
              ...indexRows,
              "",
            ].join("\n"),
          });
        }
        if (!files.length) throw new Error("所选课次暂无可导出数据");
        const tag = fmt === "md" || fmt === "txt" ? `${modeLabel}${tsTag}_${fmt.toUpperCase()}` : fmt.toUpperCase();
        saveBlob(buildZipBlob(files), `${courseClean}_${tag}.zip`);
        showToast(`已打包导出 ${files.length} 个文件`);
      }
    } catch (e) {
      showToast(`导出失败：${e.message || e}`);
    } finally {
      state.busy = false;
      setProgress("", 0);
      render();
    }
  }

  async function downloadPureAudioSingle(videoUrl, filename) {
    state.busy = true;
    state.cancelled = false;
    state.abortCtrl = new AbortController();
    render();
    setProgress("读取音频索引", 3);
    try {
      const extracted = await extractAudioToBuffer(
        videoUrl,
        (ratio, speed) => setProgress(`提取纯音频 ${Math.round(ratio * 100)}% ${(speed / 1e6).toFixed(1)} MB/s`, 5 + ratio * 92),
        state.abortCtrl.signal
      );
      setProgress("封装 M4A", 99);
      saveBlob(buildM4aBlob(extracted), filename);
      showToast(`已导出 ${filename}`);
    } catch (e) {
      if (state.cancelled || e?.name === "AbortError") showToast("已取消提取");
      else showToast(`提取失败：${e.message || e}`);
    } finally {
      state.busy = false;
      state.abortCtrl = null;
      setProgress("", 0);
      render();
    }
  }

  async function muxAvSingle(videoUrl, audioUrl, filename) {
    if (typeof window.showSaveFilePicker !== "function") {
      triggerDirectDownload(videoUrl, filename.replace(/_有声版\.mp4$/, ".mp4"));
      showToast("当前浏览器不支持流式合流，已下载视频并开始提取同名 M4A 音轨");
      await downloadPureAudioSingle(audioUrl, filename.replace(/_有声版\.mp4$/, ".m4a"));
      return;
    }

    let handle;
    try {
      handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{ description: "MP4 视频", accept: { "video/mp4": [".mp4"] } }],
      });
    } catch (e) {
      if (e?.name !== "AbortError") showToast(`无法创建文件：${e.message || e}`);
      return;
    }

    state.busy = true;
    state.cancelled = false;
    state.abortCtrl = new AbortController();
    render();
    setProgress("读取两路索引", 2);

    let writable = null;
    try {
      const signal = state.abortCtrl.signal;
      const [vStruct, aExtracted] = await Promise.all([
        fetchMp4Structure(videoUrl, signal),
        extractAudioToBuffer(
          audioUrl,
          (ratio, speed) => setProgress(`1/2 提取主音轨 ${Math.round(ratio * 100)}% ${(speed / 1e6).toFixed(1)} MB/s`, 4 + ratio * 52),
          signal
        ),
      ]);

      const vTrack = listBoxes(vStruct.moov, 8, vStruct.moov.length)
        .filter((b) => b.type === "trak")
        .map((b) => parseMp4Track(vStruct.moov, b))
        .find((t) => t?.handler === "vide");
      if (!vTrack || !vTrack.totalBytes) throw new Error("未找到视频轨");

      const { audioTrack: aTrack, audioBuf, relOffsets: aSrcRel } = aExtracted;
      const GROUP_V = 120;
      const vRel = new Float64Array(vTrack.chunkCount);
      const aRel = new Float64Array(aTrack.chunkCount);
      const flushAudioAt = new Map();
      let cursor = 0;
      let aIdx = 0;

      for (let vi = 0; vi < vTrack.chunkCount; vi++) {
        vRel[vi] = cursor;
        cursor += vTrack.chunkSizes[vi];
        if ((vi + 1) % GROUP_V === 0 || vi === vTrack.chunkCount - 1) {
          const targetA =
            vi === vTrack.chunkCount - 1
              ? aTrack.chunkCount
              : Math.min(aTrack.chunkCount, Math.round(((vi + 1) / vTrack.chunkCount) * aTrack.chunkCount));
          if (targetA > aIdx) {
            const aByteStart = aSrcRel[aIdx];
            let aByteEnd = aByteStart;
            for (let j = aIdx; j < targetA; j++) {
              aRel[j] = cursor;
              cursor += aTrack.chunkSizes[j];
              aByteEnd += aTrack.chunkSizes[j];
            }
            flushAudioAt.set(vi, [aByteStart, aByteEnd]);
            aIdx = targetA;
          }
        }
      }

      const ftyp = vStruct.ftyp || makeM4aFtyp();
      const mdatHdr = makeMdatHeader64(vTrack.totalBytes + aTrack.totalBytes);
      const dummyMoov = buildMoovBox(
        vStruct.moov,
        [rebuildTrakBox(vTrack.trakBytes, vRel, 1, true), rebuildTrakBox(aTrack.trakBytes, aRel, 2, true)],
        3
      );
      const dataBase = ftyp.length + dummyMoov.length + mdatHdr.length;
      for (let i = 0; i < vRel.length; i++) vRel[i] += dataBase;
      for (let i = 0; i < aRel.length; i++) aRel[i] += dataBase;
      const finalMoov = buildMoovBox(
        vStruct.moov,
        [rebuildTrakBox(vTrack.trakBytes, vRel, 1, true), rebuildTrakBox(aTrack.trakBytes, aRel, 2, true)],
        3
      );

      writable = await handle.createWritable();
      const writer = createBufferedWriter(writable);
      await writer.write(ftyp);
      await writer.write(finalMoov);
      await writer.write(mdatHdr);

      await streamExtractTrack(
        videoUrl,
        vTrack,
        async (idx, _innerOff, slice, chunkComplete) => {
          await writer.write(slice);
          if (chunkComplete && flushAudioAt.has(idx)) {
            const [as, ae] = flushAudioAt.get(idx);
            await writer.write(audioBuf.subarray(as, ae));
          }
        },
        (ratio, speed) => setProgress(`2/2 写入有声视频 ${Math.round(ratio * 100)}% ${(speed / 1e6).toFixed(1)} MB/s`, 56 + ratio * 43),
        signal
      );

      await writer.flush();
      await writable.close();
      writable = null;
      showToast(`已保存 ${filename}`);
    } catch (e) {
      if (writable) {
        try {
          await writable.abort();
        } catch (_) {}
      }
      if (state.cancelled || e?.name === "AbortError") showToast("已取消合流");
      else showToast(`合流失败：${e.message || e}`);
    } finally {
      state.busy = false;
      state.abortCtrl = null;
      setProgress("", 0);
      render();
    }
  }

  async function executeMediaExport() {
    if (state.busy) return;
    const targets = getTargetSessions();
    if (!targets.length) return showToast("请先勾选课次");
    const courseClean = sanitizeName(state.courseMeta.courseName);

    if (state.mediaKind === "audio") {
      if (targets.length === 1) {
        const s = targets[0];
        if (PLATFORM === "legacy") await ensureLegacySessionVideos(s);
        const main = getMainAudioVideo(s);
        if (!main) return showToast("该课次无有效音频流");
        await downloadPureAudioSingle(main.url, `${courseClean}_${sessionBaseName(s)}.m4a`);
        return;
      }

      state.busy = true;
      state.cancelled = false;
      state.abortCtrl = new AbortController();
      render();

      let doneCount = 0;
      try {
        await ensureSessionsVideos(targets, (txt, pct) => setProgress(txt, pct * 0.15));
        if (state.cancelled) return showToast("已取消提取");
        const jobs = [];
        let skipped = 0;
        for (const s of targets) {
          const main = getMainAudioVideo(s);
          if (!main || main.audioStatus === "none" || main.audioStatus === "verified_silent") {
            skipped++;
            continue;
          }
          jobs.push({ url: main.url, filename: `${courseClean}_${sessionBaseName(s)}.m4a`, week: s.week });
        }
        if (!jobs.length) return showToast("所选课次均无有效音频流");

        for (let i = 0; i < jobs.length; i++) {
          if (state.cancelled) break;
          const job = jobs[i];
          setProgress(`纯音频 ${i + 1}/${jobs.length} 第${job.week}周`, (i / jobs.length) * 100);
          const extracted = await extractAudioToBuffer(
            job.url,
            (ratio, speed) =>
              setProgress(
                `纯音频 ${i + 1}/${jobs.length} 第${job.week}周 ${Math.round(ratio * 100)}% ${(speed / 1e6).toFixed(1)} MB/s`,
                ((i + ratio) / jobs.length) * 100
              ),
            state.abortCtrl.signal
          );
          saveBlob(buildM4aBlob(extracted), job.filename);
          doneCount++;
          if (i < jobs.length - 1) await humanPause(1000, 1800);
        }
        const skipNote = skipped ? `，跳过无声 ${skipped} 节` : "";
        showToast(state.cancelled ? `已停止，完成 ${doneCount} 节` : `已导出 ${doneCount} 个 M4A${skipNote}`);
      } catch (e) {
        if (state.cancelled || e?.name === "AbortError") showToast(`已取消，完成 ${doneCount} 节`);
        else showToast(`批量提取失败：${e.message || e}`);
      } finally {
        state.busy = false;
        state.abortCtrl = null;
        setProgress("", 0);
        render();
      }
      return;
    }

    if (targets.length === 1) {
      const s = targets[0];
      if (PLATFORM === "legacy") await ensureLegacySessionVideos(s);
      const v = resolveSessionVideo(s, state.selectedSeat);
      if (!v) return showToast("未找到视频直链");
      const base = `${courseClean}_${sessionBaseName(s)}_${sanitizeName(v.seat)}`;
      const main = getMainAudioVideo(s);
      const shouldMux = state.autoMuxAudio && isAudioUnavailable(v.audioStatus) && main && main.videoId !== v.videoId;
      if (shouldMux) {
        await muxAvSingle(v.url, main.url, `${base}_有声版.mp4`);
      } else {
        triggerDirectDownload(v.url, `${base}.mp4`);
        showToast(`已开始下载 ${v.seat}`);
      }
      return;
    }

    state.busy = true;
    state.cancelled = false;
    render();
    try {
      await ensureSessionsVideos(targets, (txt, pct) => setProgress(txt, pct * 0.4));
      if (state.cancelled) return showToast("已停止下载");
      const queue = [];
      for (const s of targets) {
        const v = resolveSessionVideo(s, state.selectedSeat);
        if (v) queue.push({ url: v.url, filename: `${courseClean}_${sessionBaseName(s)}_${sanitizeName(v.seat)}.mp4`, label: `第${s.week}周` });
      }
      if (!queue.length) return showToast("未找到视频直链");
      for (let i = 0; i < queue.length; i++) {
        if (state.cancelled) break;
        setProgress(`下载 ${i + 1}/${queue.length} ${queue[i].label}`, 40 + ((i + 1) / queue.length) * 60);
        triggerDirectDownload(queue[i].url, queue[i].filename);
        if (i < queue.length - 1) await humanPause(1200, 2100);
      }
      showToast(state.cancelled ? "已停止下载" : `已触发 ${queue.length} 个视频下载`);
    } finally {
      state.busy = false;
      setProgress("", 0);
      render();
    }
  }

  async function exportAria2List() {
    if (state.busy) return;
    const targets = getTargetSessions();
    if (!targets.length) return showToast("请先勾选课次");
    if (PLATFORM === "legacy") {
      state.busy = true;
      state.cancelled = false;
      render();
      try {
        await ensureSessionsVideos(targets, (txt, pct) => setProgress(txt, pct));
      } finally {
        state.busy = false;
        setProgress("", 0);
        render();
      }
      if (state.cancelled) return showToast("已取消导出");
    }
    const courseClean = sanitizeName(state.courseMeta.courseName);
    const ua = navigator.userAgent;
    const lang = buildAcceptLanguage();
    const orig = location.origin;
    const lines = [];
    for (const s of targets) {
      const v = resolveSessionVideo(s, state.selectedSeat);
      if (v) {
        lines.push(
          v.url,
          `  out=${courseClean}_${sessionBaseName(s)}_${sanitizeName(v.seat)}.mp4`,
          `  referer=${safeReferer(v.url)}`,
          `  user-agent=${ua}`,
          `  header=Origin: ${orig}`,
          `  header=Accept: */*`,
          `  header=Accept-Language: ${lang}`,
          `  header=Sec-Fetch-Dest: video`,
          `  header=Sec-Fetch-Mode: no-cors`,
          `  header=Sec-Fetch-Site: ${secFetchSite(v.url)}`,
          ""
        );
      }
    }
    if (!lines.length) return showToast("未找到视频直链");
    saveText(lines.join("\n"), `${courseClean}_aria2.txt`);
    showToast(PLATFORM === "legacy" ? "已导出 aria2 清单（签名直链请尽快下载）" : "已导出 aria2 清单");
  }

  async function exportAudioScript(platform) {
    if (state.busy) return;
    const targets = getTargetSessions();
    if (!targets.length) return showToast("请先勾选课次");
    if (PLATFORM === "legacy") {
      state.busy = true;
      state.cancelled = false;
      render();
      try {
        await ensureSessionsVideos(targets, (txt, pct) => setProgress(txt, pct));
      } finally {
        state.busy = false;
        setProgress("", 0);
        render();
      }
      if (state.cancelled) return showToast("已取消导出");
    }
    const courseClean = sanitizeName(state.courseMeta.courseName);
    const items = [];
    for (const s of targets) {
      const main = getMainAudioVideo(s);
      if (!main || main.audioStatus === "none" || main.audioStatus === "verified_silent") continue;
      items.push({ url: main.url, out: `${courseClean}_${sessionBaseName(s)}.m4a` });
    }
    if (!items.length) return showToast("无有效音频流");

    const ua = navigator.userAgent;
    const lang = buildAcceptLanguage();
    const ref = safeReferer(items[0].url);
    const orig = location.origin;
    const shEsc = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const fetchSite = secFetchSite(items[0].url);
    const ffShHeaders = [
      `Referer: ${shEsc(ref)}`,
      `Origin: ${shEsc(orig)}`,
      "Accept: */*",
      `Accept-Language: ${shEsc(lang)}`,
      "Sec-Fetch-Dest: video",
      "Sec-Fetch-Mode: no-cors",
      `Sec-Fetch-Site: ${fetchSite}`,
      "",
    ].join("\\r\\n");

    if (platform === "sh") {
      const cmds = [];
      items.forEach((it, idx) => {
        cmds.push(
          `ffmpeg -y -user_agent '${shEsc(ua)}' -headers $'${ffShHeaders}' -i '${shEsc(it.url)}' -vn -c:a copy '${shEsc(it.out)}'`
        );
        if (idx < items.length - 1) cmds.push("sleep 2");
      });
      saveText(
        [
          "#!/usr/bin/env bash",
          "set -e",
          `mkdir -p '${shEsc(courseClean + "_纯音频")}'`,
          `cd '${shEsc(courseClean + "_纯音频")}'`,
          ...cmds,
          "",
        ].join("\n"),
        `${courseClean}_提取纯音频.sh`,
        "application/x-sh;charset=utf-8"
      );
      showToast(PLATFORM === "legacy" ? "已导出 .sh 脚本（签名直链请尽快执行）" : "已导出 .sh 脚本");
    } else {
      const batEsc = (s) => String(s).replace(/%/g, "%%").replace(/"/g, '""');
      const cmds = [];
      items.forEach((it, idx) => {
        cmds.push(
          `ffmpeg -y -user_agent "${batEsc(ua)}" -referer "${batEsc(ref)}" -headers "Origin: ${batEsc(orig)}!CRLF!Accept: */*!CRLF!Accept-Language: ${batEsc(lang)}!CRLF!Sec-Fetch-Dest: video!CRLF!Sec-Fetch-Mode: no-cors!CRLF!Sec-Fetch-Site: ${fetchSite}!CRLF!" -i "${batEsc(it.url)}" -vn -c:a copy "${batEsc(it.out)}"`
        );
        if (idx < items.length - 1) cmds.push("timeout /t 2 /nobreak >nul");
      });
      saveText(
        [
          "@echo off",
          "setlocal EnableDelayedExpansion",
          "chcp 65001 >nul",
          "for /f %%a in ('copy /Z \"%~dpf0\" nul') do set \"CR=%%a\"",
          "(set LF=^",
          "",
          ")",
          "set \"CRLF=!CR!!LF!\"",
          `if not exist "${batEsc(courseClean + "_纯音频")}" mkdir "${batEsc(courseClean + "_纯音频")}"`,
          `cd /d "${batEsc(courseClean + "_纯音频")}"`,
          ...cmds,
          "pause",
          "",
        ].join("\r\n"),
        `${courseClean}_提取纯音频.bat`
      );
      showToast(PLATFORM === "legacy" ? "已导出 .bat 脚本（签名直链请尽快执行）" : "已导出 .bat 脚本");
    }
  }

  function injectStyles() {
    if (document.getElementById(IDS.style)) return;
    const style = document.createElement("style");
    style.id = IDS.style;
    style.textContent = `
      #${IDS.btn} {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 30px;
        padding: 0 13px;
        margin-left: 10px;
        border: 1px solid #e4e4e7;
        border-radius: 999px;
        background-color: #18181b;
        color: #fafafa;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        transition: background-color 160ms cubic-bezier(0.22, 1, 0.36, 1), transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      #${IDS.btn}:hover { background-color: #27272a; }
      #${IDS.btn}:active { transform: scale(0.97); }
      #${IDS.btn}.sufe-exp-floating {
        position: fixed;
        right: 24px;
        bottom: 24px;
        height: 40px;
        padding: 0 18px;
        box-shadow: 0 10px 28px rgba(24, 24, 27, 0.22);
        z-index: 9999;
      }

      #${IDS.dialog} {
        --bg: #ffffff;
        --subtle: #f4f4f5;
        --hover: #fafafa;
        --line: #ececef;
        --line-strong: #d4d4d8;
        --ink: #18181b;
        --ink-2: #52525b;
        --ink-3: #71717a;
        --primary: #18181b;
        --primary-hover: #27272a;
        --ok: #15803d;
        --warn: #b45309;
        --mute: #dc2626;
        position: fixed;
        inset: 12px 12px 12px auto;
        width: min(408px, calc(100vw - 24px));
        height: calc(100dvh - 24px);
        max-height: calc(100dvh - 24px);
        max-width: calc(100vw - 24px);
        margin: 0;
        padding: 0;
        border: 1px solid rgba(24, 24, 27, 0.08);
        border-radius: 16px;
        background-color: var(--bg);
        color: var(--ink);
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.16), 0 2px 10px rgba(0, 0, 0, 0.04);
        overflow: hidden;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
        font-size: 13.5px;
        line-height: 1.45;
        opacity: 0;
        transition-property: opacity, transform, display, overlay;
        transition-duration: 210ms;
        transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
        transition-behavior: allow-discrete;
      }
      @media (prefers-reduced-motion: no-preference) {
        #${IDS.dialog} { transform: translateX(28px); }
      }
      @media (prefers-reduced-motion: reduce) {
        #${IDS.dialog} { transition-duration: 90ms; }
      }
      #${IDS.dialog}[open] {
        display: flex;
        flex-direction: column;
        opacity: 1;
      }
      @media (prefers-reduced-motion: no-preference) {
        #${IDS.dialog}[open] { transform: translateX(0); }
      }
      @starting-style {
        #${IDS.dialog}[open] { opacity: 0; }
      }
      @media (prefers-reduced-motion: no-preference) {
        @starting-style {
          #${IDS.dialog}[open] { transform: translateX(28px); }
        }
      }
      #${IDS.dialog}:modal { overscroll-behavior: contain; }
      #${IDS.dialog}::backdrop {
        background-color: rgba(24, 24, 27, 0);
        backdrop-filter: blur(2px);
        overflow: hidden;
        overscroll-behavior: contain;
        transition-property: background-color, display, overlay;
        transition-duration: 200ms;
        transition-timing-function: ease-out;
        transition-behavior: allow-discrete;
      }
      #${IDS.dialog}[open]::backdrop { background-color: rgba(24, 24, 27, 0.28); }
      @starting-style {
        #${IDS.dialog}[open]::backdrop { background-color: rgba(24, 24, 27, 0); }
      }

      .se-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 20px 22px 14px;
      }
      .se-title {
        margin: 0;
        font-size: 15px;
        font-weight: 600;
        letter-spacing: -0.015em;
        color: var(--ink);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .se-close {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: none;
        border-radius: 8px;
        background-color: transparent;
        color: var(--ink-3);
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 140ms ease-out, color 140ms ease-out;
      }
      .se-close:hover { background-color: var(--subtle); color: var(--ink); }

      .se-scope-wrap { padding: 0 22px 16px; }
      .se-seg {
        display: grid;
        grid-auto-flow: column;
        grid-auto-columns: 1fr;
        padding: 3px;
        border-radius: 10px;
        background-color: var(--subtle);
        gap: 2px;
      }
      .se-seg.compact { border-radius: 8px; padding: 2px; }
      .se-seg-btn {
        height: 32px;
        padding: 0 10px;
        border: none;
        border-radius: 8px;
        background-color: transparent;
        color: var(--ink-2);
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
        transition: background-color 150ms ease-out, color 150ms ease-out, box-shadow 150ms ease-out;
      }
      .se-seg.compact .se-seg-btn { height: 28px; border-radius: 6px; padding: 0 9px; font-size: 12.5px; }
      .se-seg-btn:hover:not(:disabled) { color: var(--ink); }
      .se-seg-btn:disabled { opacity: 0.35; cursor: not-allowed; }
      .se-seg-btn[aria-checked="true"] {
        background-color: var(--bg);
        color: var(--ink);
        font-weight: 600;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08);
      }

      .se-body {
        flex: 1;
        overflow-y: auto;
        padding: 0 22px 18px;
        scrollbar-width: thin;
        scrollbar-color: #d4d4d8 transparent;
      }

      .se-cur-meta {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        padding: 10px 14px;
        margin-bottom: 18px;
        border-radius: 10px;
        background-color: var(--subtle);
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .se-cur-meta-main {
        display: flex;
        align-items: baseline;
        gap: 10px;
        color: var(--ink-2);
      }
      .se-cur-meta-main strong { color: var(--ink); font-weight: 600; }
      .se-cur-meta-sub { color: var(--ink-3); font-size: 12.5px; }

      .se-picker {
        margin-bottom: 12px;
        border: 1px solid var(--line);
        border-radius: 11px;
        overflow: hidden;
      }
      .se-picker-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 7px 12px;
        background-color: var(--hover);
        border-bottom: 1px solid var(--line);
        font-size: 12.5px;
        color: var(--ink-3);
        font-variant-numeric: tabular-nums;
      }
      .se-picker-tools { display: flex; gap: 10px; }
      .se-link {
        padding: 0;
        border: none;
        background: transparent;
        color: var(--ink-2);
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        transition: color 140ms ease-out;
      }
      .se-link:hover:not(:disabled) { color: var(--ink); }
      .se-link:disabled { opacity: 0.4; cursor: not-allowed; }

      .se-picker-list {
        max-height: 204px;
        overflow-y: auto;
        scrollbar-width: thin;
        scrollbar-color: #d4d4d8 transparent;
      }
      .se-pick-row {
        display: grid;
        grid-template-columns: 18px 52px 1fr auto;
        align-items: center;
        gap: 10px;
        padding: 6.5px 12px;
        border-top: 1px solid var(--line);
        font-size: 13px;
        cursor: pointer;
        transition: background-color 120ms ease-out;
      }
      .se-pick-row:first-child { border-top: none; }
      .se-pick-row:hover { background-color: var(--hover); }
      .se-chk {
        appearance: none;
        width: 16px;
        height: 16px;
        margin: 0;
        border: 1.5px solid var(--line-strong);
        border-radius: 5px;
        background-color: var(--bg);
        display: grid;
        place-items: center;
        cursor: pointer;
        transition: background-color 140ms ease-out, border-color 140ms ease-out;
      }
      .se-chk:checked {
        background-color: var(--ink);
        border-color: var(--ink);
      }
      .se-chk:checked::after {
        content: "";
        width: 8px;
        height: 5px;
        border-left: 1.8px solid #fff;
        border-bottom: 1.8px solid #fff;
        transform: rotate(-45deg) translate(0.5px, -1px);
      }
      .se-pick-wk { font-weight: 600; color: var(--ink); font-variant-numeric: tabular-nums; }
      .se-pick-dt { color: var(--ink-2); font-variant-numeric: tabular-nums; }
      .se-pick-sec { color: var(--ink-3); font-size: 12.5px; font-variant-numeric: tabular-nums; }

      .se-tabs {
        display: flex;
        gap: 20px;
        border-bottom: 1px solid var(--line);
        margin-bottom: 12px;
      }
      .se-tab {
        position: relative;
        padding: 0 0 9px;
        border: none;
        background: transparent;
        font-size: 14px;
        font-weight: 500;
        color: var(--ink-3);
        cursor: pointer;
        transition: color 150ms ease-out;
      }
      .se-tab:hover { color: var(--ink); }
      .se-tab[aria-selected="true"] {
        color: var(--ink);
        font-weight: 600;
      }
      .se-tab[aria-selected="true"]::after {
        content: "";
        position: absolute;
        left: 0;
        right: 0;
        bottom: -1px;
        height: 2px;
        border-radius: 2px;
        background-color: var(--ink);
      }

      .se-rows { display: flex; flex-direction: column; }
      .se-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 14px;
        padding: 10px 0;
        border-top: 1px solid var(--line);
      }
      .se-row:first-child { padding-top: 2px; border-top: none; }
      .se-row-col {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 10px 0;
        border-top: 1px solid var(--line);
      }
      .se-row-col:first-child { padding-top: 2px; border-top: none; }
      .se-label {
        font-size: 13.5px;
        font-weight: 500;
        color: var(--ink);
        white-space: nowrap;
      }
      .se-label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .se-switch {
        appearance: none;
        position: relative;
        width: 38px;
        height: 22px;
        margin: 0;
        border: none;
        border-radius: 999px;
        background-color: #d4d4d8;
        cursor: pointer;
        flex-shrink: 0;
        transition: background-color 160ms ease-out;
      }
      .se-switch::after {
        content: "";
        position: absolute;
        top: 2px;
        left: 2px;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background-color: #fff;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
        transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      .se-switch:checked { background-color: var(--ink); }
      .se-switch:checked::after { transform: translateX(16px); }
      .se-switch:disabled { opacity: 0.4; cursor: not-allowed; }

      .se-cam-list { display: flex; flex-direction: column; gap: 8px; }
      .se-cam-opt {
        display: grid;
        grid-template-columns: 18px 1fr auto;
        align-items: center;
        gap: 12px;
        padding: 12px 14px;
        border: 1px solid var(--line);
        border-radius: 11px;
        background-color: var(--bg);
        cursor: pointer;
        transition: border-color 150ms ease-out, background-color 150ms ease-out;
      }
      .se-cam-opt:hover { background-color: var(--hover); }
      .se-cam-opt.selected {
        border-color: var(--ink);
        background-color: var(--hover);
      }
      .se-radio {
        width: 16px;
        height: 16px;
        border-radius: 50%;
        border: 1.5px solid var(--line-strong);
        display: grid;
        place-items: center;
        transition: border-color 150ms ease-out;
      }
      .se-cam-opt.selected .se-radio { border-color: var(--ink); }
      .se-cam-opt.selected .se-radio::after {
        content: "";
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background-color: var(--ink);
      }
      .se-cam-main { display: flex; flex-direction: column; gap: 2px; }
      .se-cam-name { font-size: 13.5px; font-weight: 600; color: var(--ink); }
      .se-cam-spec { font-size: 12.5px; color: var(--ink-3); font-variant-numeric: tabular-nums; display: flex; gap: 8px; }

      .se-status {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
      }
      .se-dot { width: 6px; height: 6px; border-radius: 50%; flex-shrink: 0; }
      .se-status.ok { color: var(--ok); }
      .se-status.ok .se-dot { background-color: var(--ok); }
      .se-status.warn { color: var(--warn); }
      .se-status.warn .se-dot { background-color: var(--warn); }
      .se-status.mute { color: var(--mute); }
      .se-status.mute .se-dot { background-color: var(--mute); }
      .se-status.neutral { color: var(--ink-3); }
      .se-status.neutral .se-dot { background-color: #a1a1aa; }

      .se-audio-box {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 14px;
        border-radius: 11px;
        background-color: var(--subtle);
        font-size: 13px;
      }
      .se-audio-box strong { color: var(--ink); font-weight: 600; }

      .se-foot {
        padding: 14px 22px 18px;
        border-top: 1px solid var(--line);
        background-color: var(--bg);
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .se-cta {
        width: 100%;
        height: 42px;
        border: none;
        border-radius: 10px;
        background-color: var(--primary);
        color: #fff;
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.01em;
        cursor: pointer;
        font-variant-numeric: tabular-nums;
        transition: background-color 150ms ease-out, transform 120ms ease-out;
      }
      .se-cta:hover:not(:disabled) { background-color: var(--primary-hover); }
      .se-cta:active:not(:disabled) { transform: scale(0.99); }
      .se-cta:disabled { opacity: 0.4; cursor: not-allowed; }

      .se-sub-actions {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 18px;
        min-height: 20px;
      }

      #sufe-exp-progress {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px 14px;
        border-radius: 10px;
        background-color: var(--subtle);
      }
      #sufe-exp-progress[hidden] { display: none; }
      .se-prog-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        font-size: 12.5px;
        color: var(--ink);
        font-variant-numeric: tabular-nums;
      }
      .se-prog-bar {
        height: 4px;
        border-radius: 999px;
        background-color: #e4e4e7;
        overflow: hidden;
      }
      .sufe-exp-prog-fill {
        height: 100%;
        width: 0%;
        background-color: var(--ink);
        transition: width 180ms ease-out;
      }

      .se-empty {
        padding: 56px 0;
        text-align: center;
        color: var(--ink-3);
        font-size: 13.5px;
      }

      #${IDS.toast} {
        position: fixed;
        inset: auto;
        top: 20px;
        left: 50%;
        margin: 0;
        border: none;
        transform: translateX(-50%) translateY(-8px);
        background-color: #18181b;
        color: #fafafa;
        padding: 9px 16px;
        border-radius: 10px;
        font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
        font-size: 13px;
        opacity: 0;
        pointer-events: none;
        z-index: 2147483647;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.22);
        transition: opacity 160ms ease-out, transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
      }
      #${IDS.toast}.show {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }
    `;
    document.head.appendChild(style);
  }

  function ensureDialog() {
    let dialog = document.getElementById(IDS.dialog);
    if (dialog) return dialog;

    dialog = document.createElement("dialog");
    dialog.id = IDS.dialog;
    dialog.setAttribute("closedby", "any");
    dialog.setAttribute("aria-labelledby", "se-title");
    dialog.innerHTML = `
      <div class="se-head">
        <h1 class="se-title" id="se-title">导出</h1>
        <button type="button" class="se-close" id="se-close" aria-label="关闭">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
            <path d="M4 4l8 8M12 4l-8 8"/>
          </svg>
        </button>
      </div>
      <div class="se-scope-wrap" id="se-scope"></div>
      <div class="se-body" id="se-body"></div>
      <div class="se-foot" id="se-foot"></div>
    `;
    document.body.appendChild(dialog);

    if (!("closedBy" in HTMLDialogElement.prototype)) {
      const outside = (e) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = outside(e);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && outside(e)) dialog.close();
      });
    }

    dialog.querySelector("#se-close").addEventListener("click", () => dialog.close());
    return dialog;
  }

  function render() {
    const titleEl = document.getElementById("se-title");
    const scopeEl = document.getElementById("se-scope");
    const bodyEl = document.getElementById("se-body");
    const footEl = document.getElementById("se-foot");
    if (!bodyEl) return;

    if (state.courseMeta && titleEl) titleEl.textContent = state.courseMeta.courseName;

    if (state.loading) {
      scopeEl.innerHTML = "";
      bodyEl.innerHTML = `<div class="se-empty">读取课程信息</div>`;
      footEl.innerHTML = "";
      return;
    }

    if (state.error) {
      scopeEl.innerHTML = "";
      bodyEl.innerHTML = `<div class="se-empty" style="color:#dc2626;">${escHtml(state.error)}</div>`;
      footEl.innerHTML = `<button type="button" class="se-cta" id="se-retry">重新加载</button>`;
      footEl.querySelector("#se-retry")?.addEventListener("click", () => ensureCourseData(true));
      return;
    }

    if (!state.sessions.length) {
      scopeEl.innerHTML = "";
      bodyEl.innerHTML = `<div class="se-empty">暂无录播课次</div>`;
      footEl.innerHTML = "";
      return;
    }

    const cur = getCurrentSession();
    const targets = getTargetSessions();
    const isBatch = state.scope === "batch";
    const dis = state.busy ? "disabled" : "";

    scopeEl.innerHTML = `
      <div class="se-seg" role="radiogroup" aria-label="导出范围">
        <button type="button" class="se-seg-btn" role="radio" data-scope="current" aria-checked="${!isBatch}" ${dis}>本节</button>
        <button type="button" class="se-seg-btn" role="radio" data-scope="batch" aria-checked="${isBatch}" ${dis}>多选 ${state.selectedKeys.size}/${state.sessions.length}</button>
      </div>
    `;
    scopeEl.querySelectorAll("[data-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.scope = btn.dataset.scope;
        if (state.scope === "batch" && state.selectedSeat !== "auto") {
          const allSeats = new Set(state.sessions.flatMap((s) => s.videos.map((v) => v.seat)));
          if (!allSeats.has(state.selectedSeat)) state.selectedSeat = "auto";
        }
        render();
      });
    });

    const scopePanelHtml = isBatch
      ? `
        <div class="se-picker">
          <div class="se-picker-bar">
            <span>已选 ${state.selectedKeys.size} 节</span>
            <div class="se-picker-tools">
              <button type="button" class="se-link" id="se-sel-all" ${dis}>全选</button>
              <button type="button" class="se-link" id="se-sel-inv" ${dis}>反选</button>
            </div>
          </div>
          <div class="se-picker-list">
            ${state.sessions
              .map(
                (s) => `
                <label class="se-pick-row">
                  <input type="checkbox" class="se-chk" data-key="${escHtml(s.key)}" ${state.selectedKeys.has(s.key) ? "checked" : ""} ${dis}>
                  <span class="se-pick-wk">第${escHtml(s.week)}周</span>
                  <span class="se-pick-dt">${escHtml(s.weekDate.slice(5))} ${escHtml(s.weekDay)}</span>
                  <span class="se-pick-sec">${escHtml(s.section)}节</span>
                </label>`
              )
              .join("")}
          </div>
        </div>`
      : `
        <div class="se-cur-meta">
          <div class="se-cur-meta-main">
            <strong>第${escHtml(cur.week)}周</strong>
            <span>${escHtml(cur.weekDate)}</span>
            <span>${escHtml(cur.weekDay)} ${escHtml(cur.section)}节</span>
          </div>
          <span class="se-cur-meta-sub">${escHtml(state.courseMeta.teachers)}</span>
        </div>`;

    const tabsHtml = `
      <div class="se-tabs" role="tablist">
        <button type="button" class="se-tab" role="tab" data-cat="doc" aria-selected="${state.category === "doc"}" ${dis}>文稿</button>
        <button type="button" class="se-tab" role="tab" data-cat="media" aria-selected="${state.category === "media"}" ${dis}>音视频</button>
      </div>
    `;

    let contentHtml = "";
    let ctaLabel = "";
    let subActionsHtml = "";

    if (state.category === "doc") {
      const isSummary = state.contentMode === "summary";
      if (isSummary && (state.docFormat === "vtt" || state.docFormat === "srt")) state.docFormat = "md";
      const isSubtitle = state.docFormat === "vtt" || state.docFormat === "srt";

      contentHtml = `
        <div class="se-rows">
          <div class="se-row-col">
            <span class="se-label">内容</span>
            <div class="se-seg compact" role="radiogroup" aria-label="文稿内容">
              ${[
                ["combined", "合并稿"],
                ["transcript", "仅转写"],
                ["summary", "仅提纲"],
              ]
                .map(
                  ([val, label]) =>
                    `<button type="button" class="se-seg-btn" role="radio" data-cmode="${val}" aria-checked="${state.contentMode === val}" ${dis}>${label}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="se-row-col">
            <span class="se-label">格式</span>
            <div class="se-seg compact" role="radiogroup" aria-label="文件格式">
              ${[
                ["md", "Markdown", false],
                ["txt", "TXT", false],
                ["srt", "SRT", isSummary],
                ["vtt", "VTT", isSummary],
              ]
                .map(
                  ([val, label, disabled]) =>
                    `<button type="button" class="se-seg-btn" role="radio" data-fmt="${val}" aria-checked="${state.docFormat === val}" ${disabled || state.busy ? "disabled" : ""}>${label}</button>`
                )
                .join("")}
            </div>
          </div>
          <div class="se-row">
            <label class="se-label" for="se-ts">时间戳</label>
            <input type="checkbox" role="switch" class="se-switch" id="se-ts" ${isSubtitle || state.includeTimestamps ? "checked" : ""} ${isSubtitle || state.busy ? "disabled" : ""}>
          </div>
          ${
            isBatch && state.docFormat === "md"
              ? `
                <div class="se-row">
                  <span class="se-label">输出</span>
                  <div class="se-seg compact" style="width:176px;" role="radiogroup" aria-label="输出方式">
                    <button type="button" class="se-seg-btn" role="radio" data-pack="zip" aria-checked="${state.batchPack === "zip"}" ${dis}>ZIP 分节</button>
                    <button type="button" class="se-seg-btn" role="radio" data-pack="merge" aria-checked="${state.batchPack === "merge"}" ${dis}>合并单文件</button>
                  </div>
                </div>`
              : ""
          }
        </div>
      `;

      const fmtName = { md: "Markdown", txt: "TXT", srt: "SRT", vtt: "VTT" }[state.docFormat];
      ctaLabel = isBatch
        ? state.docFormat === "md" && state.batchPack === "merge"
          ? `合并导出 ${targets.length} 节 ${fmtName}`
          : `打包导出 ${targets.length} 节 ${fmtName}`
        : `导出 ${fmtName}`;
    } else {
      const seatSet = [];
      for (const s of state.sessions) {
        for (const v of s.videos) if (!seatSet.includes(v.seat)) seatSet.push(v.seat);
      }

      if (state.mediaKind === "audio") {
        const mainCur = getMainAudioVideo(cur);
        const mainMeta = mainCur ? getAudioMeta(mainCur) : null;
        contentHtml = `
          <div class="se-rows">
            <div class="se-row-col">
              <span class="se-label">类型</span>
              <div class="se-seg compact" role="radiogroup" aria-label="媒体类型">
                <button type="button" class="se-seg-btn" role="radio" data-mkind="video" aria-checked="false" ${dis}>视频 MP4</button>
                <button type="button" class="se-seg-btn" role="radio" data-mkind="audio" aria-checked="true" ${dis}>纯音频 M4A</button>
              </div>
            </div>
            <div class="se-row-col">
              <div class="se-label-row">
                <span class="se-label">音源</span>
                <button type="button" class="se-link" id="se-probe" ${state.probingAudio || state.busy ? "disabled" : ""}>${state.probingAudio ? "检测中" : "实测音源"}</button>
              </div>
              <div class="se-audio-box">
                <div><strong>${escHtml(mainCur ? mainCur.seat : "无有效音轨")}</strong>${mainMeta?.codec ? ` <span style="color:#71717a;margin-left:6px;">${escHtml(mainMeta.codec)}</span>` : ""}</div>
                ${mainMeta ? `<span class="se-status ${mainMeta.tone}"><i class="se-dot"></i>${escHtml(mainMeta.detail || mainMeta.label)}</span>` : ""}
              </div>
            </div>
          </div>
        `;
        ctaLabel = isBatch ? `批量提取 ${targets.length} 节纯音频` : "提取纯音频 M4A";
        subActionsHtml = `
          <button type="button" class="se-link" id="se-sh" ${dis}>导出 .sh</button>
          <button type="button" class="se-link" id="se-bat" ${dis}>导出 .bat</button>
        `;
      } else {
        const curSelectedVid = resolveSessionVideo(cur, state.selectedSeat);
        const mainCur = getMainAudioVideo(cur);
        const canAutoMux = !isBatch && curSelectedVid && isAudioUnavailable(curSelectedVid.audioStatus) && mainCur && mainCur.videoId !== curSelectedVid.videoId;

        const camOptionsHtml = isBatch
          ? [
              ["auto", "自动匹配主音源", "每节优先有声机位", null],
              ...seatSet.map((seat) => [seat, seat, "", null]),
            ]
              .map(
                ([val, name, sub]) => `
                <div class="se-cam-opt ${state.selectedSeat === val ? "selected" : ""}" data-seat="${escHtml(val)}">
                  <span class="se-radio"></span>
                  <div class="se-cam-main">
                    <span class="se-cam-name">${escHtml(name)}</span>
                    ${sub ? `<span class="se-cam-spec">${escHtml(sub)}</span>` : ""}
                  </div>
                  <span></span>
                </div>`
              )
              .join("")
          : cur.videos
              .map((v) => {
                const meta = getAudioMeta(v);
                const selected = curSelectedVid && curSelectedVid.videoId === v.videoId;
                return `
                  <div class="se-cam-opt ${selected ? "selected" : ""}" data-seat="${escHtml(v.seat)}">
                    <span class="se-radio"></span>
                    <div class="se-cam-main">
                      <span class="se-cam-name">${escHtml(v.seat)}</span>
                      <span class="se-cam-spec">
                        <span>${escHtml(v.fileSize || "MP4")}</span>
                        ${meta.codec ? `<span>${escHtml(meta.codec)}</span>` : ""}
                      </span>
                    </div>
                    <span class="se-status ${meta.tone}"><i class="se-dot"></i>${escHtml(meta.detail ? `${meta.label} ${meta.detail}` : meta.label)}</span>
                  </div>`;
              })
              .join("");

        contentHtml = `
          <div class="se-rows">
            <div class="se-row-col">
              <span class="se-label">类型</span>
              <div class="se-seg compact" role="radiogroup" aria-label="媒体类型">
                <button type="button" class="se-seg-btn" role="radio" data-mkind="video" aria-checked="true" ${dis}>视频 MP4</button>
                <button type="button" class="se-seg-btn" role="radio" data-mkind="audio" aria-checked="false" ${dis}>纯音频 M4A</button>
              </div>
            </div>
            <div class="se-row-col">
              <div class="se-label-row">
                <span class="se-label">机位</span>
                ${!isBatch ? `<button type="button" class="se-link" id="se-probe" ${state.probingAudio || state.busy ? "disabled" : ""}>${state.probingAudio ? "检测中" : "实测音源"}</button>` : ""}
              </div>
              <div class="se-cam-list">${camOptionsHtml}</div>
            </div>
            ${
              canAutoMux
                ? `
                  <div class="se-row">
                    <label class="se-label" for="se-mux">合入主音源</label>
                    <input type="checkbox" role="switch" class="se-switch" id="se-mux" ${state.autoMuxAudio ? "checked" : ""} ${dis}>
                  </div>`
                : ""
            }
          </div>
        `;

        if (isBatch) {
          ctaLabel = `批量下载 ${targets.length} 节 MP4`;
          subActionsHtml = `<button type="button" class="se-link" id="se-aria2" ${dis}>导出 aria2 清单</button>`;
        } else if (canAutoMux && state.autoMuxAudio) {
          ctaLabel = `合流保存 ${curSelectedVid.seat}`;
          subActionsHtml = `<button type="button" class="se-link" id="se-copy-url" ${dis}>复制直链</button>`;
        } else {
          ctaLabel = `下载 ${curSelectedVid ? curSelectedVid.seat : "MP4"}`;
          subActionsHtml = `<button type="button" class="se-link" id="se-copy-url" ${dis}>复制直链</button>`;
        }
      }
    }

    const prevPickerScroll = bodyEl.querySelector(".se-picker-list")?.scrollTop || 0;
    bodyEl.innerHTML = `${scopePanelHtml}${tabsHtml}${contentHtml}`;
    const newPickerList = bodyEl.querySelector(".se-picker-list");
    if (newPickerList && prevPickerScroll) newPickerList.scrollTop = prevPickerScroll;

    footEl.innerHTML = `
      <div id="sufe-exp-progress" hidden>
        <div class="se-prog-top">
          <span class="sufe-exp-prog-text"></span>
          <button type="button" class="se-link" id="se-cancel">取消</button>
        </div>
        <div class="se-prog-bar"><div class="sufe-exp-prog-fill"></div></div>
      </div>
      <button type="button" class="se-cta" id="se-go" ${!targets.length || state.busy ? "disabled" : ""}>${escHtml(ctaLabel)}</button>
      ${subActionsHtml ? `<div class="se-sub-actions">${subActionsHtml}</div>` : ""}
    `;

    bodyEl.querySelectorAll(".se-chk").forEach((chk) => {
      chk.addEventListener("change", () => {
        if (chk.checked) state.selectedKeys.add(chk.dataset.key);
        else state.selectedKeys.delete(chk.dataset.key);
        render();
      });
    });
    bodyEl.querySelector("#se-sel-all")?.addEventListener("click", () => {
      state.selectedKeys = new Set(state.sessions.map((s) => s.key));
      render();
    });
    bodyEl.querySelector("#se-sel-inv")?.addEventListener("click", () => {
      state.selectedKeys = new Set(state.sessions.filter((s) => !state.selectedKeys.has(s.key)).map((s) => s.key));
      render();
    });
    bodyEl.querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.category = btn.dataset.cat;
        render();
      });
    });
    bodyEl.querySelectorAll("[data-cmode]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.contentMode = btn.dataset.cmode;
        render();
      });
    });
    bodyEl.querySelectorAll("[data-fmt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.docFormat = btn.dataset.fmt;
        render();
      });
    });
    bodyEl.querySelectorAll("[data-pack]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.batchPack = btn.dataset.pack;
        render();
      });
    });
    bodyEl.querySelector("#se-ts")?.addEventListener("change", (e) => {
      state.includeTimestamps = e.target.checked;
    });
    bodyEl.querySelectorAll("[data-mkind]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.mediaKind = btn.dataset.mkind;
        render();
      });
    });
    bodyEl.querySelectorAll("[data-seat]").forEach((opt) => {
      opt.addEventListener("click", () => {
        if (state.busy) return;
        state.selectedSeat = opt.dataset.seat;
        render();
      });
    });
    bodyEl.querySelector("#se-mux")?.addEventListener("change", (e) => {
      state.autoMuxAudio = e.target.checked;
      render();
    });
    bodyEl.querySelector("#se-probe")?.addEventListener("click", () => runSessionAudioProbe(cur));

    footEl.querySelector("#se-cancel")?.addEventListener("click", () => {
      state.cancelled = true;
      state.abortCtrl?.abort();
    });
    footEl.querySelector("#se-go")?.addEventListener("click", () => {
      if (state.category === "doc") executeDocExport();
      else executeMediaExport();
    });
    footEl.querySelector("#se-copy-url")?.addEventListener("click", () => {
      const v = resolveSessionVideo(cur, state.selectedSeat);
      if (v) copyText(v.url).then(() => showToast("已复制直链"));
    });
    footEl.querySelector("#se-aria2")?.addEventListener("click", () => exportAria2List());
    footEl.querySelector("#se-sh")?.addEventListener("click", () => exportAudioScript("sh"));
    footEl.querySelector("#se-bat")?.addEventListener("click", () => exportAudioScript("bat"));
  }

  function openModal() {
    const dialog = ensureDialog();
    if (!dialog.open) dialog.showModal();
    ensureCourseData();
  }

  function mountTriggerButton() {
    injectStyles();
    const existing = document.getElementById(IDS.btn);
    if (!isSupportedRoute()) {
      existing?.remove();
      const dialog = document.getElementById(IDS.dialog);
      if (dialog?.open) dialog.close();
      return;
    }

    const mountTarget =
      PLATFORM === "legacy"
        ? document.querySelector("header .header-right, .play-header .right-wrapper, .vod-he-app-detail-top-header .right")
        : document.querySelector(".classroom_feedback");
    const iconSvg = `<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2v8M4.5 7L8 10.5 11.5 7M2.5 13h11"/></svg>`;

    if (mountTarget) {
      if (existing && existing.parentElement === mountTarget) return;
      existing?.remove();
      const btn = document.createElement("button");
      btn.id = IDS.btn;
      btn.type = "button";
      btn.innerHTML = `${iconSvg}<span>导出</span>`;
      btn.addEventListener("click", openModal);
      mountTarget.appendChild(btn);
      return;
    }

    if (!existing) {
      const btn = document.createElement("button");
      btn.id = IDS.btn;
      btn.type = "button";
      btn.className = "sufe-exp-floating";
      btn.innerHTML = `${iconSvg}<span>导出</span>`;
      btn.addEventListener("click", openModal);
      document.body.appendChild(btn);
    }
  }

  mountTriggerButton();
  new MutationObserver(mountTriggerButton).observe(document.body, { childList: true, subtree: true });
  const onRouteChange = () => {
    mountTriggerButton();
    if (document.getElementById(IDS.dialog)?.open) ensureCourseData();
  };
  window.addEventListener("popstate", onRouteChange);
  window.addEventListener("hashchange", onRouteChange);
})();
