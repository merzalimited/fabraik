import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';

import { assignmentDisposition } from '../../src/scripts/lib/child-dispatch-screen.mjs';

test('child dispatch screens the complete assignment before storage', () => {
  const atByteLimit = 'é'.repeat(32_768);
  const exactCases = [
    ['CRLF, accents and trailing spaces', 'Revoir le café  \r\nPuis vérifier le rendu  '],
    ['ordinary unmarked words', 'Discuss the token, password and secret handling.'],
    ['ordinary colon assignment', 'room: blue'],
    ['blank colon value', 'password: '],
    ['blank JSON value', '{"password":""}'],
    ['blank value before a line at the same depth', '  password:\r\n  room: blue'],
    ['blank value before trailing blanks', 'password:\n  '],
    ['65,536 UTF-8 bytes', atByteLimit],
  ];

  for (const [label, text] of exactCases) {
    assert.ok(isDeepStrictEqual(assignmentDisposition(text), { kind: 'exact', text }), label);
  }
  for (const [label, text, reason] of /** @type {const} */ ([
    ['65,537 UTF-8 bytes', atByteLimit + 'a', 'oversize'],
    ['non-string input', null, 'invalid'],
    ['lone surrogate', '\uD800', 'invalid'],
  ])) {
    assert.ok(isDeepStrictEqual(assignmentDisposition(text), { kind: 'skipped', reason }), label);
  }
});

test('child dispatch redacts only complete credential spans', () => {
  const syntheticToken = 'syntheticFixture'.repeat(4);
  const githubToken = ['ghp', syntheticToken].join('_');
  const openAiKey = ['sk', syntheticToken].join('-');
  const pemBegin = ['-----BEGIN ', 'PRIVATE KEY', '-----'].join('');
  const pemEnd = ['-----END ', 'PRIVATE KEY', '-----'].join('');
  const pemBody = 'U3ludGhldGljRml4dHVyZQ==';
  const redactedCases = [
    ['labelled credential repeated in ordinary prose',
      'password="KnownFixtureDoNotKeep"\r\nThe example repeats KnownFixtureDoNotKeep here.',
      'password="[REDACTED]"\r\nThe example repeats [REDACTED] here.'],
    ['GitHub token with surrounding whitespace', '  ' + githubToken + '\r\n', '  [REDACTED]\r\n'],
    ['GitHub fine-grained token', ['github', 'pat', syntheticToken].join('_'), '[REDACTED]'],
    ['Anthropic key', ['sk', 'ant', syntheticToken].join('-'), '[REDACTED]'],
    ['OpenAI key', openAiKey, '[REDACTED]'],
    ['OpenAI project key', ['sk', 'proj', syntheticToken].join('-'), '[REDACTED]'],
    ['named bare value at end of line', 'OPENAI_API_KEY: ExampleFixture  \r\nNext line', 'OPENAI_API_KEY: [REDACTED]  \r\nNext line'],
    ['named quoted value in prose', 'pre token="word one" post', 'pre token="[REDACTED]" post'],
    ['quoted JSON value and structural comma', '{"password":"example","room":"blue"}', '{"password":"[REDACTED]","room":"blue"}'],
    ['single-quoted API key value', "api_key: 'Synthetic fixture'", "api_key: '[REDACTED]'"],
    ['access token colon assignment', 'access_token: SyntheticFixture', 'access_token: [REDACTED]'],
    ['block mapping value on the next line', 'password:\r\n\r\n  SyntheticFixture  \r\nroom: blue',
      'password:\r\n\r\n  [REDACTED]  \r\nroom: blue'],
    ['list item credential beside a sibling key', '- token: SyntheticFixture\n  note: blue', '- token: [REDACTED]\n  note: blue'],
    ['list item block value beside a sibling key', '- token:\n    SyntheticFixture\n  note: blue',
      '- token:\n    [REDACTED]\n  note: blue'],
    ['URI user information', 'https://fixture:SyntheticUriPass@example.invalid/path', 'https://[REDACTED]@example.invalid/path'],
    ['bearer value inside prose', 'Review this example: Bearer ExampleFixture before replying.', 'Review this example: Bearer [REDACTED] before replying.'],
    ['coincident and distinct spans preserve bytes',
      'Cafe\u0301 😀  \r\nOPENAI_API_KEY: ' + openAiKey + '  \r\npassword="other fixture"  \r\nKeep this  ',
      'Cafe\u0301 😀  \r\nOPENAI_API_KEY: [REDACTED]  \r\npassword="[REDACTED]"  \r\nKeep this  '],
    ['contained credential span', 'token="prefix ' + githubToken + '"', 'token="[REDACTED]"'],
    ['complete private-key block',
      'Before  \r\n' + pemBegin + '\r\n' + pemBody + '\r\n' + pemEnd + '\r\nAfter  ',
      'Before  \r\n[REDACTED]\r\nAfter  '],
  ];

  for (const [label, text, safeText] of redactedCases) {
    assert.ok(isDeepStrictEqual(assignmentDisposition(text), { kind: 'redacted', text: safeText }), label);
  }

  const exactText = 'Keep the literal [REDACTED] marker in this cafe\u0301 example 😀  \r\nNext line  ';
  assert.ok(isDeepStrictEqual(assignmentDisposition(exactText), { kind: 'exact', text: exactText }), 'ordinary literal marker and bytes');

  const ambiguousCases = [
    ['bare value inside prose', 'Review this example: key=SyntheticFixture before replying.'],
    ['bare value followed by another word', 'password=two words'],
    ['block mapping value followed by another word', '- password:\n    two words'],
    ['block mapping value below a comment line', 'password:\n# keep this comment\n  SyntheticFixture\nroom: blue'],
    ['block mapping value continued on a deeper line', 'password:\n  SyntheticFirst\n  SyntheticSecond\nroom: blue'],
    ['block mapping value continued after a blank line', '- password:\n  SyntheticFirst\n\n  SyntheticSecond'],
    ['same-line value continued on a deeper line', 'password: SyntheticFirst\n  SyntheticSecond\nroom: blue'],
    ['unstructured comma', 'key=alpha,beta'],
    ['unterminated quote', 'pre token="unfinished fixture'],
    ['escape in quoted credential', 'token="one\\"two"'],
    ['backslash in quoted credential', 'token="one\\\\two"'],
    ['mismatched credential quotes', "token=\"fixture'"],
    ['multiple URI user information delimiters', 'https://fixture:ex@ample@example.invalid/path'],
    ['URI password repeated in the hostname', 'https://fixture:example@example.invalid/path'],
    ['ambiguous bearer comma', 'Authorization: Bearer example,other'],
    ['dangling bearer quote', 'Authorization: Bearer ExampleFixture"'],
    ['provider token with an unresolved suffix', githubToken + '$suffix'],
    ['marker followed by a credential value', 'password=[REDACTED]SyntheticFixture'],
    ['legacy detector-only key', 'monkey=SyntheticFixture'],
    ['unmatched private-key header', pemBegin],
    ['mismatched private-key end', pemBegin + '\n' + pemBody + '\n-----END RSA PRIVATE KEY-----'],
    ['malformed private-key body', pemBegin + '\ninvalid base64!\n' + pemEnd],
    ['bounded credential followed by ambiguous credential', 'password="first fixture"\r\nkey=two words'],
  ];

  for (const [label, text] of ambiguousCases) {
    assert.ok(isDeepStrictEqual(assignmentDisposition(text), { kind: 'skipped', reason: 'secret' }), label);
  }

  const atInputLimit = 'é'.repeat(32_768);
  const outputBoundary = 'é'.repeat(32_758) + '\npassword=';
  assert.ok(isDeepStrictEqual(assignmentDisposition(atInputLimit), { kind: 'exact', text: atInputLimit }), 'multibyte input at the byte limit');
  assert.ok(isDeepStrictEqual(assignmentDisposition(atInputLimit + 'a'), { kind: 'skipped', reason: 'oversize' }), 'multibyte input over the byte limit');
  assert.ok(isDeepStrictEqual(
    assignmentDisposition(outputBoundary + 'Z'),
    { kind: 'redacted', text: outputBoundary + '[REDACTED]' },
  ), 'redaction expands to the output byte limit');
  assert.ok(isDeepStrictEqual(
    assignmentDisposition('a' + outputBoundary + 'Z'),
    { kind: 'skipped', reason: 'oversize' },
  ), 'redaction expands past the output byte limit');
  assert.ok(isDeepStrictEqual(assignmentDisposition('\uD800'), { kind: 'skipped', reason: 'invalid' }), 'invalid UTF-16 has no body');
});

test('child dispatch removes a repeated URL password from prose', () => {
  const password = 'SyntheticUrlCanaryWren983';
  const text = `https://fixture:${password}@example.com/path\nRepeat ${password} `;
  const safeText = 'https://[REDACTED]@example.com/path\nRepeat [REDACTED] ';

  assert.equal(isDeepStrictEqual(assignmentDisposition(text), { kind: 'redacted', text: safeText }), true);
});

test('child dispatch omits uncertain query boundaries and removes repeated private key data', () => {
  const begin = ['-----BEGIN ', 'PRIVATE KEY', '-----'].join('');
  const end = ['-----END ', 'PRIVATE KEY', '-----'].join('');
  const single = 'U3ludGhldGljU2luZ2xlTGluZUZpeHR1cmU=';
  const wrapped = 'U3ludGhldGljTXVs\r\ndGlMaW5lRml4dHVyZQ==';
  const joined = 'U3ludGhldGljTXVsdGlMaW5lRml4dHVyZQ==';
  const cases = [
    ['bounded query preserves the rest of the assignment',
      'Revoir le café 🪁  \r\nhttps://example.invalid/path?view=one&token=SyntheticQueryFixture&room=blue\r\nSuite  ',
      { kind: 'redacted', text: 'Revoir le café 🪁  \r\nhttps://example.invalid/path?view=one&token=[REDACTED]&room=blue\r\nSuite  ' }],
    ['unescaped parenthesis could be part of the credential',
      'https://example.invalid/path?token=alpha(beta&room=blue', { kind: 'skipped', reason: 'secret' }],
    ['complete single-line key data repeated outside the envelope',
      `${begin}\n${single}\n${end}\nRevoir le café 🪁  \r\nCopie ${single}  `,
      { kind: 'redacted', text: '[REDACTED]\nRevoir le café 🪁  \r\nCopie [REDACTED]  ' }],
    ['complete wrapped and joined key data repeated outside the envelope',
      `Avant  \r\n${begin}\r\n${wrapped}\r\n${end}\r\nCopie ${wrapped}\nPuis ${joined}  `,
      { kind: 'redacted', text: 'Avant  \r\n[REDACTED]\r\nCopie [REDACTED]\nPuis [REDACTED]  ' }],
    ['attached key data cannot be safely replaced',
      `${begin}\n${single}\n${end}\nCopie préfixe${single}`, { kind: 'skipped', reason: 'secret' }],
  ];

  const failed = cases.filter(([, text, expected]) => !isDeepStrictEqual(assignmentDisposition(text), expected));
  assert.deepEqual(failed.map(([label]) => label), [], 'screening cases that did not match the safe disposition');
});
