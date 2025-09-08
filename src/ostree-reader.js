/**
 * OSTree Reader
 * 
 * High-level functions for parsing OSTree commit and dirtree files
 */

import { GVariantParser } from './gvariant-parser.js';
import { OSTreeParser } from './ostree-parser.js';
import { GVariantSimpleParser } from './gvariant-simple.js';
import { OSTreeSimpleParser } from './ostree-simple-parser.js';

export class OSTreeReader {
  constructor() {
    this.parser = new GVariantParser();
    this.ostreeParser = new OSTreeParser();
    this.simpleParser = new GVariantSimpleParser();
    this.ostreeSimpleParser = new OSTreeSimpleParser();
  }

  /**
   * Parse a commit file and return structured data
   * @param {Uint8Array} commitData - The binary commit data
   * @returns {Promise<Object>} The parsed commit data
   */
  async parseCommitFile(commitData) {
    // Use the simple OSTree parser
    const parsed = this.ostreeSimpleParser.parseCommit(commitData);

    return {
      metadata: parsed.metadata,
      parent: this.bytesToHex(parsed.parentChecksum),
      relatedObjects: this.parseRelatedObjects(parsed.relatedObjects),
      subject: parsed.subject,
      body: parsed.body,
      timestamp: parsed.timestamp,
      rootTreeContents: this.bytesToHex(parsed.rootTreeContents),
      rootTreeMetadata: this.bytesToHex(parsed.rootTreeMetadata)
    };
  }

  /**
   * Parse a dirtree file and return directory structure
   * @param {Uint8Array} dirtreeData - The binary dirtree data
   * @returns {Promise<Object>} The parsed dirtree data
   */
  async parseDirtreeFile(dirtreeData) {
    // Use the simple OSTree parser
    const parsed = this.ostreeSimpleParser.parseDirtree(dirtreeData);

    return {
      files: this.parseFiles(parsed.files),
      directories: this.parseDirectories(parsed.directories)
    };
  }

  /**
   * Fetch and parse a commit from a URL
   * @param {string} url - The URL to fetch the commit from
   * @returns {Promise<Object>} The parsed commit data
   */
  async fetchAndParseCommit(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch commit: ${response.status}`);
    }
    
    const arrayBuffer = await response.arrayBuffer();
    const commitData = new Uint8Array(arrayBuffer);
    
    return this.parseCommitFile(commitData);
  }

  /**
   * Fetch and parse a dirtree from a URL
   * @param {string} url - The URL to fetch the dirtree from
   * @returns {Promise<Object>} The parsed dirtree data
   */
  async fetchAndParseDirtree(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch dirtree: ${response.status}`);
    }
    
    const arrayBuffer = await response.arrayBuffer();
    const dirtreeData = new Uint8Array(arrayBuffer);
    
    return this.parseDirtreeFile(dirtreeData);
  }

  /**
   * Parse metadata from array of dictionary entries
   * @param {Array} metadataArray - Array of [key, value] pairs
   * @returns {Object} The metadata object
   */
  parseMetadata(metadataArray) {
    const metadata = {};
    
    for (const entry of metadataArray) {
      if (Array.isArray(entry) && entry.length === 2) {
        const [key, value] = entry;
        metadata[key] = value;
      }
    }
    
    return metadata;
  }

  /**
   * Parse related objects from array of [name, checksum] pairs
   * @param {Array} relatedObjectsArray - Array of [name, checksum] pairs
   * @returns {Array<Object>} Array of related object info
   */
  parseRelatedObjects(relatedObjectsArray) {
    return relatedObjectsArray.map(entry => {
      if (Array.isArray(entry) && entry.length === 2) {
        const [name, checksumArray] = entry;
        return {
          name,
          checksum: this.bytesToHex(checksumArray)
        };
      }
      return null;
    }).filter(Boolean);
  }

  /**
   * Parse files from array of [filename, checksum] pairs
   * @param {Array} filesArray - Array of [filename, checksum] pairs
   * @returns {Array<Object>} Array of file info
   */
  parseFiles(filesArray) {
    if (!filesArray || !Array.isArray(filesArray)) {
      return [];
    }
    
    return filesArray.map(entry => {
      if (Array.isArray(entry) && entry.length === 2) {
        const [filename, checksumArray] = entry;
        return {
          name: filename,
          checksum: this.bytesToHex(checksumArray)
        };
      }
      return null;
    }).filter(Boolean);
  }

  /**
   * Parse directories from array of [dirname, tree_checksum, meta_checksum] triplets
   * @param {Array} directoriesArray - Array of [dirname, tree_checksum, meta_checksum] triplets
   * @returns {Array<Object>} Array of directory info
   */
  parseDirectories(directoriesArray) {
    if (!directoriesArray || !Array.isArray(directoriesArray)) {
      return [];
    }
    
    return directoriesArray.map(entry => {
      if (Array.isArray(entry) && entry.length === 3) {
        const [dirname, treeChecksumArray, metaChecksumArray] = entry;
        return {
          name: dirname,
          treeChecksum: this.bytesToHex(treeChecksumArray),
          metaChecksum: this.bytesToHex(metaChecksumArray)
        };
      }
      return null;
    }).filter(Boolean);
  }

  /**
   * Convert a byte array to hexadecimal string
   * @param {Uint8Array|Array} bytes - The byte array
   * @returns {string} The hexadecimal string
   */
  bytesToHex(bytes) {
    if (!bytes || bytes.length === 0) {
      return '';
    }
    
    return Array.from(bytes)
      .map(byte => byte.toString(16).padStart(2, '0'))
      .join('');
  }

  /**
   * Convert a hexadecimal string to byte array
   * @param {string} hex - The hexadecimal string
   * @returns {Uint8Array} The byte array
   */
  hexToBytes(hex) {
    if (!hex || hex.length === 0) {
      return new Uint8Array(0);
    }
    
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < hex.length; i += 2) {
      bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
    }
    return bytes;
  }
}
