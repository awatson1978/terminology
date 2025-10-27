// packages/terminology/server/embeddings/FakeProvider.js

import { EmbeddingProvider } from './EmbeddingProvider.js';

// =============================================================================
// FAKE EMBEDDING PROVIDER
// =============================================================================

/**
 * Fake embedding provider for testing and development
 * Generates deterministic or random embeddings without external API calls
 */
export class FakeProvider extends EmbeddingProvider {
  constructor(config = {}) {
    super(config);
    this.providerName = 'fake';
    this.dimensions = config.dimensions || 1536;
    this.useDeterministic = config.deterministic !== false; // Default to deterministic
  }

  async initialize() {
    console.log('Initializing FakeProvider...');
    this.initialized = true;
    return true;
  }

  async isAvailable() {
    return true; // Always available
  }

  async embedText(text) {
    this.validateText(text);

    if (this.useDeterministic) {
      return this.generateDeterministicEmbedding(text);
    } else {
      return this.generateRandomEmbedding();
    }
  }

  async embedBatch(texts) {
    const embeddings = [];

    for (const text of texts) {
      try {
        const embedding = await this.embedText(text);
        embeddings.push(embedding);
      } catch (error) {
        console.error(`Failed to embed text: ${text.substring(0, 50)}...`, error.message);
        embeddings.push(this.generateZeroEmbedding());
      }
    }

    return embeddings;
  }

  /**
   * Generate deterministic embedding based on text content
   * Uses simple hash function to create reproducible embeddings
   * @param {string} text - Text to embed
   * @returns {number[]} Embedding vector
   */
  generateDeterministicEmbedding(text) {
    const embedding = new Array(this.dimensions);
    const seed = this.hashString(text);

    // Use simple linear congruential generator for deterministic randomness
    let random = seed;
    for (let i = 0; i < this.dimensions; i++) {
      random = (random * 1103515245 + 12345) % 2147483648;
      embedding[i] = (random / 2147483648) * 2 - 1; // Normalize to [-1, 1]
    }

    // Normalize to unit vector
    return this.normalizeVector(embedding);
  }

  /**
   * Generate random embedding
   * @returns {number[]} Embedding vector
   */
  generateRandomEmbedding() {
    const embedding = new Array(this.dimensions);

    for (let i = 0; i < this.dimensions; i++) {
      embedding[i] = Math.random() * 2 - 1; // Random values in [-1, 1]
    }

    return this.normalizeVector(embedding);
  }

  /**
   * Generate zero embedding (fallback for errors)
   * @returns {number[]} Zero vector
   */
  generateZeroEmbedding() {
    return new Array(this.dimensions).fill(0);
  }

  /**
   * Simple hash function for string to number
   * @param {string} str - String to hash
   * @returns {number} Hash value
   */
  hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash; // Convert to 32bit integer
    }
    return Math.abs(hash);
  }

  /**
   * Normalize vector to unit length
   * @param {number[]} vector - Vector to normalize
   * @returns {number[]} Normalized vector
   */
  normalizeVector(vector) {
    const magnitude = Math.sqrt(vector.reduce(function(sum, val) {
      return sum + val * val;
    }, 0));

    if (magnitude === 0) {
      return vector; // Return as-is if zero vector
    }

    return vector.map(function(val) {
      return val / magnitude;
    });
  }

  getInfo() {
    return {
      name: this.providerName,
      dimensions: this.dimensions,
      initialized: this.initialized,
      deterministic: this.useDeterministic,
      note: 'Fake embeddings for testing - not suitable for production'
    };
  }
}
