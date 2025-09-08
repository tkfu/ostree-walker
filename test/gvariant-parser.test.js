/**
 * Test suite for GVariant parser
 * Tests the core GVariant parsing functionality needed for OSTree
 */

import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { fileURLToPath } from 'url';
import { dirname } from 'path';
import { GVariantParser } from '../src/gvariant-parser.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('GVariant Parser', () => {
  let parser;
  let realCommitData;
  let realDirtreeData;

  beforeAll(() => {
    parser = new GVariantParser();
    
    // Load real OSTree objects from fixtures
    const commitPath = join(__dirname, 'fixtures', '438edad2d50fc13e841bcc57b1afa7914b1eeed50360efb4d1d1edfcef24b64c.commit');
    const dirtreePath = join(__dirname, 'fixtures', 'ac7bfcaef2b14b925a74f6cb4a87908b0dad4590d092566474d17d3d25ad868f.dirtree');
    
    realCommitData = new Uint8Array(readFileSync(commitPath));
    realDirtreeData = new Uint8Array(readFileSync(dirtreePath));
  });

  describe('Basic Types', () => {
    it('should parse boolean values', () => {
      // Boolean: 1 byte, value 1 for True, 0 for False
      const trueData = new Uint8Array([1]);
      const falseData = new Uint8Array([0]);
      
      expect(parser.parseValue(trueData, 'b')).toBe(true);
      expect(parser.parseValue(falseData, 'b')).toBe(false);
    });

    it('should parse byte values', () => {
      // Byte: 1 byte, unsigned 0-255
      const byteData = new Uint8Array([42]);
      expect(parser.parseValue(byteData, 'y')).toBe(42);
    });

    it('should parse 16-bit signed integers', () => {
      // 16-bit signed integer: 2 bytes, little-endian
      const int16Data = new Uint8Array([0x34, 0x12]); // 4660 in little-endian
      expect(parser.parseValue(int16Data, 'n')).toBe(4660);
    });

    it('should parse 16-bit unsigned integers', () => {
      // 16-bit unsigned integer: 2 bytes, little-endian
      const uint16Data = new Uint8Array([0x34, 0x12]); // 4660 in little-endian
      expect(parser.parseValue(uint16Data, 'q')).toBe(4660);
    });

    it('should parse 32-bit signed integers', () => {
      // 32-bit signed integer: 4 bytes, little-endian
      const int32Data = new Uint8Array([0x78, 0x56, 0x34, 0x12]); // 305419896 in little-endian
      expect(parser.parseValue(int32Data, 'i')).toBe(305419896);
    });

    it('should parse 32-bit unsigned integers', () => {
      // 32-bit unsigned integer: 4 bytes, little-endian
      const uint32Data = new Uint8Array([0x78, 0x56, 0x34, 0x12]); // 305419896 in little-endian
      expect(parser.parseValue(uint32Data, 'u')).toBe(305419896);
    });

    it('should parse 64-bit signed integers', () => {
      // 64-bit signed integer: 8 bytes, little-endian
      const int64Data = new Uint8Array([0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0x01]);
      expect(parser.parseValue(int64Data, 'x')).toBe(0x0123456789abcdefn);
    });

    it('should parse 64-bit unsigned integers', () => {
      // 64-bit unsigned integer: 8 bytes, little-endian
      const uint64Data = new Uint8Array([0xef, 0xcd, 0xab, 0x89, 0x67, 0x45, 0x23, 0x01]);
      expect(parser.parseValue(uint64Data, 't')).toBe(0x0123456789abcdefn);
    });

    it('should parse strings', () => {
      // String: UTF-8 bytes + null terminator
      const stringData = new Uint8Array([0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x00]); // "hello\0"
      expect(parser.parseValue(stringData, 's')).toBe('hello');
    });

    it('should parse empty strings', () => {
      // Empty string: just null terminator
      const emptyStringData = new Uint8Array([0x00]);
      expect(parser.parseValue(emptyStringData, 's')).toBe('');
    });
  });

  describe('Container Types', () => {
    it('should parse arrays of fixed-size elements', () => {
      // Array of bytes: [1, 2, 3, 4]
      const byteArrayData = new Uint8Array([1, 2, 3, 4]);
      expect(parser.parseValue(byteArrayData, 'ay')).toEqual([1, 2, 3, 4]);
    });

    it('should parse arrays of variable-size elements', () => {
      // Array of strings: ["hi", "bye"]
      // Format: "hi\0" + "bye\0" + framing offsets
      const stringArrayData = new Uint8Array([
        0x68, 0x69, 0x00,  // "hi\0"
        0x62, 0x79, 0x65, 0x00,  // "bye\0"
        0x03, 0x08  // framing offsets (little-endian): 3, 8
      ]);
      expect(parser.parseValue(stringArrayData, 'as')).toEqual(['hi', 'bye']);
    });

    it('should parse structures', () => {
      // Structure (si): (string, int32)
      // Format: "foo\0" + padding + int32 + framing offset
      const structData = new Uint8Array([
        0x66, 0x6f, 0x6f, 0x00,  // "foo\0"
        0x00, 0x00, 0x00, 0x00,  // padding to align int32
        0xff, 0xff, 0xff, 0xff,  // -1 as int32
        0x04  // framing offset for string
      ]);
      expect(parser.parseValue(structData, '(si)')).toEqual(['foo', -1]);
    });

    it('should parse dictionary entries', () => {
      // Dictionary entry {si}: key=string, value=int32
      // Format: "key\0" + padding + int32 + framing offset
      const dictEntryData = new Uint8Array([
        0x6b, 0x65, 0x79, 0x00,  // "key\0"
        0x00, 0x00, 0x00, 0x00,  // padding to align int32
        0x02, 0x00, 0x00, 0x00,  // 2 as int32
        0x04  // framing offset for key
      ]);
      expect(parser.parseValue(dictEntryData, '{si}')).toEqual(['key', 2]);
    });

    it('should parse arrays of dictionary entries', () => {
      // Array of {si}: [{"a", 1}, {"b", 2}]
      const dictArrayData = new Uint8Array([
        0x61, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,  // "a\0" + padding
        0x01, 0x00, 0x00, 0x00,  // 1 as int32
        0x62, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,  // "b\0" + padding
        0x02, 0x00, 0x00, 0x00,  // 2 as int32
        0x02, 0x12  // framing offsets: 2, 18
      ]);
      expect(parser.parseValue(dictArrayData, 'a{si}')).toEqual([
        ['a', 1],
        ['b', 2]
      ]);
    });
  });

  describe('Real OSTree Objects', () => {
    it('should parse the real commit object', () => {
      // Parse the real commit file
      const result = parser.parseValue(realCommitData, '(a{sv}aya(say)sstayay)');
      
      // Should have the expected structure
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(8);
      
      // Check that we can extract meaningful data
      const [metadata, parent, relatedObjects, subject, body, timestamp, rootTreeContents, rootTreeMetadata] = result;
      
      // Metadata should be an array of key-value pairs
      expect(Array.isArray(metadata)).toBe(true);
      
      // Parent should be an array (empty for initial commit)
      expect(Array.isArray(parent)).toBe(true);
      
      // Related objects should be an array
      expect(Array.isArray(relatedObjects)).toBe(true);
      
      // Subject and body should be strings
      expect(typeof subject).toBe('string');
      expect(typeof body).toBe('string');
      
      // Timestamp should be a bigint
      expect(typeof timestamp).toBe('bigint');
      
      // Root tree contents and metadata should be arrays (byte arrays)
      expect(Array.isArray(rootTreeContents)).toBe(true);
      expect(Array.isArray(rootTreeMetadata)).toBe(true);
    });

    it('should parse the real dirtree object', () => {
      // Parse the real dirtree file
      const result = parser.parseValue(realDirtreeData, '(a(say)a(sayay))');
      
      // Should have the expected structure
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(2);
      
      const [files, directories] = result;
      
      // Files should be an array of [filename, checksum] pairs
      expect(Array.isArray(files)).toBe(true);
      
      // Directories should be an array of [dirname, tree_checksum, meta_checksum] triplets
      expect(Array.isArray(directories)).toBe(true);
      
      // Should have some files and directories
      expect(files.length).toBeGreaterThan(0);
      expect(directories.length).toBeGreaterThan(0);
      
      // Check structure of first file
      if (files.length > 0) {
        const firstFile = files[0];
        expect(Array.isArray(firstFile)).toBe(true);
        expect(firstFile.length).toBe(2);
        expect(typeof firstFile[0]).toBe('string'); // filename
        expect(Array.isArray(firstFile[1])).toBe(true); // checksum as byte array
      }
      
      // Check structure of first directory
      if (directories.length > 0) {
        const firstDir = directories[0];
        expect(Array.isArray(firstDir)).toBe(true);
        expect(firstDir.length).toBe(3);
        expect(typeof firstDir[0]).toBe('string'); // dirname
        expect(Array.isArray(firstDir[1])).toBe(true); // tree checksum
        expect(Array.isArray(firstDir[2])).toBe(true); // meta checksum
      }
    });
  });

  describe('Error Handling', () => {
    it('should handle malformed data gracefully', () => {
      // Test with insufficient data
      const shortData = new Uint8Array([1]);
      expect(() => parser.parseValue(shortData, 'i')).not.toThrow();
      // Should return default value (0 for integers)
      expect(parser.parseValue(shortData, 'i')).toBe(0);
    });

    it('should handle non-normal form data', () => {
      // Test with non-zero padding (should be ignored)
      const paddedData = new Uint8Array([0x55, 0x66, 0x77, 0x88, 0x02, 0x01, 0x00, 0x00]);
      const result = parser.parseValue(paddedData, '(yi)');
      expect(result).toEqual([0x55, 258]); // Non-zero padding ignored
    });
  });
});