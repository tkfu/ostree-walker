/**
 * GVariant Parser for OSTree
 * 
 * Simplified implementation focused on OSTree-specific formats:
 * - (a{sv}aya(say)sstayay) - commit format
 * - (a(say)a(sayay)) - dirtree format
 */

export class GVariantParser {
  constructor() {
    this.data = null;
    this.offset = 0;
  }

  /**
   * Parse a GVariant value from binary data
   * @param {Uint8Array} data - The binary data to parse
   * @param {string} typeString - The GVariant type string
   * @returns {any} The parsed value
   */
  parseValue(data, typeString) {
    this.data = data;
    this.offset = 0;
    
    try {
      return this.parseType(typeString);
    } catch (error) {
      // Return default value for the type on error
      return this.getDefaultValue(typeString);
    }
  }

  /**
   * Parse a specific type from the current offset
   * @param {string} typeString - The type string to parse
   * @returns {any} The parsed value
   */
  parseType(typeString) {
    if (typeString.length === 0) {
      throw new Error('Empty type string');
    }

    const firstChar = typeString[0];

    switch (firstChar) {
      case 'b': return this.parseBoolean();
      case 'y': return this.parseByte();
      case 'n': return this.parseInt16();
      case 'q': return this.parseUint16();
      case 'i': return this.parseInt32();
      case 'u': return this.parseUint32();
      case 'x': return this.parseInt64();
      case 't': return this.parseUint64();
      case 's': return this.parseString();
      case 'a': return this.parseArray(typeString.slice(1));
      case '(': return this.parseStructure(typeString);
      case '{': return this.parseDictionaryEntry(typeString);
      default:
        throw new Error(`Unsupported type: ${firstChar}`);
    }
  }

  /**
   * Parse a boolean value
   * @returns {boolean} The boolean value
   */
  parseBoolean() {
    if (this.offset >= this.data.length) return false;
    const value = this.data[this.offset++];
    return value !== 0;
  }

  /**
   * Parse a byte value
   * @returns {number} The byte value (0-255)
   */
  parseByte() {
    if (this.offset >= this.data.length) return 0;
    return this.data[this.offset++];
  }

  /**
   * Parse a 16-bit signed integer
   * @returns {number} The integer value
   */
  parseInt16() {
    if (this.offset + 1 >= this.data.length) return 0;
    const value = this.data[this.offset] | (this.data[this.offset + 1] << 8);
    this.offset += 2;
    return value;
  }

  /**
   * Parse a 16-bit unsigned integer
   * @returns {number} The integer value
   */
  parseUint16() {
    if (this.offset + 1 >= this.data.length) return 0;
    const value = this.data[this.offset] | (this.data[this.offset + 1] << 8);
    this.offset += 2;
    return value;
  }

  /**
   * Parse a 32-bit signed integer
   * @returns {number} The integer value
   */
  parseInt32() {
    if (this.offset + 3 >= this.data.length) return 0;
    const value = this.data[this.offset] |
                  (this.data[this.offset + 1] << 8) |
                  (this.data[this.offset + 2] << 16) |
                  (this.data[this.offset + 3] << 24);
    this.offset += 4;
    return value;
  }

  /**
   * Parse a 32-bit unsigned integer
   * @returns {number} The integer value
   */
  parseUint32() {
    if (this.offset + 3 >= this.data.length) return 0;
    const value = this.data[this.offset] |
                  (this.data[this.offset + 1] << 8) |
                  (this.data[this.offset + 2] << 16) |
                  (this.data[this.offset + 3] << 24);
    this.offset += 4;
    return value;
  }

  /**
   * Parse a 64-bit signed integer
   * @returns {bigint} The integer value
   */
  parseInt64() {
    if (this.offset + 7 >= this.data.length) return 0n;
    
    // Read as little-endian
    let value = 0n;
    for (let i = 0; i < 8; i++) {
      value |= BigInt(this.data[this.offset + i]) << BigInt(i * 8);
    }
    this.offset += 8;
    
    // Convert to signed if negative
    if (value >= 0x8000000000000000n) {
      value -= 0x10000000000000000n;
    }
    
    return value;
  }

  /**
   * Parse a 64-bit unsigned integer
   * @returns {bigint} The integer value
   */
  parseUint64() {
    if (this.offset + 7 >= this.data.length) return 0n;
    
    let value = 0n;
    for (let i = 0; i < 8; i++) {
      value |= BigInt(this.data[this.offset + i]) << BigInt(i * 8);
    }
    this.offset += 8;
    
    return value;
  }

  /**
   * Parse a string value
   * @returns {string} The string value
   */
  parseString() {
    // Find null terminator
    let end = this.offset;
    while (end < this.data.length && this.data[end] !== 0) {
      end++;
    }
    
    if (end >= this.data.length) {
      // Unterminated string, return empty string
      this.offset = this.data.length;
      return '';
    }
    
    const result = new TextDecoder().decode(this.data.slice(this.offset, end));
    this.offset = end + 1;
    return result;
  }

  /**
   * Parse an array value
   * @param {string} elementType - The type of array elements
   * @returns {Array} The array value
   */
  parseArray(elementType) {
    const startOffset = this.offset;
    
    // Check if element type is fixed-size
    const elementSize = this.getFixedSize(elementType);
    
    if (elementSize > 0) {
      return this.parseFixedSizeArray(elementType, elementSize);
    } else {
      return this.parseVariableSizeArray(elementType);
    }
  }

  /**
   * Parse a fixed-size array
   * @param {string} elementType - The element type
   * @param {number} elementSize - The fixed size of each element
   * @returns {Array} The array value
   */
  parseFixedSizeArray(elementType, elementSize) {
    const arraySize = this.data.length - this.offset;
    const elementCount = Math.floor(arraySize / elementSize);
    
    const result = [];
    for (let i = 0; i < elementCount; i++) {
      result.push(this.parseType(elementType));
    }
    
    return result;
  }

  /**
   * Parse a variable-size array - simplified for OSTree formats
   * @param {string} elementType - The element type
   * @returns {Array} The array value
   */
  parseVariableSizeArray(elementType) {
    const arrayStart = this.offset;
    const arraySize = this.data.length - arrayStart;
    
    if (arraySize === 0) {
      return [];
    }
    
    // For OSTree formats, we know the framing offset size is 2 bytes (16-bit)
    // because the arrays are relatively small
    const offsetSize = 2;
    
    if (arraySize < offsetSize) {
      return [];
    }
    
    // Read the last offset from the end of the array
    const lastOffset = this.readFramingOffset(arraySize - offsetSize, offsetSize);
    
    if (lastOffset > arraySize) {
      // Invalid offset
      return [];
    }
    
    // Calculate the size of the offsets array
    const offsetsArraySize = arraySize - lastOffset;
    
    if (offsetsArraySize % offsetSize !== 0) {
      // Invalid offsets array size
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
        // Invalid offset, use default value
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
   * Parse a structure value - specialized for OSTree formats
   * @param {string} typeString - The structure type string
   * @returns {Array} The structure value as an array
   */
  parseStructure(typeString) {
    // Handle specific OSTree formats
    if (typeString === '(a{sv}aya(say)sstayay)') {
      return this.parseCommitStructure();
    } else if (typeString === '(a(say)a(sayay))') {
      return this.parseDirtreeStructure();
    } else {
      // Generic structure parsing
      return this.parseGenericStructure(typeString);
    }
  }

  /**
   * Parse commit structure: (a{sv}aya(say)sstayay)
   * @returns {Array} The parsed commit structure
   */
  parseCommitStructure() {
    const result = [];
    
    // a{sv} - metadata array
    result.push(this.parseArray('{sv}'));
    
    // ay - parent checksum
    result.push(this.parseArray('y'));
    
    // a(say) - related objects
    result.push(this.parseArray('(say)'));
    
    // s - subject
    result.push(this.parseString());
    
    // s - body
    result.push(this.parseString());
    
    // t - timestamp
    result.push(this.parseUint64());
    
    // ay - root tree contents
    result.push(this.parseArray('y'));
    
    // ay - root tree metadata
    result.push(this.parseArray('y'));
    
    return result;
  }

  /**
   * Parse dirtree structure: (a(say)a(sayay))
   * @returns {Array} The parsed dirtree structure
   */
  parseDirtreeStructure() {
    const result = [];
    
    // a(say) - files array
    result.push(this.parseArray('(say)'));
    
    // a(sayay) - directories array
    result.push(this.parseArray('(sayay)'));
    
    return result;
  }

  /**
   * Parse generic structure
   * @param {string} typeString - The structure type string
   * @returns {Array} The structure value as an array
   */
  parseGenericStructure(typeString) {
    const elements = this.parseStructureTypes(typeString);
    const result = [];
    
    // Calculate framing offsets
    const variableElements = elements.filter(el => this.getFixedSize(el) === -1);
    const framingOffsetSize = variableElements.length > 0 ? 
      this.getFramingOffsetSize(this.data.length - this.offset) : 0;
    
    // Read framing offsets from the end
    const offsets = [];
    if (framingOffsetSize > 0) {
      const offsetStart = this.data.length - framingOffsetSize * (variableElements.length - 1);
      for (let i = 0; i < variableElements.length - 1; i++) {
        offsets.push(this.readFramingOffset(offsetStart + i * framingOffsetSize, framingOffsetSize));
      }
    }
    
    // Parse elements
    let currentOffset = this.offset;
    let offsetIndex = 0;
    
    for (const elementType of elements) {
      const elementSize = this.getFixedSize(elementType);
      
      if (elementSize > 0) {
        // Fixed-size element
        currentOffset = this.alignUp(currentOffset, this.getAlignment(elementType));
        const savedOffset = this.offset;
        this.offset = currentOffset;
        
        try {
          result.push(this.parseType(elementType));
        } catch (error) {
          result.push(this.getDefaultValue(elementType));
        }
        
        this.offset = savedOffset;
        currentOffset += elementSize;
      } else {
        // Variable-size element
        currentOffset = this.alignUp(currentOffset, this.getAlignment(elementType));
        const elementEnd = offsetIndex < offsets.length ? 
          this.offset + offsets[offsetIndex] : this.data.length;
        
        if (currentOffset >= elementEnd) {
          result.push(this.getDefaultValue(elementType));
        } else {
          const savedOffset = this.offset;
          this.offset = currentOffset;
          
          try {
            result.push(this.parseType(elementType));
          } catch (error) {
            result.push(this.getDefaultValue(elementType));
          }
          
          this.offset = savedOffset;
        }
        
        currentOffset = elementEnd;
        offsetIndex++;
      }
    }
    
    return result;
  }

  /**
   * Parse a dictionary entry value
   * @param {string} typeString - The dictionary entry type string (e.g., "{si}")
   * @returns {Array} The dictionary entry as [key, value]
   */
  parseDictionaryEntry(typeString) {
    // Dictionary entry is just a structure with two elements
    return this.parseStructure(typeString);
  }

  /**
   * Parse structure element types from type string
   * @param {string} typeString - The structure type string
   * @returns {Array<string>} Array of element type strings
   */
  parseStructureTypes(typeString) {
    if (!typeString.startsWith('(') || !typeString.endsWith(')')) {
      throw new Error('Invalid structure type string');
    }
    
    const inner = typeString.slice(1, -1);
    if (inner.length === 0) {
      return [];
    }
    
    const elements = [];
    let depth = 0;
    let current = '';
    
    for (const char of inner) {
      if (char === '(' || char === '{') {
        depth++;
        current += char;
      } else if (char === ')' || char === '}') {
        depth--;
        current += char;
      } else if (char === 'a' && depth === 0) {
        // Array type - need to find the element type
        current += char;
        // This is simplified - in a full implementation, we'd need to parse the array element type
        if (inner.length > 1) {
          current += inner.slice(1);
          break;
        }
      } else if (depth === 0) {
        if (current.length > 0) {
          elements.push(current);
          current = '';
        }
        current += char;
      } else {
        current += char;
      }
    }
    
    if (current.length > 0) {
      elements.push(current);
    }
    
    return elements;
  }

  /**
   * Get the fixed size of a type, or -1 if variable-size
   * @param {string} typeString - The type string
   * @returns {number} The fixed size or -1
   */
  getFixedSize(typeString) {
    if (typeString.length === 0) return -1;
    
    const firstChar = typeString[0];
    switch (firstChar) {
      case 'b': return 1;
      case 'y': return 1;
      case 'n': case 'q': return 2;
      case 'i': case 'u': return 4;
      case 'x': case 't': return 8;
      case 's': case 'a': case '(': case '{': return -1;
      default: return -1;
    }
  }

  /**
   * Get the alignment requirement of a type
   * @param {string} typeString - The type string
   * @returns {number} The alignment requirement
   */
  getAlignment(typeString) {
    if (typeString.length === 0) return 1;
    
    const firstChar = typeString[0];
    switch (firstChar) {
      case 'b': case 'y': case 's': return 1;
      case 'n': case 'q': return 2;
      case 'i': case 'u': return 4;
      case 'x': case 't': return 8;
      case 'a': case '(': case '{': return 8; // Container types have max alignment
      default: return 1;
    }
  }

  /**
   * Get the size of framing offsets needed for a given container size
   * @param {number} containerSize - The size of the container
   * @returns {number} The framing offset size in bytes
   */
  getFramingOffsetSize(containerSize) {
    if (containerSize === 0) return 0;
    if (containerSize <= 255) return 1;
    if (containerSize <= 65535) return 2;
    if (containerSize <= 4294967295) return 4;
    return 8;
  }

  /**
   * Read a framing offset from the data
   * @param {number} offset - The offset to read from
   * @param {number} size - The size of the offset in bytes
   * @returns {number} The offset value
   */
  readFramingOffset(offset, size) {
    if (offset + size > this.data.length) return 0;
    
    let value = 0;
    for (let i = 0; i < size; i++) {
      value |= this.data[offset + i] << (i * 8);
    }
    return value;
  }

  /**
   * Align an offset up to the nearest multiple of alignment
   * @param {number} offset - The offset to align
   * @param {number} alignment - The alignment requirement
   * @returns {number} The aligned offset
   */
  alignUp(offset, alignment) {
    return Math.ceil(offset / alignment) * alignment;
  }

  /**
   * Get the default value for a type
   * @param {string} typeString - The type string
   * @returns {any} The default value
   */
  getDefaultValue(typeString) {
    if (typeString.length === 0) return null;
    
    const firstChar = typeString[0];
    switch (firstChar) {
      case 'b': return false;
      case 'y': return 0;
      case 'n': case 'q': case 'i': case 'u': return 0;
      case 'x': case 't': return 0n;
      case 's': return '';
      case 'a': return [];
      case '(': case '{': return [];
      default: return null;
    }
  }
}