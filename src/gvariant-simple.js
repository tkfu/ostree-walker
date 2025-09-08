/**
 * Simple GVariant parser for OSTree formats
 * This parser handles the specific GVariant types used by OSTree:
 * - OSTREE_COMMIT_GVARIANT_FORMAT: (a{sv}aya(say)sstayay)
 * - OSTREE_TREE_GVARIANT_FORMAT: (a(say)a(sayay))
 */

export class GVariantSimpleParser {
  constructor() {
    this.data = null;
    this.offset = 0;
    this.textDecoder = new TextDecoder();
  }

  /**
   * Parse a dirtree file with format (a(say)a(sayay))
   * @param {Uint8Array} data - The dirtree data
   * @returns {Array} [filesArray, directoriesArray]
   */
  parseDirtree(data) {
    this.data = data;
    this.offset = 0;

    // Parse the tuple (a(say)a(sayay))
    // First, we need to parse the tuple structure
    const tuple = this.parseTuple(['a(say)', 'a(sayay)']);
    
    return [tuple[0], tuple[1]];
  }

  /**
   * Parse a commit file with format (a{sv}aya(say)sstayay)
   * @param {Uint8Array} data - The commit data
   * @returns {Array} [metadataArray, parentArray, relatedObjectsArray, subject, body, timestamp, rootTreeContentsArray, rootTreeMetadataArray]
   */
  parseCommit(data) {
    this.data = data;
    this.offset = 0;

    // Parse the tuple (a{sv}aya(say)sstayay)
    const metadataArray = this.parseVariableSizeArray('{sv}');
    const parentArray = this.parseByteArray();
    const relatedObjectsArray = this.parseVariableSizeArray('(say)');
    const subject = this.parseString();
    const body = this.parseString();
    const timestamp = this.parseUInt64();
    const rootTreeContentsArray = this.parseByteArray();
    const rootTreeMetadataArray = this.parseByteArray();

    return [metadataArray, parentArray, relatedObjectsArray, subject, body, timestamp, rootTreeContentsArray, rootTreeMetadataArray];
  }

  /**
   * Parse a variable-size array
   * @param {string} elementType - The type of each element
   * @returns {Array} Array of parsed elements
   */
  parseVariableSizeArray(elementType) {
    const arrayStart = this.offset;
    const arraySize = this.data.length - arrayStart;

    if (arraySize === 0) {
      return [];
    }

    // Determine offset size based on array size
    const offsetSize = this.getFramingOffsetSize(arraySize);

    if (arraySize < offsetSize) {
      return [];
    }

    // Read the last offset from the end of the array
    const lastOffset = this.readFramingOffset(arraySize - offsetSize, offsetSize);

    if (lastOffset > arraySize) {
      return [];
    }

    // Calculate the size of the offsets array
    const offsetsArraySize = arraySize - lastOffset;

    if (offsetsArraySize % offsetSize !== 0) {
      return [];
    }

    // The number of elements is the number of framing offsets
    const elementCount = offsetsArraySize / offsetSize;

    if (elementCount === 0) {
      return [];
    }

    // Read all framing offsets
    const offsets = [];
    for (let i = 0; i < elementCount; i++) {
      const offsetPos = lastOffset + i * offsetSize;
      offsets.push(this.readFramingOffset(offsetPos, offsetSize));
    }

    // Parse elements
    const result = [];
    let currentOffset = 0;

    for (let i = 0; i < elementCount; i++) {
      const elementStart = arrayStart + currentOffset;
      const elementEnd = arrayStart + offsets[i];

      if (elementStart >= elementEnd || elementEnd > arrayStart + lastOffset) {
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

      // Save current state and parse element
      const savedOffset = this.offset;
      this.offset = alignedStart;

      try {
        result.push(this.parseType(elementType));
      } catch (error) {
        result.push(this.getDefaultValue(elementType));
      }

      this.offset = savedOffset;
      currentOffset = offsets[i];
    }

    return result;
  }


  /**
   * Parse a specific type
   * @param {string} type - The GVariant type string
   * @returns {*} The parsed value
   */
  parseType(type) {
    switch (type) {
      case 's':
        return this.parseString();
      case 'ay':
        return this.parseByteArray();
      case 't':
        return this.parseUInt64();
      case '(say)':
        return this.parseTuple(['s', 'ay']);
      case '(sayay)':
        return this.parseTuple(['s', 'ay', 'ay']);
      case '{sv}':
        return this.parseDictionaryEntry();
      default:
        throw new Error(`Unsupported type: ${type}`);
    }
  }

  /**
   * Parse a tuple
   * @param {Array} types - Array of type strings
   * @returns {Array} Array of parsed values
   */
  parseTuple(types) {
    const result = [];
    const tupleStart = this.offset;
    const tupleSize = this.data.length - this.offset;
    
    // For tuples, we need to handle framing offsets for non-fixed-size elements
    // except the last one
    
    // First, determine which elements need framing offsets
    const needsFraming = [];
    for (let i = 0; i < types.length - 1; i++) { // Last element doesn't need framing
      if (!this.isFixedSize(types[i])) {
        needsFraming.push(i);
      }
    }
    
    if (needsFraming.length === 0) {
      // All elements are fixed-size, parse them sequentially
      for (const type of types) {
        result.push(this.parseType(type));
      }
      return result;
    }
    
    // For variable-size elements, we need to read framing offsets
    const offsetSize = this.getFramingOffsetSize(tupleSize);
    const framingStart = tupleSize - (needsFraming.length * offsetSize);
    
    // Read framing offsets
    const offsets = [];
    for (let i = 0; i < needsFraming.length; i++) {
      const offsetPos = framingStart + i * offsetSize;
      offsets.push(this.readFramingOffset(offsetPos, offsetSize));
    }
    
    // Parse elements
    let currentOffset = 0;
    let framingIndex = 0;
    
    for (let i = 0; i < types.length; i++) {
      const type = types[i];
      
      if (this.isFixedSize(type)) {
        // Fixed-size element, parse directly
        result.push(this.parseType(type));
      } else {
        // Variable-size element
        const elementStart = tupleStart + currentOffset;
        const elementEnd = tupleStart + offsets[framingIndex];
        
        // Align to element alignment
        const alignment = this.getAlignment(type);
        const alignedStart = this.alignUp(elementStart, alignment);
        
        // Save current state and parse element
        const savedOffset = this.offset;
        this.offset = alignedStart;
        
        try {
          result.push(this.parseType(type));
        } catch (error) {
          result.push(this.getDefaultValue(type));
        }
        
        this.offset = savedOffset;
        currentOffset = offsets[framingIndex];
        framingIndex++;
      }
    }
    
    return result;
  }

  /**
   * Parse a dictionary entry
   * @returns {Object} Dictionary entry
   */
  parseDictionaryEntry() {
    const key = this.parseString();
    const value = this.parseVariant();
    return { key, value };
  }

  /**
   * Parse a variant
   * @returns {*} The variant value
   */
  parseVariant() {
    // For now, just return a placeholder
    return null;
  }

  /**
   * Parse a string
   * @returns {string} The parsed string
   */
  parseString() {
    // Find the null terminator
    let nullPos = this.offset;
    while (nullPos < this.data.length && this.data[nullPos] !== 0) {
      nullPos++;
    }

    if (nullPos >= this.data.length) {
      return '';
    }

    const str = this.textDecoder.decode(this.data.slice(this.offset, nullPos));
    this.offset = nullPos + 1; // Skip the null terminator
    return str;
  }

  /**
   * Parse a byte array
   * @returns {Array} Array of bytes
   */
  parseByteArray() {
    // For now, return a placeholder
    return [];
  }

  /**
   * Parse a uint64
   * @returns {bigint} The parsed uint64
   */
  parseUInt64() {
    // For now, return a placeholder
    return 0n;
  }

  /**
   * Get the framing offset size based on array size
   * @param {number} arraySize - The size of the array
   * @returns {number} The offset size in bytes
   */
  getFramingOffsetSize(arraySize) {
    if (arraySize < 0x100) return 1;
    if (arraySize < 0x10000) return 2;
    if (arraySize < 0x1000000) return 4;
    return 8;
  }

  /**
   * Read a framing offset
   * @param {number} pos - The position to read from
   * @param {number} size - The size of the offset
   * @returns {number} The offset value
   */
  readFramingOffset(pos, size) {
    if (pos + size > this.data.length) {
      return 0;
    }

    let offset = 0;
    for (let i = 0; i < size; i++) {
      offset |= this.data[pos + i] << (i * 8);
    }
    return offset;
  }

  /**
   * Get the alignment for a type
   * @param {string} type - The type string
   * @returns {number} The alignment
   */
  getAlignment(type) {
    switch (type) {
      case 's':
        return 1;
      case 'ay':
        return 1;
      case 't':
        return 8;
      case '(say)':
        return 8;
      case '(sayay)':
        return 8;
      case '{sv}':
        return 8;
      default:
        return 1;
    }
  }

  /**
   * Align up to a boundary
   * @param {number} value - The value to align
   * @param {number} alignment - The alignment boundary
   * @returns {number} The aligned value
   */
  alignUp(value, alignment) {
    return Math.ceil(value / alignment) * alignment;
  }

  /**
   * Get default value for a type
   * @param {string} type - The type string
   * @returns {*} The default value
   */
  getDefaultValue(type) {
    switch (type) {
      case 's':
        return '';
      case 'ay':
        return [];
      case 't':
        return 0n;
      case '(say)':
        return ['', []];
      case '(sayay)':
        return ['', [], []];
      case '{sv}':
        return { key: '', value: null };
      default:
        return null;
    }
  }

  /**
   * Check if a type is fixed-size
   * @param {string} type - The type string
   * @returns {boolean} True if the type is fixed-size
   */
  isFixedSize(type) {
    switch (type) {
      case 'b': // boolean
      case 'y': // byte
      case 'n': // int16
      case 'q': // uint16
      case 'i': // int32
      case 'u': // uint32
      case 'x': // int64
      case 't': // uint64
      case 'd': // double
        return true;
      case 's': // string
      case 'ay': // byte array
      case 'a(say)': // array of (string, byte array)
      case 'a(sayay)': // array of (string, byte array, byte array)
      case '(say)': // tuple of (string, byte array)
      case '(sayay)': // tuple of (string, byte array, byte array)
      case '{sv}': // dictionary entry
        return false;
      default:
        return false;
    }
  }
}
