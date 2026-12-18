// policy.mjs — the lane policy, `.agents/lane-policy.json`: where a repository keeps its inert assets, its prose, its
// release notes, its own instruction roots and its light-code paths, and which kinds may take the direct route.
//
//   parsePolicy(text)               the policy, or a throw naming the cause for anything outside its fixed shape
//   selectPolicy(policy, product)   a product's policy, else the `default` one: no direct route, the top settingsSave,
//                                   and only that block's own lightCode, never the top-level one
//   policyDigest(bytes, product?)   the sha256 binding the selected policy, `none` for an absent file
//   EMPTY_POLICY                    the policy an absent file stands for, frozen at every level

import { createHash } from 'node:crypto';
import { normalPath } from './classify.mjs';

const MAX_BYTES = 64 * 1024;
const MAX_REVIEW_ASSET_BYTES = 5 * 1024 * 1024;
const DIRECT_KINDS = ['settings-save', 'seat-setting', 'inert-asset', 'prose'];
const SETTINGS_SAVE = ['render', 'seat-files'];
const REVIEW_ASSET = /\.(?:svg|png|jpe?g|gif|webp)$/;
const LOCATION_KEYS = ['assets', 'prose', 'releaseNotes', 'instructionRoots'];
const LIGHT_CODE_KEYS = ['paths', 'tests', 'surfaces'];
const PRODUCT_KEYS = ['assets', 'reviewAssets', 'prose', 'releaseNotes', 'instructionRoots', 'citations'];
const POLICY_KEYS = ['schema', 'direct', 'settingsSave', ...PRODUCT_KEYS];

const invalid = (cause) => {
  throw new Error(`invalid lane policy: ${cause}`);
};
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// The first key an object of the JSON text repeats, or null. JSON.parse keeps only the last value of a repeated key,
// so the text is walked; it is already known to parse.
function repeatedKey(text) {
  /** @type {Array<Set<string> | null>} */
  const open = [];
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    if (character === '{') open.push(new Set());
    else if (character === '[') open.push(null);
    else if (character === '}' || character === ']') open.pop();
    else if (character === '"') {
      let end = index + 1;
      while (text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      const keys = open[open.length - 1];
      let next = end + 1;
      while (/\s/.test(text[next])) next += 1;
      if (keys && text[next] === ':') {
        const key = JSON.parse(text.slice(index, end + 1));
        if (keys.has(key)) return key;
        keys.add(key);
      }
      index = end;
    }
  }
  return null;
}

function checkKeys(value, name, required, optional = []) {
  if (!isObject(value)) invalid(`${name} must be an object`);
  for (const key of Object.keys(value)) if (![...required, ...optional].includes(key)) invalid(`unknown key ${key} in ${name}`);
  for (const key of required) if (!Object.hasOwn(value, key)) invalid(`${name} lacks ${key}`);
}

function checkList(value, name, check) {
  if (!Array.isArray(value)) invalid(`${name} must be a list`);
  value.forEach((item, index) => check(item, `${name}[${index}]`));
}

function checkPath(value, name) {
  if (typeof value !== 'string' || normalPath(value) === null) invalid(`${name} must be a safe relative path`);
}

// An exact path, or a folder path ending `/`.
function checkLocation(value, name) {
  checkPath(typeof value === 'string' && value.endsWith('/') ? value.slice(0, -1) : value, name);
}

function checkReviewAsset(value, name) {
  checkKeys(value, name, ['path', 'maxBytes']);
  checkPath(value.path, `${name}.path`);
  if (!REVIEW_ASSET.test(/** @type {string} */ (normalPath(value.path)))) invalid(`${name}.path must name an svg, png, jpg, jpeg, gif or webp file`);
  if (!Number.isInteger(value.maxBytes) || value.maxBytes < 1 || value.maxBytes > MAX_REVIEW_ASSET_BYTES) {
    invalid(`${name}.maxBytes must be an integer from 1 to ${MAX_REVIEW_ASSET_BYTES}`);
  }
}

function checkCitation(value, name) {
  checkKeys(value, name, ['from', 'to']);
  checkPath(value.from, `${name}.from`);
  checkPath(value.to, `${name}.to`);
}

function checkLocations(value, name) {
  for (const key of LOCATION_KEYS) checkList(value[key], `${name}.${key}`, checkLocation);
  checkList(value.reviewAssets, `${name}.reviewAssets`, checkReviewAsset);
  checkList(value.citations, `${name}.citations`, checkCitation);
  if (Object.hasOwn(value, 'lightCode')) {
    checkKeys(value.lightCode, `${name}.lightCode`, LIGHT_CODE_KEYS);
    for (const key of LIGHT_CODE_KEYS) checkList(value.lightCode[key], `${name}.lightCode.${key}`, checkLocation);
  }
}

export function parsePolicy(text) {
  if (Buffer.byteLength(text) > MAX_BYTES) invalid(`it is larger than ${MAX_BYTES} bytes`);
  if (text.startsWith('﻿')) invalid('it starts with a byte-order mark');
  let policy;
  try {
    policy = JSON.parse(text);
  } catch (error) {
    invalid(`it is not JSON (${/** @type {Error} */ (error).message})`);
  }
  const repeated = repeatedKey(text);
  if (repeated !== null) invalid(`duplicate key ${repeated}`);
  checkKeys(policy, 'the policy', POLICY_KEYS, ['lightCode', 'products']);
  if (policy.schema !== 1) invalid('schema must be 1');
  checkList(policy.direct, 'direct', (kind, name) => {
    if (!DIRECT_KINDS.includes(kind)) invalid(`${name} ${JSON.stringify(kind)} is not one of ${DIRECT_KINDS.join(', ')}`);
  });
  if (!SETTINGS_SAVE.includes(policy.settingsSave)) invalid(`settingsSave must be one of ${SETTINGS_SAVE.join(', ')}`);
  checkLocations(policy, 'the policy');
  if (Object.hasOwn(policy, 'products')) {
    if (!isObject(policy.products)) invalid('products must be an object');
    for (const [product, value] of Object.entries(policy.products)) {
      if (product === '') invalid('a product name must not be empty');
      checkKeys(value, `products.${product}`, PRODUCT_KEYS, ['lightCode']);
      checkLocations(value, `products.${product}`);
    }
  }
  return policy;
}

export function selectPolicy(policy, product) {
  const products = policy.products ?? {};
  const name = Object.hasOwn(products, product) ? product : 'default';
  if (!Object.hasOwn(products, name)) throw new Error(`the lane policy has no policy for product ${product} and no default`);
  return { schema: policy.schema, direct: [], settingsSave: policy.settingsSave, ...products[name] };
}

export function policyDigest(bytes, product) {
  if (bytes === null) return 'none';
  const hash = createHash('sha256').update(bytes);
  if (product !== undefined) hash.update(`\0${product}`);
  return hash.digest('hex');
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export const EMPTY_POLICY = deepFreeze(
  parsePolicy(
    '{"schema":1,"direct":[],"settingsSave":"render","assets":[],"reviewAssets":[],"prose":[],"releaseNotes":[],"instructionRoots":[],"citations":[]}',
  ),
);
