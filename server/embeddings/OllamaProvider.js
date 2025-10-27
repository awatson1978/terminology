// packages/terminology/server/embeddings/OllamaProvider.js

import { EmbeddingProvider } from './EmbeddingProvider.js';
import { get } from 'lodash';
import { fetch } from 'meteor/fetch';

// =============================================================================
// OLLAMA EMBEDDING PROVIDER
// =============================================================================

/**
 * Ollama embedding provider for local/offline embeddings
 * Supports models like nomic-embed-text, all-minilm, mxbai-embed-large
 */
export class OllamaProvider extends EmbeddingProvider {
  constructor(config = {}) {
    super(config);
    this.providerName = 'ollama';
    this.baseUrl = config.baseUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
    this.model = config.model || process.env.OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text';

    // Dimensions vary by model
    this.dimensionsMap = {
      'nomic-embed-text': 768,
      'all-minilm': 384,
      'mxbai-embed-large': 1024
    };

    this.dimensions = this.dimensionsMap[this.model] || 768; // Default
  }

  async initialize() {
    console.log(`Initializing OllamaProvider with model: ${this.model}`);
    console.log(`Ollama base URL: ${this.baseUrl}`);

    try {
      // Check if Ollama server is running
      const isRunning = await this.checkOllamaRunning();
      if (!isRunning) {
        console.error('Ollama server is not running or not accessible');
        this.initialized = false;
        return false;
      }

      // Check if model is available
      const hasModel = await this.checkModelAvailable();
      if (!hasModel) {
        console.error(`Model ${this.model} not found. Run: ollama pull ${this.model}`);
        this.initialized = false;
        return false;
      }

      // Test embedding generation
      const testEmbedding = await this.embedText('test');
      if (!testEmbedding || testEmbedding.length === 0) {
        throw new Error('Failed to generate test embedding');
      }

      // Update dimensions based on actual response
      this.dimensions = testEmbedding.length;

      console.log(`OllamaProvider initialized successfully (${this.dimensions} dimensions)`);
      this.initialized = true;
      return true;

    } catch (error) {
      console.error('Failed to initialize OllamaProvider:', error.message);
      this.initialized = false;
      return false;
    }
  }

  async isAvailable() {
    if (!this.initialized) return false;

    try {
      return await this.checkOllamaRunning();
    } catch (error) {
      console.error('Error checking Ollama availability:', error.message);
      return false;
    }
  }

  async checkOllamaRunning() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });

      return response.ok;

    } catch (error) {
      console.error('Ollama health check failed:', error.message);
      return false;
    }
  }

  async checkModelAvailable() {
    try {
      const response = await fetch(`${this.baseUrl}/api/tags`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' }
      });

      if (!response.ok) return false;

      const data = await response.json();
      const models = get(data, 'models', []);

      // Check if our model is in the list
      return models.some(function(m) {
        return get(m, 'name', '').includes(this.model);
      }.bind(this));

    } catch (error) {
      console.error('Failed to check Ollama models:', error.message);
      return false;
    }
  }

  async embedText(text) {
    if (!this.initialized) {
      throw new Error('OllamaProvider not initialized');
    }

    this.validateText(text);
    const processed = this.preprocessText(text);

    try {
      const response = await fetch(`${this.baseUrl}/api/embeddings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: this.model,
          prompt: processed
        })
      });

      if (!response.ok) {
        throw new Error(`Ollama API returned ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();
      const embedding = get(data, 'embedding');

      if (!embedding || !Array.isArray(embedding)) {
        throw new Error('Invalid embedding response from Ollama');
      }

      return embedding;

    } catch (error) {
      console.error('Ollama embedText error:', error.message);
      throw new Error(`Failed to generate Ollama embedding: ${error.message}`);
    }
  }

  async embedBatch(texts) {
    if (!this.initialized) {
      throw new Error('OllamaProvider not initialized');
    }

    if (!Array.isArray(texts) || texts.length === 0) {
      return [];
    }

    // Ollama doesn't have batch API, process sequentially
    console.log(`Processing ${texts.length} texts with Ollama (sequential)...`);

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

      // Small delay to avoid overwhelming local Ollama instance
      if (i > 0 && i % 50 === 0) {
        await this.sleep(100); // 100ms delay every 50 requests
      }
    }

    return embeddings;
  }

  sleep(ms) {
    return new Promise(function(resolve) {
      setTimeout(resolve, ms);
    });
  }

  getInfo() {
    return {
      name: this.providerName,
      model: this.model,
      dimensions: this.dimensions,
      initialized: this.initialized,
      baseUrl: this.baseUrl,
      note: 'Local Ollama server - no API key required'
    };
  }
}
