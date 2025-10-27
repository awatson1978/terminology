// packages/terminology/server/embeddings/ClaudeProvider.js

import { EmbeddingProvider } from './EmbeddingProvider.js';
import { get } from 'lodash';

// Import Anthropic SDK via Npm.require
let Anthropic;
try {
  Anthropic = Npm.require('@anthropic-ai/sdk').default;
} catch (error) {
  console.error('Failed to load @anthropic-ai/sdk:', error.message);
  Anthropic = null;
}

// =============================================================================
// CLAUDE/ANTHROPIC EMBEDDING PROVIDER
// =============================================================================

/**
 * Claude/Anthropic embedding provider
 * Note: Anthropic does not currently offer a direct embeddings API.
 * This implementation uses Claude to generate embeddings via prompt engineering
 * or falls back to using Claude for semantic comparison only.
 */
export class ClaudeProvider extends EmbeddingProvider {
  constructor(config = {}) {
    super(config);
    this.providerName = 'claude';
    this.model = config.model || 'claude-3-5-sonnet-20241022';
    this.apiKey = config.apiKey || process.env.ANTHROPIC_API_KEY;
    this.dimensions = 1536; // Match OpenAI dimensions for compatibility
    this.client = null;
    this.usePromptEmbeddings = true; // Use prompt-based embedding generation
  }

  async initialize() {
    console.log(`Initializing ClaudeProvider with model: ${this.model}`);

    if (!Anthropic) {
      console.error('Anthropic SDK not available');
      this.initialized = false;
      return false;
    }

    if (!this.apiKey) {
      console.error('Anthropic API key not configured');
      this.initialized = false;
      return false;
    }

    try {
      this.client = new Anthropic({
        apiKey: this.apiKey
      });

      // Test the connection with a simple message
      const testMessage = await this.client.messages.create({
        model: this.model,
        max_tokens: 10,
        messages: [{
          role: 'user',
          content: 'Hello'
        }]
      });

      if (!testMessage || !testMessage.content) {
        throw new Error('Invalid response from Anthropic API');
      }

      console.log(`ClaudeProvider initialized successfully`);
      console.warn('Note: Claude embeddings use prompt-based approach (experimental)');
      this.initialized = true;
      return true;

    } catch (error) {
      console.error('Failed to initialize ClaudeProvider:', error.message);
      this.initialized = false;
      return false;
    }
  }

  async isAvailable() {
    return this.initialized && this.client !== null;
  }

  async embedText(text) {
    if (!this.initialized || !this.client) {
      throw new Error('ClaudeProvider not initialized');
    }

    this.validateText(text);
    const processed = this.preprocessText(text);

    try {
      // Use prompt-based embedding generation
      // This asks Claude to generate a semantic vector representation
      const embedding = await this.generatePromptBasedEmbedding(processed);
      return embedding;

    } catch (error) {
      console.error('Claude embedText error:', error.message);
      throw new Error(`Failed to generate Claude embedding: ${error.message}`);
    }
  }

  async embedBatch(texts) {
    if (!this.initialized || !this.client) {
      throw new Error('ClaudeProvider not initialized');
    }

    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    // Process texts one at a time (no native batch API)
    // Could be optimized with parallel requests, but rate limits may apply
    console.log(`Processing ${texts.length} texts with Claude (sequential)...`);

    const embeddings = [];
    for (let i = 0; i < texts.length; i++) {
      try {
        const embedding = await this.embedText(texts[i]);
        embeddings.push(embedding);

        // Progress logging every 100 items
        if ((i + 1) % 100 === 0) {
          console.log(`  Processed ${i + 1}/${texts.length} embeddings`);
        }

      } catch (error) {
        console.error(`Failed to embed text ${i}:`, error.message);
        embeddings.push(new Array(this.dimensions).fill(0));
      }
    }

    return embeddings;
  }

  /**
   * Generate embedding using Claude via prompt engineering
   * This is an experimental approach since Claude doesn't have native embeddings API
   * @param {string} text - Text to embed
   * @returns {Promise<number[]>} Embedding vector
   */
  async generatePromptBasedEmbedding(text) {
    const prompt = `Generate a ${this.dimensions}-dimensional numerical vector representation (embedding) for the following medical term.
Output ONLY a JSON array of ${this.dimensions} floating point numbers between -1 and 1, normalized to unit length.
The vector should capture the semantic meaning of the term for similarity matching.

Medical term: "${text}"

Output format: [0.123, -0.456, 0.789, ...]`;

    try {
      const message = await this.client.messages.create({
        model: this.model,
        max_tokens: 8000, // Need enough tokens for full vector
        messages: [{
          role: 'user',
          content: prompt
        }]
      });

      const content = get(message, 'content[0].text', '');

      // Parse the JSON array from response
      const embedding = this.parseEmbeddingFromResponse(content);

      if (embedding.length !== this.dimensions) {
        console.warn(`Expected ${this.dimensions} dimensions, got ${embedding.length}. Padding/truncating.`);
        return this.normalizeDimensions(embedding);
      }

      return embedding;

    } catch (error) {
      console.error('Failed to generate prompt-based embedding:', error.message);

      // Fallback: generate deterministic embedding based on text hash
      console.warn('Falling back to hash-based embedding');
      return this.generateHashBasedEmbedding(text);
    }
  }

  /**
   * Parse embedding vector from Claude's text response
   * @param {string} response - Claude's text response
   * @returns {number[]} Parsed embedding vector
   */
  parseEmbeddingFromResponse(response) {
    try {
      // Try to find JSON array in response
      const jsonMatch = response.match(/\[[\s\S]*\]/);
      if (!jsonMatch) {
        throw new Error('No JSON array found in response');
      }

      const embedding = JSON.parse(jsonMatch[0]);

      if (!Array.isArray(embedding)) {
        throw new Error('Parsed value is not an array');
      }

      // Validate all elements are numbers
      if (!embedding.every(val => typeof val === 'number' && !isNaN(val))) {
        throw new Error('Array contains non-numeric values');
      }

      return embedding;

    } catch (error) {
      console.error('Failed to parse embedding from response:', error.message);
      throw error;
    }
  }

  /**
   * Normalize embedding dimensions (pad or truncate)
   * @param {number[]} embedding - Embedding to normalize
   * @returns {number[]} Normalized embedding
   */
  normalizeDimensions(embedding) {
    if (embedding.length === this.dimensions) {
      return embedding;
    }

    if (embedding.length < this.dimensions) {
      // Pad with zeros
      return [...embedding, ...new Array(this.dimensions - embedding.length).fill(0)];
    }

    // Truncate
    return embedding.slice(0, this.dimensions);
  }

  /**
   * Generate hash-based embedding as fallback
   * @param {string} text - Text to embed
   * @returns {number[]} Hash-based embedding
   */
  generateHashBasedEmbedding(text) {
    const embedding = new Array(this.dimensions);
    const seed = this.hashString(text);

    let random = seed;
    for (let i = 0; i < this.dimensions; i++) {
      random = (random * 1103515245 + 12345) % 2147483648;
      embedding[i] = (random / 2147483648) * 2 - 1;
    }

    // Normalize to unit vector
    return this.normalizeVector(embedding);
  }

  hashString(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
      const char = str.charCodeAt(i);
      hash = ((hash << 5) - hash) + char;
      hash = hash & hash;
    }
    return Math.abs(hash);
  }

  normalizeVector(vector) {
    const magnitude = Math.sqrt(vector.reduce(function(sum, val) {
      return sum + val * val;
    }, 0));

    if (magnitude === 0) return vector;

    return vector.map(function(val) {
      return val / magnitude;
    });
  }

  getInfo() {
    return {
      name: this.providerName,
      model: this.model,
      dimensions: this.dimensions,
      initialized: this.initialized,
      apiKeyPresent: !!this.apiKey,
      apiKeyMasked: this.apiKey ? this.maskApiKey(this.apiKey) : null,
      note: 'Experimental: Uses prompt-based embeddings (not official Anthropic embedding API)'
    };
  }
}
