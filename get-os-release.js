#!/usr/bin/env node

import path from 'node:path';
import { OSTreeReader } from './src/ostree-reader.js';

let debugEnabled = false;

function debugLog(message) {
  if (debugEnabled) {
    console.error(`[debug] ${message}`);
  }
}

function objectUrl(repoUrl, checksum, ext) {
  return `${repoUrl}/objects/${checksum.slice(0, 2)}/${checksum.slice(2)}.${ext}`;
}

async function fetchObject(url, description) {
  const start = performance.now();
  const response = await fetch(url);
  const elapsedMs = (performance.now() - start).toFixed(1);

  if (!response.ok) {
    debugLog(`GET ${url} -> ${response.status} (${elapsedMs} ms) [${description} - failed]`);
    throw new Error(`Failed to ${description}: ${response.status}`);
  }

  const data = new Uint8Array(await response.arrayBuffer());
  debugLog(`GET ${url} -> ${response.status} (${elapsedMs} ms, ${data.length} bytes) [${description}]`);
  return data;
}

async function resolveFileChecksum(reader, repoUrl, rootTreeChecksum, filePath) {
  const parts = filePath.split('/').filter(Boolean);
  if (parts.length === 0) return null;

  const dirParts = parts.slice(0, -1);
  const fileName = parts[parts.length - 1];

  let currentTreeChecksum = rootTreeChecksum;
  let currentDirPath = '/';

  for (const dirName of dirParts) {
    const dirtreeData = await fetchObject(
      objectUrl(repoUrl, currentTreeChecksum, 'dirtree'),
      `parse dirtree for ${currentDirPath} to look up directory "${dirName}"`
    );
    const dirtree = await reader.parseDirtreeFile(dirtreeData);
    const subdir = dirtree.directories.find((d) => d.name === dirName);
    if (!subdir) {
      debugLog(`Directory "${dirName}" not found in ${currentDirPath}`);
      return null;
    }
    currentTreeChecksum = subdir.treeChecksum;
    currentDirPath = path.posix.join(currentDirPath, dirName);
  }

  const dirtreeData = await fetchObject(
    objectUrl(repoUrl, currentTreeChecksum, 'dirtree'),
    `parse dirtree for ${currentDirPath} to look up file "${fileName}"`
  );
  const dirtree = await reader.parseDirtreeFile(dirtreeData);
  const file = dirtree.files.find((f) => f.name === fileName);
  if (!file) {
    debugLog(`File "${fileName}" not found in ${currentDirPath}`);
    return null;
  }
  return file.checksum;
}

function getSymlinkTarget(parser, fileData) {
  const headerSize =
    ((fileData[0] << 24) | (fileData[1] << 16) | (fileData[2] << 8) | fileData[3]) >>> 0;
  const headerData = fileData.slice(8, 8 + headerSize);
  const header = parser.parseCompressedFileHeader(headerData);
  return header.symlinkTarget || null;
}

async function readFileFromCommit(reader, repoUrl, rootTreeChecksum, targetPath, maxSymlinks = 10) {
  let currentPath = targetPath;

  for (let depth = 0; depth <= maxSymlinks; depth++) {
    const checksum = await resolveFileChecksum(reader, repoUrl, rootTreeChecksum, currentPath);
    if (!checksum) return null;

    const fileData = await fetchObject(
      objectUrl(repoUrl, checksum, 'filez'),
      `read file object for ${currentPath}`
    );
    const symlinkTarget = getSymlinkTarget(reader.parser, fileData);

    if (symlinkTarget) {
      const resolvedPath = path.posix.resolve(path.posix.dirname(currentPath), symlinkTarget);
      debugLog(`${currentPath} is a symlink -> ${symlinkTarget} (resolved to ${resolvedPath})`);
      currentPath = resolvedPath;
      continue;
    }

    const decompressed = await reader.parser.parseCompressedFile(fileData);
    debugLog(`Decompressed ${currentPath} (${decompressed.length} bytes)`);
    return new TextDecoder('utf-8').decode(decompressed);
  }

  throw new Error(`Too many levels of symbolic links while resolving ${targetPath}`);
}

async function main() {
  const args = process.argv.slice(2);
  const positional = [];

  for (const arg of args) {
    if (arg === '--debug') {
      debugEnabled = true;
    } else {
      positional.push(arg);
    }
  }

  const [rawRepoUrl, rawCommit] = positional;

  if (!rawRepoUrl || !rawCommit) {
    console.error('Usage: node get-os-release.js [--debug] <ostree-repo-url> <commit>');
    process.exit(1);
  }

  const repoUrl = rawRepoUrl.replace(/\/+$/, '');
  const commit = rawCommit.trim().toLowerCase();

  if (!/^[0-9a-f]{64}$/.test(commit)) {
    console.error('Error: commit must be a 64-character hexadecimal SHA-256 hash');
    process.exit(1);
  }

  const reader = new OSTreeReader();
  const commitData = await fetchObject(
    objectUrl(repoUrl, commit, 'commit'),
    `parse commit ${commit}`
  );
  const commitObj = await reader.parseCommitFile(commitData);

  const content = await readFileFromCommit(
    reader,
    repoUrl,
    commitObj.rootTreeContents,
    '/usr/etc/os-release'
  );

  if (content === null) {
    console.log('os-release file not found');
  } else {
    process.stdout.write(content);
  }
}

main().catch((err) => {
  console.error(`Error: ${err.message}`);
  process.exit(1);
});
