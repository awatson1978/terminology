// packages/terminology/server/SnomedVectorSearch.js

import { Meteor } from 'meteor/meteor';
import { SnomedConcepts } from '../lib/collections.js';
import { TerminologyUtilities } from '../lib/utilities.js';
import { createEmbeddingProvider } from './embeddings/EmbeddingProvider.js';
import { get } from 'lodash';
import fs from 'fs';
import path from 'path';

// Import HNSWLib via Npm.require
let HNSWLib, Document;
try {
  HNSWLib = Npm.require('hnswlib-node').HierarchicalNSW;
  Document = class {
    constructor(config) {
      this.pageContent = config.pageContent;
      this.metadata = config.metadata || {};
    }
  };
} catch (error) {
  console.error('Failed to load hnswlib-node:', error.message);
  HNSWLib = null;
}

// =============================================================================
// SNOMED VECTOR SEARCH
// =============================================================================

export const SnomedVectorSearch = {
  embeddingProvider: null,
  vectorIndex: null,
  indexMetadata: [],
  initialized: false,

  /**
   * Initialize vector search with embedding provider
   * @param {Object} config - Configuration options
   * @returns {Promise<boolean>} Success status
   */
  initialize: async function(config = {}) {
    console.log('SnomedVectorSearch: Initializing...');

    if (!HNSWLib) {
      console.error('HNSWLib not available');
      return false;
    }

    try {
      // Select and initialize embedding provider
      this.embeddingProvider = await this.selectEmbeddingProvider(config);

      if (!this.embeddingProvider || !this.embeddingProvider.initialized) {
        throw new Error('Failed to initialize embedding provider');
      }

      console.log(`Using embedding provider: ${this.embeddingProvider.getProviderName()}`);
      console.log(`Dimensions: ${this.embeddingProvider.getDimensions()}`);

      // Load or build vector index
      const indexLoaded = await this.loadOrBuildIndex();

      if (!indexLoaded) {
        console.warn('Vector index not available - will build on first search');
      }

      this.initialized = true;
      return true;

    } catch (error) {
      console.error('Failed to initialize SnomedVectorSearch:', error.message);
      this.initialized = false;
      return false;
    }
  },

  /**
   * Select appropriate embedding provider based on config and availability
   * @param {Object} config - Configuration
   * @returns {Promise<EmbeddingProvider>} Initialized provider
   */
  selectEmbeddingProvider: async function(config) {
    const preferredProvider = get(config, 'embeddingProvider', 'auto');

    console.log(`Preferred embedding provider: ${preferredProvider}`);

    // If specific provider requested, try that first
    if (preferredProvider !== 'auto') {
      try {
        const providerConfig = TerminologyUtilities.getProviderConfig(preferredProvider);
        const provider = await createEmbeddingProvider(preferredProvider, providerConfig);

        if (await provider.isAvailable()) {
          console.log(`Using requested provider: ${preferredProvider}`);
          return provider;
        } else {
          console.warn(`Requested provider ${preferredProvider} not available, falling back...`);
        }
      } catch (error) {
        console.error(`Failed to initialize ${preferredProvider}:`, error.message);
      }
    }

    // Auto-detect providers in priority order
    const providers = ['openai', 'ollama', 'claude', 'fake'];

    for (const providerName of providers) {
      try {
        const providerConfig = TerminologyUtilities.getProviderConfig(providerName);
        const provider = await createEmbeddingProvider(providerName, providerConfig);

        if (await provider.isAvailable()) {
          console.log(`Auto-selected provider: ${providerName}`);
          return provider;
        }
      } catch (error) {
        console.error(`Provider ${providerName} not available:`, error.message);
      }
    }

    // Ultimate fallback: fake provider
    console.warn('All providers failed, using fake embeddings');
    return await createEmbeddingProvider('fake', {});
  },

  /**
   * Load existing vector index or build new one
   * @returns {Promise<boolean>} Success status
   */
  loadOrBuildIndex: async function() {
    const indexPath = this.getIndexPath();

    // Try to load existing index
    if (fs.existsSync(indexPath)) {
      try {
        console.log(`Loading vector index from ${indexPath}...`);
        await this.loadIndex(indexPath);
        console.log(`Loaded vector index with ${this.indexMetadata.length} concepts`);
        return true;
      } catch (error) {
        console.error('Failed to load index, will rebuild:', error.message);
      }
    }

    console.log('No existing index found');
    return false;
  },

  /**
   * Build vector index from MongoDB
   * @returns {Promise<Object>} Build statistics
   */
  buildIndex: async function() {
    console.log('Building vector index from MongoDB...');

    if (!this.embeddingProvider) {
      throw new Error('Embedding provider not initialized');
    }

    const startTime = Date.now();

    // Fetch all SNOMED concepts
    const concepts = await SnomedConcepts.find({}).fetchAsync();

    if (concepts.length === 0) {
      throw new Error('No SNOMED concepts found in database. Load CSV first.');
    }

    console.log(`Processing ${concepts.length} concepts...`);

    // Create HNSWLib index
    const dimensions = this.embeddingProvider.getDimensions();
    this.vectorIndex = new HNSWLib('cosine', dimensions);

    // Initialize index with appropriate size
    this.vectorIndex.initIndex(concepts.length);

    // Generate embeddings in batches
    const batchSize = 100;
    const batches = [];
    for (let i = 0; i < concepts.length; i += batchSize) {
      batches.push(concepts.slice(i, i + batchSize));
    }

    let processedCount = 0;

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex++) {
      const batch = batches[batchIndex];

      try {
        // Extract texts for embedding
        const texts = batch.map(function(c) {
          return c.term;
        });

        // Generate embeddings
        const embeddings = await this.embeddingProvider.embedBatch(texts);

        // Add to index
        for (let i = 0; i < batch.length; i++) {
          const concept = batch[i];
          const embedding = embeddings[i];

          const itemIndex = processedCount + i;
          this.vectorIndex.addPoint(embedding, itemIndex);

          // Store metadata for retrieval
          this.indexMetadata[itemIndex] = {
            conceptId: concept.conceptId,
            term: concept.term,
            _id: concept._id
          };
        }

        processedCount += batch.length;

        // Progress logging
        const progress = ((processedCount / concepts.length) * 100).toFixed(1);
        const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
        const rate = Math.round(processedCount / elapsed);

        console.log(`  Progress: ${processedCount}/${concepts.length} (${progress}%) - ${rate}/sec`);

      } catch (error) {
        console.error(`Error processing batch ${batchIndex}:`, error.message);
        // Continue with next batch
      }
    }

    // Save index to disk
    await this.saveIndex();

    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    const rate = Math.round(processedCount / elapsedTime);

    console.log(`Vector index built successfully!`);
    console.log(`  Concepts indexed: ${processedCount}`);
    console.log(`  Time: ${elapsedTime}s (${rate}/sec)`);
    console.log(`  Provider: ${this.embeddingProvider.getProviderName()}`);

    return {
      success: true,
      conceptsIndexed: processedCount,
      elapsedSeconds: parseFloat(elapsedTime),
      conceptsPerSecond: rate,
      provider: this.embeddingProvider.getProviderName()
    };
  },

  /**
   * Search for SNOMED concepts using vector similarity
   * @param {string} query - Search query
   * @param {number} limit - Max results
   * @param {number} threshold - Similarity threshold (0-1)
   * @returns {Promise<Array>} Search results
   */
  searchSemantic: async function(query, limit = 10, threshold = 0.7) {
    if (!this.initialized || !this.embeddingProvider) {
      throw new Error('Vector search not initialized');
    }

    // Build index if not exists
    if (!this.vectorIndex || this.indexMetadata.length === 0) {
      console.log('Index not built, building now...');
      await this.buildIndex();
    }

    // Generate query embedding
    const queryEmbedding = await this.embeddingProvider.embedText(query);

    // Search index
    const { neighbors, distances } = this.vectorIndex.searchKnn(queryEmbedding, limit);

    // Convert to results with metadata
    const results = [];

    for (let i = 0; i < neighbors.length; i++) {
      const index = neighbors[i];
      const distance = distances[i];

      // Convert distance to similarity (cosine distance: 0 = identical, 2 = opposite)
      const similarity = 1 - (distance / 2);

      // Apply threshold
      if (similarity < threshold) continue;

      const metadata = this.indexMetadata[index];
      if (!metadata) continue;

      results.push({
        conceptId: metadata.conceptId,
        term: metadata.term,
        score: similarity,
        distance: distance
      });
    }

    return results;
  },

  /**
   * Search for exact concept ID match
   * @param {string} conceptId - SNOMED concept ID
   * @returns {Promise<Object|null>} Matching concept
   */
  searchExact: async function(conceptId) {
    const concept = await SnomedConcepts.findOneAsync({ conceptId: String(conceptId) });

    if (!concept) return null;

    return {
      conceptId: concept.conceptId,
      term: concept.term,
      score: 1.0 // Exact match
    };
  },

  /**
   * Fuzzy text search on term field
   * @param {string} term - Search term
   * @param {number} limit - Max results
   * @returns {Promise<Array>} Search results
   */
  searchFuzzy: async function(term, limit = 10) {
    const regex = new RegExp(term, 'i'); // Case-insensitive

    const concepts = await SnomedConcepts.find({
      term: regex
    }, {
      limit: limit,
      sort: { term: 1 }
    }).fetchAsync();

    return concepts.map(function(c) {
      return {
        conceptId: c.conceptId,
        term: c.term,
        score: 0.8 // Fuzzy match score
      };
    });
  },

  /**
   * Get vector index path
   * @returns {string} Path to index directory
   */
  getIndexPath: function() {
    const baseDir = process.env.VECTOR_STORE_PATH ||
      path.join(process.cwd(), '.meteor', 'local', 'vector-stores');

    const indexDir = path.join(baseDir, 'snomed');

    if (!fs.existsSync(indexDir)) {
      fs.mkdirSync(indexDir, { recursive: true });
    }

    return path.join(indexDir, 'index.dat');
  },

  /**
   * Save index to disk
   */
  saveIndex: async function() {
    const indexPath = this.getIndexPath();
    const metadataPath = indexPath.replace('.dat', '_metadata.json');

    try {
      // Save HNSWLib index
      this.vectorIndex.writeIndexSync(indexPath);

      // Save metadata
      fs.writeFileSync(metadataPath, JSON.stringify({
        metadata: this.indexMetadata,
        provider: this.embeddingProvider.getProviderName(),
        dimensions: this.embeddingProvider.getDimensions(),
        savedAt: new Date().toISOString()
      }));

      console.log(`Index saved to ${indexPath}`);

    } catch (error) {
      console.error('Failed to save index:', error.message);
      throw error;
    }
  },

  /**
   * Load index from disk
   * @param {string} indexPath - Path to index file
   */
  loadIndex: async function(indexPath) {
    const metadataPath = indexPath.replace('.dat', '_metadata.json');

    if (!fs.existsSync(indexPath) || !fs.existsSync(metadataPath)) {
      throw new Error('Index files not found');
    }

    // Load metadata
    const metadataJson = fs.readFileSync(metadataPath, 'utf8');
    const savedData = JSON.parse(metadataJson);

    this.indexMetadata = savedData.metadata;

    // Check dimensions match
    const savedDimensions = savedData.dimensions;
    const currentDimensions = this.embeddingProvider.getDimensions();

    if (savedDimensions !== currentDimensions) {
      throw new Error(`Dimension mismatch: saved=${savedDimensions}, current=${currentDimensions}`);
    }

    // Load HNSWLib index
    this.vectorIndex = new HNSWLib('cosine', currentDimensions);
    this.vectorIndex.readIndexSync(indexPath);

    console.log(`Loaded index: ${this.indexMetadata.length} concepts`);
    console.log(`Provider: ${savedData.provider} (saved), ${this.embeddingProvider.getProviderName()} (current)`);
  },

  /**
   * Get search statistics
   * @returns {Object} Statistics
   */
  getStats: function() {
    return {
      initialized: this.initialized,
      provider: this.embeddingProvider ? this.embeddingProvider.getInfo() : null,
      indexSize: this.indexMetadata.length,
      indexPath: this.getIndexPath()
    };
  }
};
