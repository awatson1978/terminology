// packages/terminology/server/embeddings/OpenAIProvider.js

import { EmbeddingProvider } from './EmbeddingProvider.js';
import { get } from 'lodash';

// Import OpenAI embeddings via Npm.require
let OpenAIEmbeddings;
try {
  OpenAIEmbeddings = Npm.require('@langchain/openai').OpenAIEmbeddings;
} catch (error) {
  console.error('Failed to load @langchain/openai:', error.message);
  OpenAIEmbeddings = null;
}

// =============================================================================
// OPENAI EMBEDDING PROVIDER
// =============================================================================

/**
 * OpenAI embedding provider using text-embedding-3-small or text-embedding-3-large
 */
export class OpenAIProvider extends EmbeddingProvider {
  constructor(config = {}) {
    super(config);
    this.providerName = 'openai';
    this.model = config.model || 'text-embedding-3-small';
    this.apiKey = config.apiKey || process.env.OPENAI_API_KEY;

    // Set dimensions based on model
    if (this.model === 'text-embedding-3-large') {
      this.dimensions = 3072;
    } else if (this.model === 'text-embedding-3-small') {
      this.dimensions = 1536;
    } else {
      this.dimensions = 1536; // Default
    }

    this.client = null;
  }

  async initialize() {
    console.log(`Initializing OpenAIProvider with model: ${this.model}`);

    if (!OpenAIEmbeddings) {
      console.error('OpenAI embeddings library not available');
      this.initialized = false;
      return false;
    }

    if (!this.apiKey) {
      console.error('OpenAI API key not configured');
      this.initialized = false;
      return false;
    }

    try {
      this.client = new OpenAIEmbeddings({
        openAIApiKey: this.apiKey,
        modelName: this.model,
        batchSize: 100, // Batch size for embeddings
        stripNewLines: true
      });

      // Test the connection with a simple embedding
      const testEmbedding = await this.client.embedQuery('test');
      if (!testEmbedding || testEmbedding.length !== this.dimensions) {
        throw new Error(`Expected ${this.dimensions} dimensions, got ${testEmbedding.length}`);
      }

      console.log(`OpenAIProvider initialized successfully (${this.dimensions} dimensions)`);
      this.initialized = true;
      return true;

    } catch (error) {
      console.error('Failed to initialize OpenAIProvider:', error.message);
      this.initialized = false;
      return false;
    }
  }

  async isAvailable() {
    return this.initialized && this.client !== null;
  }

  async embedText(text) {
    if (!this.initialized || !this.client) {
      throw new Error('OpenAIProvider not initialized');
    }

    this.validateText(text);
    const processed = this.preprocessText(text);

    try {
      const embedding = await this.client.embedQuery(processed);
      return embedding;

    } catch (error) {
      console.error('OpenAI embedText error:', error.message);
      throw new Error(`Failed to generate OpenAI embedding: ${error.message}`);
    }
  }

  async embedBatch(texts) {
    if (!this.initialized || !this.client) {
      throw new Error('OpenAIProvider not initialized');
    }

    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    try {
      // Preprocess all texts
      const processed = texts.map(function(text) {
        return this.preprocessText(text);
      }.bind(this));

      // Use OpenAI's batch embedding
      const embeddings = await this.client.embedDocuments(processed);
      return embeddings;

    } catch (error) {
      console.error('OpenAI embedBatch error:', error.message);

      // Fallback to individual embeddings
      console.warn('Falling back to individual embeddings...');
      return await super.embedBatch(texts);
    }
  }

  getInfo() {
    return {
      name: this.providerName,
      model: this.model,
      dimensions: this.dimensions,
      initialized: this.initialized,
      apiKeyPresent: !!this.apiKey,
      apiKeyMasked: this.apiKey ? this.maskApiKey(this.apiKey) : null
    };
  }
}
