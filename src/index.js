/**
 * js-ostree-reader
 * 
 * Read-only Javascript library for OSTree repositories
 * 
 * This library provides functions to parse OSTree commit and dirtree files
 * from binary GVariant format, allowing you to browse filesystem trees
 * without downloading entire images.
 */

export { OSTreeSimpleParser } from './ostree-simple-parser.js';
export { OSTreeReader } from './ostree-reader.js';

// Convenience functions for common use cases
export class OSTreeBrowser {
  constructor() {
    this.reader = new OSTreeReader();
  }

  /**
   * Browse a commit by fetching and parsing it
   * @param {string} commitUrl - URL to the .commit file
   * @returns {Promise<Object>} Commit information with root tree reference
   */
  async browseCommit(commitUrl) {
    const commit = await this.reader.fetchAndParseCommit(commitUrl);
    
    return {
      ...commit,
      rootTreeUrl: this.buildObjectUrl(commitUrl, commit.rootTreeContents, 'dirtree')
    };
  }

  /**
   * Browse a directory tree by fetching and parsing it
   * @param {string} dirtreeUrl - URL to the .dirtree file
   * @returns {Promise<Object>} Directory contents with file and subdirectory references
   */
  async browseDirectory(dirtreeUrl) {
    const dirtree = await this.reader.fetchAndParseDirtree(dirtreeUrl);
    
    // Add URLs for files and subdirectories
    const filesWithUrls = dirtree.files.map(file => ({
      ...file,
      fileUrl: this.buildObjectUrl(dirtreeUrl, file.checksum, 'file')
    }));
    
    const directoriesWithUrls = dirtree.directories.map(dir => ({
      ...dir,
      dirtreeUrl: this.buildObjectUrl(dirtreeUrl, dir.treeChecksum, 'dirtree'),
      dirmetaUrl: this.buildObjectUrl(dirtreeUrl, dir.metaChecksum, 'dirmeta')
    }));
    
    return {
      files: filesWithUrls,
      directories: directoriesWithUrls
    };
  }

  /**
   * Build an object URL from a base URL and checksum
   * @param {string} baseUrl - Base URL (e.g., to a .commit file)
   * @param {string} checksum - The object checksum
   * @param {string} extension - The object extension (e.g., 'dirtree', 'file', 'dirmeta')
   * @returns {string} The constructed object URL
   */
  buildObjectUrl(baseUrl, checksum, extension) {
    // Extract the base repository URL
    const url = new URL(baseUrl);
    const pathParts = url.pathname.split('/');
    
    // Find the 'objects' directory
    const objectsIndex = pathParts.findIndex(part => part === 'objects');
    if (objectsIndex === -1) {
      throw new Error('Invalid OSTree repository URL - no objects directory found');
    }
    
    // Build the object path: objects/XX/checksum.extension
    const objectPath = `objects/${checksum.substring(0, 2)}/${checksum}.${extension}`;
    
    // Replace the path after 'objects'
    const newPathParts = pathParts.slice(0, objectsIndex + 1);
    newPathParts.push(objectPath);
    
    url.pathname = newPathParts.join('/');
    return url.toString();
  }

  /**
   * Recursively browse a directory tree
   * @param {string} dirtreeUrl - URL to the .dirtree file
   * @param {number} maxDepth - Maximum depth to traverse (default: 3)
   * @returns {Promise<Object>} Complete directory tree structure
   */
  async browseDirectoryTree(dirtreeUrl, maxDepth = 3) {
    const browseRecursive = async (url, currentDepth = 0) => {
      if (currentDepth >= maxDepth) {
        return { files: [], directories: [], _truncated: true };
      }
      
      const directory = await this.browseDirectory(url);
      
      // Recursively browse subdirectories
      const subdirectories = await Promise.all(
        directory.directories.map(async (dir) => ({
          ...dir,
          contents: await browseRecursive(dir.dirtreeUrl, currentDepth + 1)
        }))
      );
      
      return {
        files: directory.files,
        directories: subdirectories
      };
    };
    
    return browseRecursive(dirtreeUrl);
  }
}

// Export the main browser class as default
export default OSTreeBrowser;
