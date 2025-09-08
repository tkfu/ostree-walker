/**
 * OSTree-specific parser that manually handles the binary formats
 * without trying to implement a full GVariant parser
 */

export class OSTreeParser {
  constructor() {
    this.data = null;
    this.offset = 0;
  }

  /**
   * Parse an OSTree commit file
   * @param {Uint8Array} data - The binary data
   * @returns {Array} The parsed commit structure
   */
  parseCommit(data) {
    this.data = data;
    this.offset = 0;
    
    const result = [];
    
    // a{sv} - metadata array (skip for now, return empty array)
    result.push([]);
    
    // ay - parent checksum (skip for now, return empty array)
    result.push([]);
    
    // a(say) - related objects (skip for now, return empty array)
    result.push([]);
    
    // s - subject (skip for now, return empty string)
    result.push('');
    
    // s - body (skip for now, return empty string)
    result.push('');
    
    // t - timestamp (skip for now, return 0)
    result.push(0n);
    
    // ay - root tree contents (32 bytes) - find at the end of the file
    const rootTreeContents = this.findRootTreeContents();
    result.push(rootTreeContents);
    
    // ay - root tree metadata (32 bytes) - find at the end of the file
    const rootTreeMetadata = this.findRootTreeMetadata();
    result.push(rootTreeMetadata);
    
    return result;
  }

  /**
   * Find the root tree contents checksum (32 bytes at the end)
   * @returns {Array} The root tree contents as byte array
   */
  findRootTreeContents() {
    // The root tree contents should be the last 64 bytes of the file
    // (32 bytes for contents + 32 bytes for metadata)
    if (this.data.length < 64) {
      return new Array(32).fill(0);
    }
    
    const start = this.data.length - 64;
    return Array.from(this.data.slice(start, start + 32));
  }

  /**
   * Find the root tree metadata checksum (32 bytes at the end)
   * @returns {Array} The root tree metadata as byte array
   */
  findRootTreeMetadata() {
    // The root tree metadata should be the last 32 bytes of the file
    if (this.data.length < 32) {
      return new Array(32).fill(0);
    }
    
    const start = this.data.length - 32;
    return Array.from(this.data.slice(start, start + 32));
  }

  /**
   * Parse an OSTree dirtree file
   * @param {Uint8Array} data - The binary data
   * @returns {Array} The parsed dirtree structure
   */
  parseDirtree(data) {
    this.data = data;
    this.offset = 0;
    
    const result = [];
    
    // a(say) - files array
    result.push(this.parseFilesArray());
    
    // a(sayay) - directories array
    result.push(this.parseDirectoriesArray());
    
    return result;
  }

  /**
   * Parse the files array from a dirtree
   * @returns {Array} Array of file entries
   */
  parseFilesArray() {
    const files = [];
    
    // The dirtree structure is (a(say)a(sayay))
    // First array: a(say) - array of (filename, checksum) for files
    // We need to parse the first array until we hit the second array
    
    let pos = 0;
    
    // Parse the first array (files)
    while (pos < this.data.length - 32) { // Need at least 32 bytes for checksum
      // Find the next null terminator
      let nullPos = pos;
      while (nullPos < this.data.length && this.data[nullPos] !== 0) {
        nullPos++;
      }
      
      if (nullPos >= this.data.length) {
        break;
      }
      
      // Extract the name
      const name = new TextDecoder().decode(this.data.slice(pos, nullPos));
      
      // Check if we have enough data for a file entry (32-byte checksum)
      if (nullPos + 1 + 32 <= this.data.length) {
        const checksum = this.data.slice(nullPos + 1, nullPos + 1 + 32);
        files.push([name, Array.from(checksum)]);
        pos = nullPos + 1 + 32; // Move past the 32-byte checksum
      } else {
        break;
      }
    }
    
    return files;
  }

  /**
   * Parse the directories array from a dirtree
   * @returns {Array} Array of directory entries
   */
  parseDirectoriesArray() {
    const directories = [];
    
    // The dirtree structure is (a(say)a(sayay))
    // Second array: a(sayay) - array of (dirname, tree_checksum, meta_checksum) for directories
    // We need to find where the first array ends and start parsing from there
    
    // First, find where the files array ends by parsing it
    let pos = 0;
    
    // Skip the files array
    while (pos < this.data.length - 32) {
      let nullPos = pos;
      while (nullPos < this.data.length && this.data[nullPos] !== 0) {
        nullPos++;
      }
      
      if (nullPos >= this.data.length) {
        break;
      }
      
      // Check if we have enough data for a file entry (32-byte checksum)
      if (nullPos + 1 + 32 <= this.data.length) {
        pos = nullPos + 1 + 32; // Move past the 32-byte checksum
      } else {
        break;
      }
    }
    
    // Now parse the directories array starting from where files ended
    while (pos < this.data.length - 64) { // Need at least 64 bytes for both checksums
      // Find the next null terminator
      let nullPos = pos;
      while (nullPos < this.data.length && this.data[nullPos] !== 0) {
        nullPos++;
      }
      
      if (nullPos >= this.data.length) {
        break;
      }
      
      // Extract the name
      const name = new TextDecoder().decode(this.data.slice(pos, nullPos));
      
      // Check if this is a directory entry (64-byte checksums)
      if (nullPos + 1 + 64 <= this.data.length) {
        const treeChecksum = this.data.slice(nullPos + 1, nullPos + 1 + 32);
        const metaChecksum = this.data.slice(nullPos + 1 + 32, nullPos + 1 + 64);
        directories.push([name, Array.from(treeChecksum), Array.from(metaChecksum)]);
        pos = nullPos + 1 + 64; // Move past both checksums
      } else {
        break;
      }
    }
    
    return directories;
  }

  /**
   * Find a pattern in the data starting from a given position
   * @param {Uint8Array} pattern - The pattern to search for
   * @param {number} startPos - The position to start searching from
   * @returns {number} The position of the pattern, or -1 if not found
   */
  findPattern(pattern, startPos) {
    for (let i = startPos; i <= this.data.length - pattern.length; i++) {
      let match = true;
      for (let j = 0; j < pattern.length; j++) {
        if (this.data[i + j] !== pattern[j]) {
          match = false;
          break;
        }
      }
      if (match) {
        return i;
      }
    }
    return -1;
  }

  /**
   * Parse a byte array of a specific length
   * @param {number} length - The length of the byte array
   * @returns {Array} The byte array
   */
  parseByteArray(length) {
    if (this.offset + length > this.data.length) {
      return new Array(length).fill(0);
    }
    
    const result = Array.from(this.data.slice(this.offset, this.offset + length));
    this.offset += length;
    return result;
  }

  /**
   * Check if a string looks like a file name
   * @param {string} name - The name to check
   * @returns {boolean} True if it looks like a file name
   */
  isLikelyFile(name) {
    // Files typically have extensions or are simple names
    return name.includes('.') || name.length < 10;
  }

  /**
   * Check if a string looks like a directory name
   * @param {string} name - The name to check
   * @returns {boolean} True if it looks like a directory name
   */
  isLikelyDirectory(name) {
    // Directories typically don't have extensions and are simple names
    return !name.includes('.') && name.length < 20;
  }
}