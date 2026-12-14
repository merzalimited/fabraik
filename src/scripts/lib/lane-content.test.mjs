// lane-content.test.mjs — the lane engine's content validators: the SVG allowlist read directly, and the raster walk,
// the prose scanner and the pdf and video refusal seen through the lane a single added file under docs/ takes.
//
// Every fixture is hand-written here as hex or text, never read from the repository; each refused variant differs
// from an admitted one only in the property its row names.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { classify } from './lane/classify.mjs';
import { proseRefusal, svgRefusal } from './lane/content.mjs';
import { parsePolicy } from './lane/policy.mjs';

// The fixtures, policy and blob store below repeat lane-classify.test.mjs's: the plan gives S1 no shared fixture module.
const hex = (text) => Buffer.from(text.replace(/\s+/g, ''), 'hex');

const PNG1 = hex('89504e470d0a1a0a 0000000d49484452 00000001 00000001 0100000000 376ef924 0000000a49444154 08d76360000000020001 e221bc33 0000000049454e44ae426082');
const JPG1 = hex(
  'ffd8 ffe000104a46494600010100000100010000' +
    'ffdb004300080606070605080707070909080a0c140d0c0b0b0c1912130f141d1a1f1e1d1a1c1c20242e2720222c231c1c2837292c30313434341f27393d38323c2e333432' +
    'ffc0000b080001000101011100' +
    'ffc40014000100000000000000000000000000000008 ffc40014100100000000000000000000000000000000' +
    'ffda0008010100003f00 3fbf ffd9',
);
const GIF1 = hex('474946383961 0100 0100 80 00 00 000000 ffffff 21f904 01 0000 00 00 2c 0000 0000 0100 0100 00 02 02 4401 00 3b');
const WEBP1 = hex('52494646 1a000000 57454250 5650384c 0e000000 2f00000000 071011fd0f4444ff03');
const SVG1 = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1" fill="#000"/></svg>';
// The bytes of .agents/herdr-logo.svg, inlined so the test reads no repository file.
const HERDR_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512" role="img" aria-label="Fabraik"><title>Fabraik</title><rect width="512" height="512" fill="#111C2A"/><path fill="#8BD5EF" d="M139 121 L193 121 L193 229 L337 229 L337 283 L193 283 L193 391 L139 391 Z"/><path fill="#F4B477" d="M211 121 L391 121 L391 175 L211 175 Z"/></svg>\n';

const KIB = 1024;
const MIB = 1024 * KIB;
const RASTERS = { png: PNG1, jpg: JPG1, gif: GIF1, webp: WEBP1 };

// The 1 by 1 fixture of `format` with its declared dimensions set to width by height; the pixel data is unchanged,
// because the walk reads structure, never pixels.
function rasterOfDimensions(format, width, height) {
  const bytes = Buffer.from(RASTERS[format]);
  if (format === 'png') {
    bytes.writeUInt32BE(width, 16);
    bytes.writeUInt32BE(height, 20);
    bytes.writeUInt32BE(crc32(bytes.subarray(12, 29)), 29);
  } else if (format === 'jpg') {
    const frame = bytes.indexOf(Buffer.from([0xff, 0xc0]));
    bytes.writeUInt16BE(height, frame + 5);
    bytes.writeUInt16BE(width, frame + 7);
  } else if (format === 'gif') {
    bytes.writeUInt16LE(width, 6);
    bytes.writeUInt16LE(height, 8);
    const descriptor = bytes.indexOf(0x2c, 19);
    bytes.writeUInt16LE(width, descriptor + 5);
    bytes.writeUInt16LE(height, descriptor + 7);
  } else {
    bytes.writeUInt32LE((width - 1) | ((height - 1) << 14), 21);
  }
  return bytes;
}

// The 1 by 1 fixture of `format` padded to exactly `total` bytes with a structure its walk accepts: a PNG tEXt chunk,
// JPEG comment segments, or a GIF comment extension. A WebP file is always even-sized, so it has no odd-sized form.
function rasterOfSize(format, total) {
  if (format === 'png') {
    const text = Buffer.alloc(total - PNG1.length - 12, 0x78);
    text.write('pad\0', 'latin1');
    const body = Buffer.concat([Buffer.from('tEXt', 'latin1'), text]);
    const frame = Buffer.alloc(8);
    frame.writeUInt32BE(text.length, 0);
    frame.writeUInt32BE(crc32(body), 4);
    return Buffer.concat([PNG1.subarray(0, 33), frame.subarray(0, 4), body, frame.subarray(4), PNG1.subarray(33)]);
  }
  if (format === 'jpg') {
    const segments = [];
    for (let left = total - JPG1.length; left > 0; ) {
      let size = Math.min(left, 65537);
      if (left - size > 0 && left - size < 4) size = left - 4;
      const segment = Buffer.alloc(size, 0x78);
      segment.writeUInt16BE(0xfffe, 0);
      segment.writeUInt16BE(size - 2, 2);
      segments.push(segment);
      left -= size;
    }
    return Buffer.concat([JPG1.subarray(0, 20), ...segments, JPG1.subarray(20)]);
  }
  const blocks = [];
  for (let left = total - GIF1.length - 3; left > 0; ) {
    let size = Math.min(left, 256);
    if (left - size === 1) size = 255;
    const block = Buffer.alloc(size, 0x78);
    block[0] = size - 1;
    blocks.push(block);
    left -= size;
  }
  return Buffer.concat([GIF1.subarray(0, 19), Buffer.from([0x21, 0xfe]), ...blocks, Buffer.from([0]), GIF1.subarray(19)]);
}

const ZERO = '0'.repeat(40);
const BASE = '1'.repeat(40);
const HEAD = '3'.repeat(40);

const ADOPTER = parsePolicy(
  `${JSON.stringify(
    {
      schema: 1,
      direct: ['settings-save', 'inert-asset', 'prose'],
      settingsSave: 'render',
      assets: ['docs/'],
      reviewAssets: [
        { path: '.agents/herdr-logo.png', maxBytes: 1048576 },
        { path: '.agents/herdr-logo.svg', maxBytes: 1048576 },
      ],
      prose: ['docs/', 'README.md', 'GLOSSARY.md'],
      releaseNotes: [],
      instructionRoots: ['docs/LOCAL-CI.md', 'docs/CODING-STANDARDS.md'],
      citations: [],
    },
    null,
    2,
  )}\n`,
);
const EMPTY_MANIFEST = { canonical: 'owner/repo', entries: [], seatDefaults: new Map() };

// The lane of a change that adds only `path` holding `content`, under the adopter policy.
function laneOf(path, content) {
  const bytes = Buffer.from(content);
  const id = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  const entries = [{ status: 'A', oldMode: '000000', newMode: '100644', oldId: ZERO, newId: id, path }];
  const context = {
    readBlob(wanted) {
      if (wanted !== id) throw new Error(`no blob ${wanted}`);
      return bytes;
    },
    instructionChain: () => null,
    manifestAt: () => EMPTY_MANIFEST,
    foldCollision: () => false,
    settingsAt: () => null,
  };
  const diff = { base: BASE, head: HEAD, entries };
  return classify({ diffs: [diff, diff], policy: ADOPTER, context }).lane;
}

const svg = (inner, rootAttributes = '') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg"${rootAttributes} viewBox="0 0 1 1">${inner}</svg>`);
const XLINK = ' xmlns:xlink="http://www.w3.org/1999/xlink"';
const RECT = '<rect width="1" height="1" fill="#000"/>';
const svgOfSize = (total) => Buffer.from(SVG1.replace('</svg>', `${' '.repeat(total - SVG1.length)}</svg>`));

const raster = (name, path, bytes) => ({ name, path, bytes });

function assertRefused(bytes, name, named) {
  const reason = svgRefusal(bytes);
  assert.equal(typeof reason, 'string', `${name} is refused`);
  if (named !== undefined) assert.match(String(reason), named, `${name}'s reason names it`);
}

test('ANTI-REGRESSION lane: the SVG allowlist refuses script, style, foreignObject, links, images, animation, event attributes, entities, declarations and external references', () => {
  for (const element of ['script', 'style', 'foreignObject']) {
    assertRefused(svg(`<${element}/>${RECT}`), `<${element}>`, new RegExp(element));
  }
  for (const element of ['a', 'image', 'feImage', 'animate', 'set', 'animateTransform', 'animateMotion']) {
    assertRefused(svg(`<${element}/>${RECT}`), `<${element}>`);
  }
  assertRefused(svg('<rect width="1" height="1" style="fill:red"/>'), 'an inline style');
  assertRefused(svg(RECT, ' onload="x()"'), 'onload', /event handler/);
  assertRefused(svg('<rect width="1" height="1" fill="red;x:y"/>'), 'a declaration in fill');
  assertRefused(svg(`<title>a &amp; b</title>${RECT}`), 'an entity');
  assertRefused(Buffer.from(`<!DOCTYPE svg>${SVG1}`), 'a document type declaration');
  assertRefused(svg(`<text><![CDATA[x]]></text>${RECT}`), 'a CDATA section');
  assertRefused(Buffer.from(`<?xml version="1.0"?><?xml-stylesheet href="x.css"?>${SVG1}`), 'a stylesheet instruction');
  assertRefused(Buffer.from(`\n<?xml version="1.0"?>${SVG1}`), 'a declaration after offset 0');
  assertRefused(svg('<use href="http://x"/>'), 'an external href');
  assertRefused(svg('<use xlink:href="//x"/>', XLINK), 'a protocol-relative xlink:href');
  assertRefused(svg('<rect width="1" height="1" fill="url(http://x)"/>'), 'an external fill url');
  assertRefused(svg('<rect width="1" height="1" fill="url(\\68ttp://x)"/>'), 'an escaped fill url');
  assertRefused(svg('<rect width="1" height="1" mask="url(#a) x"/>'), 'a fragment url with a trailing value');
  assertRefused(svgOfSize(256 * KIB + 1), 'a file of 256 KiB and 1 byte');
});

test('lane: the SVG allowlist admits gradients, clip paths, masks and local fragment references within 256 KiB', () => {
  const featured = svg(
    '<title>Chart</title>' +
      '<defs>' +
      '<linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="100%" stop-color="#000" stop-opacity="0.5"/></linearGradient>' +
      '<radialGradient id="h" cx="5" cy="5" r="5" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="rgb(10,20,30)"/></radialGradient>' +
      '<clipPath id="c"><rect width="10" height="10"/></clipPath>' +
      '<mask id="m"><rect width="10" height="10" fill="#fff"/></mask>' +
      '<symbol id="s" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></symbol>' +
      '</defs>\n' +
      '<g clip-path="url(#c)" mask="url(#m)"><rect width="10" height="10" fill="url(#g)"/></g>\n' +
      '<use href="#s"/><use xlink:href="#s"/>',
    XLINK,
  );
  /** @type {Array<[string, Buffer]>} */
  const admitted = [
    ['the minimal SVG', Buffer.from(SVG1)],
    ['gradients, a clip path, a mask and local references', featured],
    ['the Herdr logo', Buffer.from(HERDR_LOGO_SVG)],
    ['a declaration at offset 0 and a closed comment', Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<!-- chart -->\n${SVG1}`)],
    ['a file of exactly 256 KiB', svgOfSize(256 * KIB)],
  ];
  for (const [name, bytes] of admitted) assert.equal(svgRefusal(bytes), null, name);
});

test('ANTI-REGRESSION lane: a raster file is admitted only when its structure walks to its terminator with no trailing byte, within 5 MiB and 16 megapixels', () => {
  const formats = Object.keys(RASTERS);
  const admitted = [
    ...formats.map((format) => raster(`a 1 by 1 ${format}`, `docs/a.${format}`, RASTERS[format])),
    raster('a 1 by 1 jpeg', 'docs/a.jpeg', JPG1),
    ...formats.map((format) => raster(`a 4096 by 4096 ${format}`, `docs/a.${format}`, rasterOfDimensions(format, 4096, 4096))),
    ...['png', 'jpg', 'gif'].map((format) => raster(`a ${format} of exactly 5 MiB`, `docs/a.${format}`, rasterOfSize(format, 5 * MIB))),
  ];
  for (const { name, path, bytes } of admitted) assert.equal(laneOf(path, bytes), 'document', name);

  const badCrc = Buffer.from(PNG1);
  badCrc[32] ^= 0xff;
  const longRiff = Buffer.from(WEBP1);
  longRiff.writeUInt32LE(longRiff.length - 6, 4);
  const refused = [
    raster('a png with a bad CRC', 'docs/a.png', badCrc),
    raster('a png without IEND', 'docs/a.png', PNG1.subarray(0, PNG1.length - 12)),
    raster('a jpg without EOI', 'docs/a.jpg', JPG1.subarray(0, JPG1.length - 2)),
    raster('a gif without its trailer', 'docs/a.gif', GIF1.subarray(0, GIF1.length - 1)),
    raster('a webp whose RIFF length differs from the file', 'docs/a.webp', longRiff),
    ...formats.map((format) => raster(`a ${format} with one trailing byte`, `docs/a.${format}`, Buffer.concat([RASTERS[format], Buffer.from([0])]))),
    raster('png bytes named .gif', 'docs/a.gif', PNG1),
    raster('jpg bytes named .png', 'docs/a.png', JPG1),
    raster('gif bytes named .webp', 'docs/a.webp', GIF1),
    raster('webp bytes named .jpg', 'docs/a.jpg', WEBP1),
    ...formats.map((format) => raster(`a 4097 by 4097 ${format}`, `docs/a.${format}`, rasterOfDimensions(format, 4097, 4097))),
    ...['png', 'jpg', 'gif'].map((format) => raster(`a ${format} of 5 MiB and 1 byte`, `docs/a.${format}`, rasterOfSize(format, 5 * MIB + 1))),
  ];
  for (const { name, path, bytes } of refused) assert.equal(laneOf(path, bytes), 'code', name);
});

test('ANTI-REGRESSION lane: prose with invalid UTF-8, NUL, bidi controls, raw HTML or an unsafe link scheme is code', () => {
  const bidi = [0x200e, 0x200f, 0x061c, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069];
  /** @type {Array<[string, string | Buffer]>} */
  const refused = [
    ['invalid UTF-8', hex('6e6fc3280a')],
    ['an overlong UTF-8 sequence', hex('6e6fc0af0a')],
    ['a NUL', 'a\0b\n'],
    ['a raw element', '<div>x</div>\n'],
    ['a raw closing tag', 'x</p>\n'],
    ['a raw comment', '<!-- c -->\n'],
    ['a raw processing instruction', '<?php x ?>\n'],
    ['raw HTML beside an inline code span', '`code` <b>bold</b>\n'],
    ['raw HTML after a closed fence', '```\nx\n```\n<b>y</b>\n'],
    ['a javascript: link', '[x](javascript:alert(1))\n'],
    ['a mixed-case javascript: link', '[x](JavaScript:alert(1))\n'],
    ['a data: link', '[x](data:text/html,x)\n'],
    ['a vbscript: link', '[x](VBScript:x)\n'],
    ['a file: link', '[x](file:///etc/passwd)\n'],
    ['a javascript: reference definition', '[r]: javascript:x\n'],
    ['an upper-case data: reference definition', '[r]: DATA:x\n'],
    ['a javascript: reference definition with a multiline label', '[foo\nbar]: javascript:alert(1)\n'],
  ];
  for (const [name, content] of refused) assert.equal(laneOf('docs/note.md', content), 'code', name);
  assert.equal(proseRefusal(Buffer.from('[foo\nbar]: javascript:alert(1)\n')), 'a link with an unsafe scheme: javascript', 'a label may hold a single line break');
  for (const code of bidi) {
    assert.equal(laneOf('docs/note.md', `a${String.fromCodePoint(code)}b\n`), 'code', `bidi control U+${code.toString(16).padStart(4, '0')}`);
  }

  const admitted = [
    ['a comparison', 'a < b and 3<4\n'],
    ['an https link', '[x](https://example.com)\n'],
  ];
  for (const [name, content] of admitted) assert.equal(laneOf('docs/note.md', content), 'document', name);
});

test('lane: prose keeps HTML-like text inside fenced and inline code', () => {
  const rows = [
    ['a backtick fence', '```\n<script>alert(1)</script>\n```\n'],
    ['a tilde fence', '~~~~\n<div>\n~~~~\n'],
    ['an inline code span', 'Use `<b>` for bold.\n'],
  ];
  for (const [name, content] of rows) assert.equal(laneOf('docs/note.md', content), 'document', name);
});

test('lane: pdf and video files are never document', () => {
  /** @type {Array<[string, string | Buffer]>} */
  const rows = [
    ['docs/deck.pdf', '%PDF-1.4\n%%EOF\n'],
    ['docs/DECK.PDF', '%PDF-1.4\n%%EOF\n'],
    ['docs/samples/x.mp4', hex('0000001866747970 69736f6d 00000200 69736f6d69736f32')],
    ['docs/clips/intro.webm', hex('1a45dfa3 9f4286810142f7810142f2810442f381084282847765626d')],
    ['docs/clip.mov', hex('0000001466747970 71742020 00000200 71742020')],
  ];
  for (const [path, content] of rows) assert.equal(laneOf(path, content), 'code', path);
});
