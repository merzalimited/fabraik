// content.mjs — the content validators of the document lane. Each takes a blob's bytes, bounds them before decoding,
// and returns the reason it refuses them, or null when the content passes.
//
//   svgRefusal(bytes)                   a strict allowlist of elements, attributes and value grammars, within 256 KiB
//   rasterRefusal(extension, bytes)     a structural walk to the format's terminator with no byte after it, within
//                                       5 MiB and 16,777,216 pixels; the extension must name the format
//   proseRefusal(bytes)                 strict UTF-8 with no NUL or bidi control, and, outside code, no raw HTML and no
//                                       unsafe link scheme, within 256 KiB. A bounded scanner, not a Markdown parser
//   sourceRefusal(bytes)                strict UTF-8 with no NUL, so a reviewer reads every byte of a light-code blob

import { crc32 } from 'node:zlib';

const KIB = 1024;
const SVG_MAX_BYTES = 256 * KIB;
const PROSE_MAX_BYTES = 256 * KIB;
const RASTER_MAX_BYTES = 5 * KIB * KIB;
const RASTER_MAX_PIXELS = 16_777_216;

function decodedText(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return null;
  }
}

// SVG

const NUMBER = String.raw`[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?`;
const ID = String.raw`[A-Za-z_][A-Za-z0-9_.-]*`;
const LOCAL_URL = String.raw`url\(#${ID}\)`;
const TRANSFORM_CALL = String.raw`(?:matrix|translate|scale|rotate|skewX|skewY)\s*\(\s*${NUMBER}(?:[\s,]+${NUMBER})*\s*\)`;
const COLOUR_ARGUMENT = String.raw`${NUMBER}%?`;
const full = (pattern) => new RegExp(`^(?:${pattern})$`);

const LENGTH = full(String.raw`${NUMBER}(?:px|%|em)?`);
const OPACITY = full(String.raw`${NUMBER}%?`);
const NUMBER_LIST = /^[0-9.+\-eE,\s]+$/;
const PATH_DATA = /^[MmZzLlHhVvCcSsQqTtAa0-9.+\-eE,\s]+$/;
const TRANSFORM = full(String.raw`\s*${TRANSFORM_CALL}(?:[\s,]*${TRANSFORM_CALL})*\s*`);
// `none`, `currentColor` and `transparent` are letters-only colour names.
const PAINT = full(
  String.raw`#(?:[0-9A-Fa-f]{3,4}|[0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})|[A-Za-z]+|rgba?\(\s*${COLOUR_ARGUMENT}(?:\s*,\s*${COLOUR_ARGUMENT})*\s*\)|${LOCAL_URL}`,
);
const plainText = /^(?:(?!\/\*)[^\\()@;:<&])*$/;

/** @type {Record<string, RegExp>} */
const ATTRIBUTES = {
  xmlns: /^http:\/\/www\.w3\.org\/2000\/svg$/,
  'xmlns:xlink': /^http:\/\/www\.w3\.org\/1999\/xlink$/,
  ...Object.fromEntries(
    ['width', 'height', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'offset', 'stroke-width', 'font-size'].map((name) => [name, LENGTH]),
  ),
  ...Object.fromEntries(['opacity', 'fill-opacity', 'stroke-opacity', 'stop-opacity'].map((name) => [name, OPACITY])),
  ...Object.fromEntries(['viewBox', 'points', 'stroke-dasharray'].map((name) => [name, NUMBER_LIST])),
  d: PATH_DATA,
  transform: TRANSFORM,
  gradientTransform: TRANSFORM,
  fill: PAINT,
  stroke: PAINT,
  'stop-color': PAINT,
  'clip-path': full(`none|${LOCAL_URL}`),
  mask: full(`none|${LOCAL_URL}`),
  href: full(`#${ID}`),
  'xlink:href': full(`#${ID}`),
  'fill-rule': /^(?:nonzero|evenodd)$/,
  'clip-rule': /^(?:nonzero|evenodd)$/,
  'stroke-linecap': /^(?:butt|round|square)$/,
  'stroke-linejoin': /^(?:miter|round|bevel)$/,
  gradientUnits: /^(?:userSpaceOnUse|objectBoundingBox)$/,
  'text-anchor': /^(?:start|middle|end)$/,
  'dominant-baseline': /^[a-z-]+$/,
  role: /^[a-z-]+$/,
  'font-weight': /^(?:normal|bold|[1-9]00)$/,
  preserveAspectRatio: /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?:\s+(?:meet|slice))?$/,
  version: /^1\.[01]$/,
  'aria-hidden': /^(?:true|false)$/,
  focusable: /^(?:true|false)$/,
  id: full(ID),
  class: /^[A-Za-z0-9_\- ]*$/,
  'aria-label': plainText,
  'font-family': plainText,
};

const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'title', 'desc', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text',
  'tspan', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'symbol', 'use',
]);
const TEXT_ELEMENTS = new Set(['title', 'desc', 'text', 'tspan']);
const DECLARATION = /^<\?xml(?:\s[^<>?]*)?\?>/;
const START_TAG = /<([A-Za-z][A-Za-z0-9]*)/y;
const ATTRIBUTE = /\s+([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
const TAG_END = /\s*(\/?)>/y;
const END_TAG = /<\/([A-Za-z][A-Za-z0-9]*)\s*>/y;

function attributeRefusal(name, value) {
  if (/^on/i.test(name)) return `an event handler attribute ${name}`;
  if (!Object.hasOwn(ATTRIBUTES, name)) return `an attribute ${name} outside the allowlist`;
  return ATTRIBUTES[name].test(value) ? null : `a value of ${name} outside its grammar`;
}

// The reason a start tag at `at` is refused, or its name, its end and whether it closes itself.
function startTag(text, at) {
  START_TAG.lastIndex = at;
  const name = START_TAG.exec(text)?.[1];
  if (name === undefined) return { refusal: 'a malformed tag' };
  if (!ELEMENTS.has(name)) {
    return { refusal: ['script', 'style', 'foreignObject'].includes(name) ? `a <${name}> element` : `an element <${name}> outside the allowlist` };
  }
  let position = START_TAG.lastIndex;
  const names = new Set();
  for (;;) {
    ATTRIBUTE.lastIndex = position;
    const attribute = ATTRIBUTE.exec(text);
    if (!attribute) break;
    const [, attributeName, double, single] = attribute;
    if (names.has(attributeName)) return { refusal: `a repeated attribute ${attributeName}` };
    names.add(attributeName);
    const refusal = attributeRefusal(attributeName, double ?? single);
    if (refusal) return { refusal };
    position = ATTRIBUTE.lastIndex;
  }
  TAG_END.lastIndex = position;
  const end = TAG_END.exec(text);
  if (!end) return { refusal: `a malformed <${name}> tag` };
  return { name, end: TAG_END.lastIndex, closed: end[1] === '/' };
}

export function svgRefusal(bytes) {
  if (bytes.length > SVG_MAX_BYTES) return 'an SVG larger than 256 KiB';
  const text = decodedText(bytes);
  if (text === null) return 'an SVG that is not strict UTF-8';
  if (text.startsWith('﻿')) return 'an SVG with a byte-order mark';
  if (text.includes('\0')) return 'an SVG holding a NUL';
  if (text.includes('&')) return 'an entity or character reference';
  const stack = [];
  let rooted = false;
  let position = DECLARATION.exec(text)?.[0].length ?? 0;
  while (position < text.length) {
    const open = text.indexOf('<', position);
    const between = text.slice(position, open === -1 ? text.length : open);
    if (!/^[ \t\r\n]*$/.test(between)) {
      const parent = stack[stack.length - 1];
      if (!TEXT_ELEMENTS.has(parent)) return parent ? `text inside <${parent}>` : 'text outside the svg root';
    }
    if (open === -1) break;
    if (text.startsWith('<!--', open)) {
      const close = text.indexOf('-->', open + 4);
      if (close === -1) return 'an unclosed comment';
      position = close + 3;
    } else if (text.startsWith('<![CDATA[', open)) return 'a CDATA section';
    else if (text.startsWith('<!', open)) return 'a declaration';
    else if (text.startsWith('<?', open)) return 'a processing instruction';
    else if (text.startsWith('</', open)) {
      END_TAG.lastIndex = open;
      const name = END_TAG.exec(text)?.[1];
      if (name === undefined || name !== stack.pop()) return 'unbalanced tags';
      position = END_TAG.lastIndex;
    } else {
      const tag = startTag(text, open);
      if (tag.refusal) return tag.refusal;
      if (stack.length === 0) {
        if (rooted || tag.name !== 'svg') return 'not exactly one svg root';
        rooted = true;
      }
      if (!tag.closed) stack.push(tag.name);
      position = /** @type {number} */ (tag.end);
    }
  }
  if (stack.length > 0) return 'unbalanced tags';
  return rooted ? null : 'not exactly one svg root';
}

// Raster

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const tooManyPixels = (width, height) => width * height > RASTER_MAX_PIXELS;

function pngRefusal(bytes) {
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) return 'not a PNG file';
  let position = 8;
  let header = false;
  while (position + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(position);
    const type = bytes.toString('latin1', position + 4, position + 8);
    const end = position + 12 + length;
    if (end > bytes.length) return 'a PNG chunk runs past the end of the file';
    if (bytes.readUInt32BE(end - 4) !== crc32(bytes.subarray(position + 4, end - 4))) return `a PNG ${type} chunk with a bad CRC`;
    if ((type === 'IHDR') !== (position === 8)) return 'a PNG whose IHDR chunk is not first and alone';
    if (type === 'IHDR') {
      if (length !== 13) return 'a malformed PNG IHDR chunk';
      if (tooManyPixels(bytes.readUInt32BE(position + 8), bytes.readUInt32BE(position + 12))) return 'a PNG over 16 megapixels';
      header = true;
    }
    if (type === 'IEND') return end === bytes.length ? null : 'bytes after the PNG IEND chunk';
    position = end;
  }
  return header ? 'a PNG without its IEND chunk' : 'a PNG without its IHDR chunk';
}

// SOF0 to SOF15, apart from DHT (C4), JPG (C8) and DAC (CC).
const isFrameMarker = (marker) => marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
const isRestartMarker = (marker) => marker >= 0xd0 && marker <= 0xd7;

function jpegRefusal(bytes) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return 'not a JPEG file';
  let position = 2;
  let framed = false;
  while (position + 2 <= bytes.length) {
    if (bytes[position] !== 0xff) return 'a JPEG segment without its marker';
    const marker = bytes[position + 1];
    if (marker === 0xff) {
      position += 1;
      continue;
    }
    if (marker === 0xd9) {
      if (!framed) return 'a JPEG without a frame header';
      return position + 2 === bytes.length ? null : 'bytes after the JPEG EOI marker';
    }
    if (marker === 0x00 || marker === 0x01 || marker === 0xd8 || isRestartMarker(marker)) return 'an unexpected JPEG marker';
    if (position + 4 > bytes.length) break;
    const end = position + 2 + bytes.readUInt16BE(position + 2);
    if (end < position + 4 || end > bytes.length) return 'a JPEG segment runs past the end of the file';
    if (isFrameMarker(marker)) {
      if (framed) return 'a JPEG with more than one frame header';
      if (end < position + 9) return 'a malformed JPEG frame header';
      if (tooManyPixels(bytes.readUInt16BE(position + 7), bytes.readUInt16BE(position + 5))) return 'a JPEG over 16 megapixels';
      framed = true;
    }
    position = end;
    if (marker === 0xda) {
      // Scan data runs to the next marker; a stuffed FF00, a restart marker and fill bytes continue it.
      while (position < bytes.length) {
        if (bytes[position] !== 0xff) position += 1;
        else if (bytes[position + 1] === 0x00 || isRestartMarker(bytes[position + 1])) position += 2;
        else if (bytes[position + 1] === 0xff) position += 1;
        else break;
      }
    }
  }
  return 'a JPEG without its EOI marker';
}

function gifRefusal(bytes) {
  const signature = bytes.toString('latin1', 0, 6);
  if (signature !== 'GIF87a' && signature !== 'GIF89a') return 'not a GIF file';
  if (bytes.length < 13) return 'a GIF without its screen descriptor';
  if (tooManyPixels(bytes.readUInt16LE(6), bytes.readUInt16LE(8))) return 'a GIF over 16 megapixels';
  const colourTable = (packed) => (packed & 0x80 ? 3 * 2 ** ((packed & 0x07) + 1) : 0);
  let position = 13 + colourTable(bytes[10]);
  // Sub-blocks run to an empty block; null when they run past the end of the file.
  const subBlocks = (at) => {
    let index = at;
    while (index < bytes.length) {
      const size = bytes[index];
      index += 1 + size;
      if (size === 0) return index;
    }
    return null;
  };
  while (position < bytes.length) {
    const introducer = bytes[position];
    if (introducer === 0x3b) return position + 1 === bytes.length ? null : 'bytes after the GIF trailer';
    let next = null;
    if (introducer === 0x21) next = subBlocks(position + 2);
    else if (introducer === 0x2c) {
      if (position + 11 > bytes.length) break;
      if (tooManyPixels(bytes.readUInt16LE(position + 5), bytes.readUInt16LE(position + 7))) return 'a GIF over 16 megapixels';
      next = subBlocks(position + 10 + colourTable(bytes[position + 9]) + 1);
    } else return 'an unexpected GIF block';
    if (next === null) break;
    position = next;
  }
  return 'a GIF without its trailer';
}

// The width and height a WebP bitstream chunk declares, or null for a chunk that declares none.
function webpDimensions(type, data) {
  if (type === 'VP8X' && data.length >= 10) return [1 + data.readUIntLE(4, 3), 1 + data.readUIntLE(7, 3)];
  if (type === 'VP8L' && data.length >= 5 && data[0] === 0x2f) {
    const bits = data.readUInt32LE(1);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (type === 'VP8 ' && data.length >= 10 && data[3] === 0x9d && data[4] === 0x01 && data[5] === 0x2a) {
    return [data.readUInt16LE(6) & 0x3fff, data.readUInt16LE(8) & 0x3fff];
  }
  return null;
}

function webpRefusal(bytes) {
  if (bytes.length < 12 || bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') return 'not a WebP file';
  if (bytes.readUInt32LE(4) + 8 !== bytes.length) return 'a WebP whose RIFF length is not the file length';
  let position = 12;
  let sized = false;
  while (position < bytes.length) {
    if (position + 8 > bytes.length) return 'a WebP chunk runs past the end of the file';
    const type = bytes.toString('latin1', position, position + 4);
    const size = bytes.readUInt32LE(position + 4);
    const end = position + 8 + size + (size % 2);
    if (end > bytes.length) return 'a WebP chunk runs past the end of the file';
    const dimensions = webpDimensions(type, bytes.subarray(position + 8, position + 8 + size));
    if (dimensions) {
      if (tooManyPixels(dimensions[0], dimensions[1])) return 'a WebP over 16 megapixels';
      sized = true;
    } else if (['VP8X', 'VP8L', 'VP8 '].includes(type)) return `a malformed WebP ${type.trim()} chunk`;
    position = end;
  }
  return sized ? null : 'a WebP without its dimensions';
}

const RASTER_FORMATS = { png: pngRefusal, jpg: jpegRefusal, jpeg: jpegRefusal, gif: gifRefusal, webp: webpRefusal };

export function rasterRefusal(extension, bytes) {
  if (!Object.hasOwn(RASTER_FORMATS, extension)) return `not a raster extension: ${extension}`;
  if (bytes.length > RASTER_MAX_BYTES) return 'a raster file larger than 5 MiB';
  return RASTER_FORMATS[extension](bytes);
}

// Prose

const BIDI_CONTROL = /[‎‏؜‪-‮⁦-⁩]/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})\s*$/;
const RAW_HTML = /<[A-Za-z/!?]/;
const UNSAFE_SCHEME = /^(?:javascript|data|vbscript|file):/i;
// A link destination: after `](`, or after a reference definition's `]:`, past whitespace and an opening `<`. A
// definition's label may hold single line breaks, never a blank line.
// Known limit: a label read across a removed code fence or a nested bracket can refuse ordinary prose, which then takes the code route.
const LINK_DESTINATIONS = [/\]\(\s*<?([^\s)>]*)/g, /^ {0,3}\[(?:[^\]\\\n]|\\.|\n(?![ \t]*\n))+\]:\s*<?([^\s>]*)/gm];

// The lines outside fenced blocks. A backtick fence's info string holds no backtick, and an unclosed fence runs to the
// end of the text.
function outsideFences(text) {
  const kept = [];
  /** @type {string | null} */
  let fence = null;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (fence) {
      const close = FENCE_CLOSE.exec(line);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
      continue;
    }
    const open = FENCE_OPEN.exec(line);
    if (open && !(open[1][0] === '`' && open[2].includes('`'))) fence = open[1];
    else kept.push(line);
  }
  return kept;
}

// The line without its inline code spans: a run of backticks up to the next run of the same length. A run after a
// backslash opens no span, so an escaped backtick never hides what follows it.
function outsideCodeSpans(line) {
  let result = '';
  let position = 0;
  const run = /`+/g;
  for (let open = run.exec(line); open !== null; open = run.exec(line)) {
    if (line[open.index - 1] === '\\') continue;
    let close = run.exec(line);
    while (close !== null && close[0].length !== open[0].length) close = run.exec(line);
    if (close === null) break;
    result += line.slice(position, open.index);
    position = close.index + close[0].length;
  }
  return result + line.slice(position);
}

export function proseRefusal(bytes) {
  if (bytes.length > PROSE_MAX_BYTES) return 'prose larger than 256 KiB';
  const text = decodedText(bytes);
  if (text === null) return 'prose that is not strict UTF-8';
  if (text.includes('\0')) return 'prose holding a NUL';
  if (BIDI_CONTROL.test(text)) return 'prose holding a bidi control character';
  const visible = outsideFences(text).map(outsideCodeSpans).join('\n');
  if (RAW_HTML.test(visible)) return 'raw HTML outside code';
  for (const pattern of LINK_DESTINATIONS) {
    for (const [, destination] of visible.matchAll(pattern)) {
      const scheme = destination.split(/[/?#]/)[0];
      // An escape or entity in the scheme part could spell an unsafe scheme the plain check cannot see.
      if (/[&\\]/.test(scheme)) return 'a link destination whose scheme is escaped';
      if (UNSAFE_SCHEME.test(destination)) return `a link with an unsafe scheme: ${destination.split(':')[0]}`;
    }
  }
  return null;
}

export function sourceRefusal(bytes) {
  const text = decodedText(bytes);
  return text === null || text.includes('\0') ? 'source that is not strict UTF-8 text' : null;
}
