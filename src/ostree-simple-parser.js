/**
 * Simple OSTree parser for specific formats
 * Focuses only on the concrete types we need:
 * - OSTree commit: (a{sv}aya(say)sstayay)
 * - OSTree dirtree: (a(say)a(sayay))
 */

export class OSTreeSimpleParser {
  constructor() {
    this.textDecoder = new TextDecoder();
  }

  /**
   * Parse an OSTree commit file
   * Format: (a{sv}aya(say)sstayay)
   * @param {Uint8Array} data - The commit data
   * @returns {Object} Parsed commit data
   */
  parseCommit(data) {
    // Parse the structure (a{sv}aya(say)sstayay)
    const structureSize = data.length;
    const offsetSize = this.getFramingOffsetSize(structureSize);
    
    // For structure (a{sv}aya(say)sstayay):
    // - a{sv} - variable width, needs framing offset
    // - ay - fixed width (parent checksum)
    // - a(say) - variable width, needs framing offset  
    // - s - variable width, needs framing offset
    // - s - variable width, needs framing offset
    // - t - fixed width (timestamp)
    // - ay - fixed width (root tree contents)
    // - ay - fixed width (root tree metadata) - last element, no framing offset
    
    // Read framing offsets from the end (in reverse order)
    const framingOffsets = [];
    
    // Count elements that need framing offsets:
    // a{sv}, ay, a(say), s, s, ay = 6 elements need framing offsets
    // t (fixed width) and last ay don't need framing offsets
    const numFramingOffsets = 6;
    const framingOffsetStart = structureSize - (numFramingOffsets * offsetSize);
    
    for (let i = 0; i < numFramingOffsets; i++) {
      const value = this.readFramingOffset(data, framingOffsetStart + i * offsetSize, offsetSize);
      framingOffsets.unshift(value);
    }
    
    let pos = 0;
    let offsetIndex = 0;
    
    // Parse a{sv} (metadata)
    const metadataEnd = framingOffsets[offsetIndex++];
    const metadata = this.parseDictionary(data.slice(pos, metadataEnd));
    pos = metadataEnd;
    
    // Parse ay (parent checksum) - fixed width, 32 bytes
    const parentChecksumEnd = framingOffsets[offsetIndex++];
    const parentChecksum = Array.from(data.slice(pos, parentChecksumEnd));
    pos = parentChecksumEnd;
    
    // Parse a(say) (related objects)
    const relatedObjectsEnd = framingOffsets[offsetIndex++];
    const relatedObjects = this.parseVariableWidthArray(data.slice(pos, relatedObjectsEnd), 'say');
    pos = relatedObjectsEnd;
    
    // Parse s (subject)
    const subjectEnd = framingOffsets[offsetIndex++];
    const subject = this.parseString(data.slice(pos, subjectEnd));
    pos = subjectEnd;
    
    // Parse s (body)
    const bodyEnd = framingOffsets[offsetIndex++];
    const body = this.parseString(data.slice(pos, bodyEnd));
    pos = bodyEnd;
    
    // Parse t (timestamp) - fixed width, 8 bytes, big-endian (no framing offset needed)
    // The timestamp has alignment of 8, so we need to align pos to the next 8-byte boundary
    pos = this.alignUp(pos, 8);
    const timestamp = this.parseUint64(data.slice(pos, pos + 8));
    pos += 8;
    
    // Parse ay (root tree contents) - fixed width, 32 bytes
    const rootTreeContentsEnd = framingOffsets[offsetIndex++];
    const rootTreeContents = Array.from(data.slice(pos, rootTreeContentsEnd));
    pos = rootTreeContentsEnd;
    
    // Parse ay (root tree metadata) - last element, read to end but stop before framing offsets
    const framingOffsetSectionStart = structureSize - (numFramingOffsets * offsetSize);
    const rootTreeMetadata = Array.from(data.slice(pos, framingOffsetSectionStart));
    
    return {
      metadata,
      parentChecksum,
      relatedObjects,
      subject,
      body,
      timestamp,
      rootTreeContents,
      rootTreeMetadata
    };
  }

  /**
   * Parse an OSTree dirtree file
   * Format: (a(say)a(sayay))
   * @param {Uint8Array} data - The dirtree data
   * @returns {Object} Parsed dirtree data
   */
  parseDirtree(data) {
    // Parse the structure (a(say)a(sayay))
    // This is a structure with two variable-width arrays
    
    const structureSize = data.length;
    
    // Determine framing offset size based on structure size
    const offsetSize = this.getFramingOffsetSize(structureSize);
    
    // For structure (a(say)a(sayay)):
    // - First element: a(say) - variable width array, needs framing offset
    // - Second element: a(sayay) - variable width array, last element, no framing offset
    
    // Read the framing offset for the first element (stored at the end)
    const firstElementOffset = this.readFramingOffset(data, structureSize - offsetSize, offsetSize);
    
    // Parse the first array: a(say) (files)
    const filesArrayData = data.slice(0, firstElementOffset);
    const files = this.parseVariableWidthArray(filesArrayData, 'say');
    
    // Parse the second array: a(sayay) (directories)
    const directoriesArrayData = data.slice(firstElementOffset, structureSize - offsetSize);
    const directories = this.parseVariableWidthArray(directoriesArrayData, 'sayay');
    
    return {
      files,
      directories
    };
  }

  /**
   * Get the framing offset size based on container size
   * @param {number} size - The container size
   * @returns {number} The framing offset size in bytes
   */
  getFramingOffsetSize(size) {
    if (size === 0) return 0;
    if (size <= 255) return 1;
    if (size <= 65535) return 2;
    if (size <= 4294967295) return 4;
    return 8;
  }

  /**
   * Read a framing offset from the data
   * @param {Uint8Array} data - The data to read from
   * @param {number} offset - The offset position
   * @param {number} size - The size of the offset in bytes
   * @returns {number} The framing offset value
   */
  readFramingOffset(data, offset, size) {
    let value = 0;
    for (let i = 0; i < size; i++) {
      value |= data[offset + i] << (i * 8);
    }
    return value;
  }

  /**
   * Parse a variable-width array
   * @param {Uint8Array} arrayData - The array data
   * @param {string} elementType - The type of each element
   * @returns {Array} Array of parsed elements
   */
  parseVariableWidthArray(arrayData, elementType) {
    if (arrayData.length === 0) return [];
    
    const arraySize = arrayData.length;
    const offsetSize = this.getFramingOffsetSize(arraySize);
    
    // Read the last offset from the end of the array
    const lastOffset = this.readFramingOffset(arrayData, arraySize - offsetSize, offsetSize);
    
    // Calculate array length: length = (size - last_offset) / offset_size
    const elementCount = (arraySize - lastOffset) / offsetSize;
    
    if (elementCount === 0) return [];
    
    // Read all framing offsets
    const offsets = [];
    for (let i = 0; i < elementCount; i++) {
      const offsetPos = lastOffset + i * offsetSize;
      offsets.push(this.readFramingOffset(arrayData, offsetPos, offsetSize));
    }
    
    // Parse elements
    const result = [];
    let currentOffset = 0;
    
    for (let i = 0; i < elementCount; i++) {
      const elementStart = currentOffset;
      const elementEnd = offsets[i];
      
      if (elementStart >= elementEnd) {
        result.push(this.getDefaultValue(elementType));
        continue;
      }
      
      // Align to element alignment
      const alignment = this.getAlignment(elementType);
      const alignedStart = this.alignUp(elementStart, alignment);
      
      if (alignedStart > elementEnd) {
        result.push(this.getDefaultValue(elementType));
        continue;
      }
      
      // Parse the element
      const elementData = arrayData.slice(alignedStart, elementEnd);
      result.push(this.parseElement(elementData, elementType));
      
      currentOffset = offsets[i];
    }
    
    return result;
  }

  /**
   * Get alignment for a type
   * @param {string} type - The type string
   * @returns {number} The alignment
   */
  getAlignment(type) {
    switch (type) {
      case 's': // string
      case 'ay': // byte array
        return 1;
      case 'u': // 32-bit unsigned integer
        return 4;
      case 't': // 64-bit unsigned integer
        return 8;
      case 'say': // structure (string, byte array)
      case 'sayay': // structure (string, byte array, byte array)
        return 1; // alignment of container is max alignment of children
      default:
        return 1;
    }
  }

  /**
   * Align an offset up to the nearest multiple of alignment
   * @param {number} offset - The offset
   * @param {number} alignment - The alignment
   * @returns {number} The aligned offset
   */
  alignUp(offset, alignment) {
    return Math.ceil(offset / alignment) * alignment;
  }

  /**
   * Parse an element based on its type
   * @param {Uint8Array} data - The element data
   * @param {string} type - The element type
   * @returns {Array} The parsed element
   */
  parseElement(data, type) {
    switch (type) {
      case 'say': // (string, byte array)
        return this.parseStructure(data, ['s', 'ay']);
      case 'sayay': // (string, byte array, byte array)
        return this.parseStructure(data, ['s', 'ay', 'ay']);
      default:
        return this.getDefaultValue(type);
    }
  }

  /**
   * Parse a structure
   * @param {Uint8Array} data - The structure data
   * @param {Array} types - Array of field types
   * @returns {Array} The parsed structure
   */
  parseStructure(data, types) {
    const result = [];
    let pos = 0;
    
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      const alignment = this.getAlignment(type);
      
      // Align position
      pos = this.alignUp(pos, alignment);
      
      if (type === 's') {
        // Parse string (null-terminated)
        let nullPos = pos;
        while (nullPos < data.length && data[nullPos] !== 0) {
          nullPos++;
        }
        const str = this.textDecoder.decode(data.slice(pos, nullPos));
        result.push(str);
        pos = nullPos + 1;
      } else if (type === 'ay') {
        // Parse byte array (32 bytes for checksums)
        const byteArray = Array.from(data.slice(pos, pos + 32));
        result.push(byteArray);
        pos += 32;
      }
    }
    
    return result;
  }

  /**
   * Get default value for a type
   * @param {string} type - The type
   * @returns {*} The default value
   */
  getDefaultValue(type) {
    switch (type) {
      case 'say':
        return ['', []];
      case 'sayay':
        return ['', [], []];
      default:
        return null;
    }
  }

  /**
   * Parse a dictionary (a{sv})
   * @param {Uint8Array} data - The dictionary data
   * @returns {Object} The parsed dictionary
   */
  parseDictionary(data) {
    // For now, return empty dictionary - this is complex to implement
    // and not needed for the basic commit parsing
    return {};
  }

  /**
   * Parse a string
   * @param {Uint8Array} data - The string data
   * @returns {string} The parsed string
   */
  parseString(data) {
    // Find null terminator
    let nullPos = 0;
    while (nullPos < data.length && data[nullPos] !== 0) {
      nullPos++;
    }
    return this.textDecoder.decode(data.slice(0, nullPos));
  }

  /**
   * Parse a 64-bit unsigned integer (big-endian)
   * @param {Uint8Array} data - The 64-bit integer data (8 bytes)
   * @returns {number} The 64-bit integer value
   */
  parseUint64(data) {
    // Big-endian 64-bit integer
    let value = 0;
    for (let i = 0; i < 8; i++) {
      value = (value << 8) | data[i];
    }
    return value;
  }

  /**
   * Parse an OSTree compressed file (.filez)
   * Format: 4-byte header size + 4-byte padding + GVariant header (tuuuusa(ayay)) + zlib-compressed content
   * @param {Uint8Array} data - The compressed file data
   * @returns {Promise<Uint8Array>} The decompressed file content
   */
  async parseCompressedFile(data) {
    // Parse OSTree file format:
    // 4-byte header size (big-endian) + 4-byte padding + GVariant header + zlib-compressed content
    
    let pos = 0;
    
    // Read header size (4 bytes, big-endian)
    const headerSize = (data[pos] << 24) | (data[pos + 1] << 16) | (data[pos + 2] << 8) | data[pos + 3];
    pos += 4;
    
    // Skip 4-byte padding
    pos += 4;
    
    // Parse GVariant header (tuuuusa(ayay))
    const headerData = data.slice(pos, pos + headerSize);
    const header = this.parseCompressedFileHeader(headerData);
    pos += headerSize;
    
    // The rest is zlib-compressed content
    const compressedData = data.slice(pos);
    
    // Decompress using raw zlib format
    return await this.decompressRawZlib(compressedData);
  }

  /**
   * Parse the compressed file header GVariant (tuuuusa(ayay))
   * @param {Uint8Array} data - The header data
   * @returns {Object} Parsed header information
   */
  parseCompressedFileHeader(data) {
    // Parse structure (tuuuusa(ayay))
    const structureSize = data.length;
    const offsetSize = this.getFramingOffsetSize(structureSize);
    
    // For structure (tuuuusa(ayay)):
    // - t - fixed width (size)
    // - u - fixed width (uid)
    // - u - fixed width (gid) 
    // - u - fixed width (mode)
    // - u - fixed width (rdev)
    // - s - variable width (symlink target)
    // - a(ayay) - variable width (xattrs) - last element, no framing offset
    
    // Read framing offsets from the end (in reverse order)
    const framingOffsets = [];
    
    // Count elements that need framing offsets:
    // s, a(ayay) = 2 elements that would need framing offsets, but a(ayay) is the last element, so no framing offset is needed
    // t, u, u, u, u (fixed width) don't need framing offsets
    const numFramingOffsets = 1;
    const framingOffsetStart = structureSize - (numFramingOffsets * offsetSize);
    
    for (let i = 0; i < numFramingOffsets; i++) {
      const value = this.readFramingOffset(data, framingOffsetStart + i * offsetSize, offsetSize);
      framingOffsets.unshift(value);
    }
    
    let pos = 0;
    let offsetIndex = 0;
    
    // Parse t (size) - fixed width, 8 bytes, big-endian
    pos = this.alignUp(pos, 8); // t has alignment of 8
    const size = this.parseUint64(data.slice(pos, pos + 8));
    pos += 8;
    
    // Parse u (uid) - fixed width, 4 bytes, big-endian
    pos = this.alignUp(pos, 4); // u has alignment of 4
    const uid = this.parseUint32(data.slice(pos, pos + 4));
    pos += 4;
    
    // Parse u (gid) - fixed width, 4 bytes, big-endian
    pos = this.alignUp(pos, 4);
    const gid = this.parseUint32(data.slice(pos, pos + 4));
    pos += 4;
    
    // Parse u (mode) - fixed width, 4 bytes, big-endian
    pos = this.alignUp(pos, 4);
    const mode = this.parseUint32(data.slice(pos, pos + 4));
    pos += 4;
    
    // Parse u (rdev) - fixed width, 4 bytes, big-endian
    pos = this.alignUp(pos, 4);
    const rdev = this.parseUint32(data.slice(pos, pos + 4));
    pos += 4;
    
    // Parse s (symlink target)
    const symlinkEnd = framingOffsets[offsetIndex++];
    const symlinkTarget = this.parseString(data.slice(pos, symlinkEnd));
    pos = symlinkEnd;
    
    // Parse a(ayay) (xattrs) - last element, read to end (no framing offset)
    const xattrsData = data.slice(pos);
    const xattrs = this.parseVariableWidthArray(xattrsData, 'ayay');
    
    return {
      size,
      uid,
      gid,
      mode,
      rdev,
      symlinkTarget,
      xattrs
    };
  }

  /**
   * Parse a 32-bit unsigned integer (big-endian)
   * @param {Uint8Array} data - The data (4 bytes)
   * @returns {number} The parsed value
   */
  parseUint32(data) {
    return (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
  }

  /**
   * Decompress raw zlib data using browser's DecompressionStream API
   * @param {Uint8Array} compressedData - The compressed data
   * @returns {Promise<Uint8Array>} The decompressed data
   */
  async decompressRawZlib(compressedData) {
    try {
      // Use the browser's built-in DecompressionStream API with 'deflate-raw' format
      // This matches G_ZLIB_COMPRESSOR_FORMAT_RAW used by OSTree
      const stream = new DecompressionStream('deflate-raw');
      const writer = stream.writable.getWriter();
      const reader = stream.readable.getReader();
      
      // Write the compressed data to the stream
      writer.write(compressedData);
      writer.close();
      
      // Read the decompressed data
      const chunks = [];
      let done = false;
      while (!done) {
        const { value, done: readerDone } = await reader.read();
        done = readerDone;
        if (value) {
          chunks.push(value);
        }
      }
      
      // Combine all chunks into a single Uint8Array
      const totalLength = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const result = new Uint8Array(totalLength);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      
      return result;
    } catch (error) {
      console.error('Error decompressing raw zlib data:', error);
      throw new Error(`Failed to decompress file: ${error.message}`);
    }
  }
}
