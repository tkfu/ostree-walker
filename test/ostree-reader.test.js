/**
 * Test suite for OSTree reader functionality
 * Tests the high-level functions for parsing commit and dirtree files
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { OSTreeReader } from '../src/ostree-reader.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('OSTree Reader', () => {
  let reader;
  let realCommitData;
  let realDirtreeData;

  beforeAll(() => {
    reader = new OSTreeReader();
    
    // Load real OSTree objects from fixtures
    const commitPath = join(__dirname, 'fixtures', '438edad2d50fc13e841bcc57b1afa7914b1eeed50360efb4d1d1edfcef24b64c.commit');
    const dirtreePath = join(__dirname, 'fixtures', 'ac7bfcaef2b14b925a74f6cb4a87908b0dad4590d092566474d17d3d25ad868f.dirtree');
    
    realCommitData = new Uint8Array(readFileSync(commitPath));
    realDirtreeData = new Uint8Array(readFileSync(dirtreePath));
  });

  describe('parseCommitFile', () => {
    it('should parse the real commit file and return structured data', async () => {
      const result = await reader.parseCommitFile(realCommitData);
      
      // Check the structure
      expect(result).toHaveProperty('metadata');
      expect(result).toHaveProperty('parent');
      expect(result).toHaveProperty('relatedObjects');
      expect(result).toHaveProperty('subject');
      expect(result).toHaveProperty('body');
      expect(result).toHaveProperty('timestamp');
      expect(result).toHaveProperty('rootTreeContents');
      expect(result).toHaveProperty('rootTreeMetadata');
      
      // Check types
      expect(typeof result.metadata).toBe('object');
      expect(typeof result.parent).toBe('string');
      expect(Array.isArray(result.relatedObjects)).toBe(true);
      expect(typeof result.subject).toBe('string');
      expect(typeof result.body).toBe('string');
      expect(typeof result.timestamp).toBe('bigint');
      expect(typeof result.rootTreeContents).toBe('string');
      expect(typeof result.rootTreeMetadata).toBe('string');
      
      // Check that checksums are valid hex strings
      expect(result.rootTreeContents).toMatch(/^[0-9a-f]{64}$/);
      expect(result.rootTreeMetadata).toMatch(/^[0-9a-f]{64}$/);
      
      // Should have some metadata
      expect(Object.keys(result.metadata).length).toBeGreaterThan(0);
      
      // Should have a meaningful subject and body
      expect(result.subject.length).toBeGreaterThan(0);
      expect(result.body.length).toBeGreaterThan(0);
    });

    it('should handle empty commit data gracefully', async () => {
      const emptyData = new Uint8Array([]);
      const result = await reader.parseCommitFile(emptyData);
      
      // Should return default values
      expect(result.metadata).toEqual({});
      expect(result.parent).toBe(null);
      expect(result.relatedObjects).toEqual([]);
      expect(result.subject).toBe('');
      expect(result.body).toBe('');
      expect(result.timestamp).toBe(0n);
      expect(result.rootTreeContents).toBe('');
      expect(result.rootTreeMetadata).toBe('');
    });
  });

  describe('parseDirtreeFile', () => {
    it('should parse the real dirtree file and return directory structure', async () => {
      const result = await reader.parseDirtreeFile(realDirtreeData);
      
      // Check the structure
      expect(result).toHaveProperty('files');
      expect(result).toHaveProperty('directories');
      
      // Check types
      expect(Array.isArray(result.files)).toBe(true);
      expect(Array.isArray(result.directories)).toBe(true);
      
      // Should have some files and directories
      expect(result.files.length).toBeGreaterThan(0);
      expect(result.directories.length).toBeGreaterThan(0);
      
      // Check structure of files
      for (const file of result.files) {
        expect(file).toHaveProperty('name');
        expect(file).toHaveProperty('checksum');
        expect(typeof file.name).toBe('string');
        expect(typeof file.checksum).toBe('string');
        expect(file.checksum).toMatch(/^[0-9a-f]{64}$/);
      }
      
      // Check structure of directories
      for (const dir of result.directories) {
        expect(dir).toHaveProperty('name');
        expect(dir).toHaveProperty('treeChecksum');
        expect(dir).toHaveProperty('metaChecksum');
        expect(typeof dir.name).toBe('string');
        expect(typeof dir.treeChecksum).toBe('string');
        expect(typeof dir.metaChecksum).toBe('string');
        expect(dir.treeChecksum).toMatch(/^[0-9a-f]{64}$/);
        expect(dir.metaChecksum).toMatch(/^[0-9a-f]{64}$/);
      }
      
      // Should have expected directory names (based on the hexdump we saw)
      const dirNames = result.directories.map(d => d.name);
      expect(dirNames).toContain('bin');
      expect(dirNames).toContain('home');
      expect(dirNames).toContain('lib');
      expect(dirNames).toContain('media');
      expect(dirNames).toContain('mnt');
      expect(dirNames).toContain('opt');
      expect(dirNames).toContain('ostree');
      expect(dirNames).toContain('root');
      expect(dirNames).toContain('sbin');
    });

    it('should handle empty dirtree data gracefully', async () => {
      const emptyData = new Uint8Array([]);
      const result = await reader.parseDirtreeFile(emptyData);
      
      // Should return empty arrays
      expect(result.files).toEqual([]);
      expect(result.directories).toEqual([]);
    });
  });

  describe('fetchAndParseCommit', () => {
    it('should fetch and parse a commit from URL', async () => {
      // Mock fetch to return our real commit data
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(realCommitData.buffer)
      });

      const result = await reader.fetchAndParseCommit('https://example.com/commit');

      expect(result.subject).toBeDefined();
      expect(result.body).toBeDefined();
      expect(result.rootTreeContents).toMatch(/^[0-9a-f]{64}$/);
      expect(fetch).toHaveBeenCalledWith('https://example.com/commit');
    });

    it('should handle fetch errors', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      });

      await expect(reader.fetchAndParseCommit('https://example.com/nonexistent'))
        .rejects.toThrow('Failed to fetch commit: 404');
    });
  });

  describe('fetchAndParseDirtree', () => {
    it('should fetch and parse a dirtree from URL', async () => {
      // Mock fetch to return our real dirtree data
      global.fetch = vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(realDirtreeData.buffer)
      });

      const result = await reader.fetchAndParseDirtree('https://example.com/dirtree');

      expect(result.files).toBeDefined();
      expect(result.directories).toBeDefined();
      expect(Array.isArray(result.files)).toBe(true);
      expect(Array.isArray(result.directories)).toBe(true);
      expect(fetch).toHaveBeenCalledWith('https://example.com/dirtree');
    });

    it('should handle fetch errors', async () => {
      global.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404
      });

      await expect(reader.fetchAndParseDirtree('https://example.com/nonexistent'))
        .rejects.toThrow('Failed to fetch dirtree: 404');
    });
  });

  describe('utility functions', () => {
    it('should convert bytes to hex correctly', () => {
      const bytes = new Uint8Array([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0]);
      const hex = reader.bytesToHex(bytes);
      expect(hex).toBe('123456789abcdef0');
    });

    it('should convert hex to bytes correctly', () => {
      const hex = '123456789abcdef0';
      const bytes = reader.hexToBytes(hex);
      expect(Array.from(bytes)).toEqual([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0]);
    });

    it('should handle empty byte arrays', () => {
      expect(reader.bytesToHex(new Uint8Array([]))).toBe('');
      expect(reader.hexToBytes('')).toEqual(new Uint8Array([]));
    });
  });
});