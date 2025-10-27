// packages/terminology/server/embeddings/EmbeddingProvider.js

import { Meteor } from 'meteor/meteor';

// =============================================================================
// EMBEDDING PROVIDER BASE CLASS
// =============================================================================

/**
 * Abstract base class for embedding providers
 * All embedding providers must implement this interface
 */
export class EmbeddingProvider {
  constructor(config = {}) {
    this.config = config;
    this.providerName = 'base';
    this.dimensions = 1536; // Default OpenAI dimensions
    this.initialized = false;
  }

  /**
   * Initialize the provider (load models, validate credentials, etc.)
   * @returns {Promise<boolean>} true if initialization successful
   */
  async initialize() {
    throw new Error('EmbeddingProvider.initialize() must be implemented by subclass');
  }

  /**
   * Check if the provider is available and configured
   * @returns {Promise<boolean>} true if provider can be used
   */
  async isAvailable() {
    throw new Error('EmbeddingProvider.isAvailable() must be implemented by subclass');
  }

  /**
   * Generate embedding for a single text string
   * @param {string} text - The text to embed
   * @returns {Promise<number[]>} Embedding vector
   */
  async embedText(text) {
    throw new Error('EmbeddingProvider.embedText() must be implemented by subclass');
  }

  /**
   * Generate embeddings for multiple text strings (batch processing)
   * @param {string[]} texts - Array of texts to embed
   * @returns {Promise<number[][]>} Array of embedding vectors
   */
  async embedBatch(texts) {
    // Default implementation: embed texts one at a time
    // Subclasses should override with optimized batch processing
    const embeddings = [];

    for (const text of texts) {
      try {
        const embedding = await this.embedText(text);
        embeddings.push(embedding);
      } catch (error) {
        console.error(`Failed to embed text: ${text.substring(0, 50)}...`, error.message);
        // Return zero vector on error
        embeddings.push(new Array(this.dimensions).fill(0));
      }
    }

    return embeddings;
  }

  /**
   * Get the dimensionality of embeddings produced by this provider
   * @returns {number} Number of dimensions
   */
  getDimensions() {
    return this.dimensions;
  }

  /**
   * Get the provider name
   * @returns {string} Provider name
   */
  getProviderName() {
    return this.providerName;
  }

  /**
   * Get provider metadata/info
   * @returns {Object} Provider information
   */
  getInfo() {
    return {
      name: this.providerName,
      dimensions: this.dimensions,
      initialized: this.initialized,
      config: this.getSafeConfig()
    };
  }

  /**
   * Get config without sensitive information (for logging/debugging)
   * @returns {Object} Sanitized config
   */
  getSafeConfig() {
    const safeConfig = { ...this.config };

    // Remove sensitive fields
    delete safeConfig.apiKey;
    delete safeConfig.apiSecret;
    delete safeConfig.token;

    // Mask API keys if present
    if (this.config.apiKey) {
      safeConfig.apiKeyPresent = true;
      safeConfig.apiKeyMasked = this.maskApiKey(this.config.apiKey);
    }

    return safeConfig;
  }

  /**
   * Mask API key for safe display
   * @param {string} apiKey - API key to mask
   * @returns {string} Masked API key
   */
  maskApiKey(apiKey) {
    if (!apiKey || apiKey.length < 8) return '***';

    return apiKey.substring(0, 4) + '...' + apiKey.substring(apiKey.length - 4);
  }

  /**
   * Validate text input
   * @param {string} text - Text to validate
   * @throws {Error} If text is invalid
   */
  validateText(text) {
    if (!text || typeof text !== 'string') {
      throw new Error('Text must be a non-empty string');
    }

    if (text.trim().length === 0) {
      throw new Error('Text cannot be empty or whitespace only');
    }

    // Check for reasonable length (most embedding models have token limits)
    const maxLength = 8000; // Conservative limit
    if (text.length > maxLength) {
      throw new Error(`Text exceeds maximum length of ${maxLength} characters`);
    }
  }

  /**
   * Preprocess text before embedding (optional)
   * @param {string} text - Text to preprocess
   * @returns {string} Preprocessed text
   */
  preprocessText(text) {
    if (!text) return '';

    // Trim whitespace
    let processed = text.trim();

    // Normalize whitespace (replace multiple spaces with single space)
    processed = processed.replace(/\s+/g, ' ');

    return processed;
  }

  /**
   * Calculate cosine similarity between two embedding vectors
   * @param {number[]} a - First embedding vector
   * @param {number[]} b - Second embedding vector
   * @returns {number} Cosine similarity (0-1)
   */
  cosineSimilarity(a, b) {
    if (a.length !== b.length) {
      throw new Error('Vectors must have same length for cosine similarity');
    }

    let dotProduct = 0;
    let normA = 0;
    let normB = 0;

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i];
      normA += a[i] * a[i];
      normB += b[i] * b[i];
    }

    normA = Math.sqrt(normA);
    normB = Math.sqrt(normB);

    if (normA === 0 || normB === 0) return 0;

    return dotProduct / (normA * normB);
  }
}

// =============================================================================
// PROVIDER FACTORY
// =============================================================================

/**
 * Create an embedding provider instance based on configuration
 * @param {string} providerName - Name of provider (openai, claude, ollama, fake)
 * @param {Object} config - Provider-specific configuration
 * @returns {Promise<EmbeddingProvider>} Initialized provider instance
 */
export async function createEmbeddingProvider(providerName, config = {}) {
  console.log(`Creating embedding provider: ${providerName}`);

  let Provider;

  switch (providerName.toLowerCase()) {
    case 'fake':
      Provider = (await import('./FakeProvider.js')).FakeProvider;
      break;
    case 'openai':
      Provider = (await import('./OpenAIProvider.js')).OpenAIProvider;
      break;
    case 'claude':
    case 'anthropic':
      Provider = (await import('./ClaudeProvider.js')).ClaudeProvider;
      break;
    case 'ollama':
      Provider = (await import('./OllamaProvider.js')).OllamaProvider;
      break;
    default:
      throw new Error(`Unknown embedding provider: ${providerName}`);
  }

  const provider = new Provider(config);
  await provider.initialize();

  return provider;
}
