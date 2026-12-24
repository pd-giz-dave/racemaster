'use strict';

import './helpers/setup-root.js';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { compareVersions, isValidVersion, notesBetween, publishedBuild, readWhatsNew } from '../../server/app-releases.js';

const NOTES = [
  { version: '0.0.37', highlights: ['c'] },
  { version: '0.0.36', highlights: ['b'] },
  { version: '0.0.10', highlights: ['a'] },
  { version: '0.0.9',  highlights: ['old'] },
];

function releasesDir(manifest, files = {}, notes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'racemaster-releases-'));
  if (manifest) fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
  if (notes) fs.writeFileSync(path.join(dir, 'whats-new.json'), JSON.stringify(notes));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

describe('compareVersions', () => {
  it('compares numerically, not as text', () => {
    assert.equal(compareVersions('0.0.10', '0.0.9'), 1);
    assert.equal(compareVersions('0.0.9', '0.0.10'), -1);
    assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
    assert.equal(compareVersions('1.0.0', '0.99.99'), 1);
  });
  it('returns null for anything that is not X.Y.Z', () => {
    assert.equal(compareVersions('1.2', '1.2.3'), null);
    assert.equal(compareVersions('1.2.3-alpha', '1.2.3'), null);
    assert.equal(isValidVersion(''), false);
    assert.equal(isValidVersion(null), false);
  });
});

describe('notesBetween', () => {
  it('returns only versions after from, up to and including to, newest first', () => {
    const r = notesBetween(NOTES, '0.0.10', '0.0.37');
    assert.deepEqual(r.entries.map(e => e.version), ['0.0.37', '0.0.36']);
    assert.equal(r.fromKnown, true);
  });
  it('defaults `to` to the newest entry', () => {
    assert.deepEqual(notesBetween(NOTES, '0.0.36').entries.map(e => e.version), ['0.0.37']);
  });
  it('says so when from has no entry of its own', () => {
    const r = notesBetween(NOTES, '0.0.20', '0.0.37');
    assert.deepEqual(r.entries.map(e => e.version), ['0.0.37', '0.0.36']);
    assert.equal(r.fromKnown, false);
  });
  it('is empty when the phone is already current', () => {
    assert.deepEqual(notesBetween(NOTES, '0.0.37').entries, []);
  });
});

describe('publishedBuild', () => {
  const entry = (extra = {}) => ({ versionName: '0.0.37', versionCode: 37, file: 'a.apk', size: 3, sha256: 'x', ...extra });

  it('reports a published build with its path', () => {
    const dir = releasesDir({ builds: { debug: entry() } }, { 'a.apk': 'abc' });
    const b = publishedBuild('debug', dir);
    assert.equal(b.versionCode, 37);
    assert.equal(b.file, path.join(dir, 'a.apk'));
  });
  it('is null for a variant that was never published, never the other variant', () => {
    const dir = releasesDir({ builds: { debug: entry() } }, { 'a.apk': 'abc' });
    assert.equal(publishedBuild('release', dir), null);
  });
  it('is null when the APK is missing or its size disagrees with the manifest', () => {
    assert.equal(publishedBuild('debug', releasesDir({ builds: { debug: entry() } })), null);
    assert.equal(publishedBuild('debug', releasesDir({ builds: { debug: entry() } }, { 'a.apk': 'abcdef' })), null);
  });
  it('is null for a file name with a directory part, an unknown variant or no manifest', () => {
    assert.equal(publishedBuild('debug', releasesDir({ builds: { debug: entry({ file: '../a.apk' }) } }, { 'a.apk': 'abc' })), null);
    assert.equal(publishedBuild('../x', releasesDir({ builds: {} })), null);
    assert.equal(publishedBuild('debug', releasesDir(null)), null);
  });
});

describe('readWhatsNew', () => {
  it('reads the document, and is null when absent or not a list', () => {
    assert.equal(readWhatsNew(releasesDir(null, {}, NOTES)).length, 4);
    assert.equal(readWhatsNew(releasesDir(null)), null);
    assert.equal(readWhatsNew(releasesDir(null, {}, { not: 'a list' })), null);
  });
});
