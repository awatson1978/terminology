// packages/terminology/server/methods.js

import { Meteor } from 'meteor/meteor';
import { check, Match } from 'meteor/check';
import { SnomedConcepts } from '../lib/collections.js';
import { TerminologyUtilities } from '../lib/utilities.js';
import { SnomedLoader } from './SnomedLoader.js';
import { SnomedVectorSearch } from './SnomedVectorSearch.js';
import { get } from 'lodash';

// =============================================================================
// TERMINOLOGY METHODS
// =============================================================================

Meteor.methods({

  // ---------------------------------------------------------------------------
  // SEARCH METHODS
  // ---------------------------------------------------------------------------

  /**
   * Search SNOMED concepts with multiple search modes
   */
  'terminology.searchSnomed': async function(options) {
    console.log('terminology.searchSnomed', options);

    // Validate inputs
    check(options, {
      query: String,
      searchType: Match.Maybe(String),
      limit: Match.Maybe(Number),
      threshold: Match.Maybe(Number)
    });

    const query = options.query;
    const searchType = options.searchType || 'semantic';
    const limit = options.limit || 10;
    const threshold = options.threshold || 0.7;

    try {
      let results = [];

      switch (searchType) {
        case 'semantic':
          // Vector similarity search
          results = await SnomedVectorSearch.searchSemantic(query, limit, threshold);
          break;

        case 'exact':
          // Exact concept ID lookup
          const exactMatch = await SnomedVectorSearch.searchExact(query);
          results = exactMatch ? [exactMatch] : [];
          break;

        case 'fuzzy':
          // Fuzzy text search
          results = await SnomedVectorSearch.searchFuzzy(query, limit);
          break;

        case 'hybrid':
          // Combine exact + semantic
          const exact = await SnomedVectorSearch.searchExact(query);
          const semantic = await SnomedVectorSearch.searchSemantic(query, limit - 1, threshold);

          results = exact ? [exact, ...semantic] : semantic;
          results = TerminologyUtilities.deduplicateResults(results);
          break;

        default:
          throw new Meteor.Error('invalid-search-type', `Unknown search type: ${searchType}`);
      }

      return {
        success: true,
        results: results,
        count: results.length,
        searchType: searchType,
        provider: SnomedVectorSearch.embeddingProvider ?
          SnomedVectorSearch.embeddingProvider.getProviderName() : null
      };

    } catch (error) {
      console.error('Error in terminology.searchSnomed:', error);
      throw new Meteor.Error('search-failed', error.message);
    }
  },

  /**
   * Lookup specific SNOMED concept by ID
   */
  'terminology.lookupCode': async function(options) {
    console.log('terminology.lookupCode', options);

    check(options, {
      conceptId: String
    });

    try {
      const concept = await SnomedConcepts.findOneAsync({
        conceptId: options.conceptId
      });

      if (!concept) {
        return {
          success: false,
          found: false,
          conceptId: options.conceptId
        };
      }

      return {
        success: true,
        found: true,
        concept: {
          conceptId: concept.conceptId,
          term: concept.term,
          metadata: concept.metadata
        }
      };

    } catch (error) {
      console.error('Error in terminology.lookupCode:', error);
      throw new Meteor.Error('lookup-failed', error.message);
    }
  },

  // ---------------------------------------------------------------------------
  // DATA MANAGEMENT METHODS
  // ---------------------------------------------------------------------------

  /**
   * Load SNOMED data from CSV
   */
  'terminology.loadData': async function(options = {}) {
    console.log('terminology.loadData', options);

    // Check authorization (admin only)
    if (!this.userId) {
      throw new Meteor.Error('unauthorized', 'User must be logged in');
    }

    // TODO: Add role check for admin when available
    // if (!Roles.userIsInRole(this.userId, 'admin')) {
    //   throw new Meteor.Error('forbidden', 'Admin access required');
    // }

    check(options, {
      force: Match.Maybe(Boolean),
      filePath: Match.Maybe(String)
    });

    try {
      const result = await SnomedLoader.loadFromCSV({
        force: options.force || false,
        filePath: options.filePath
      });

      return result;

    } catch (error) {
      console.error('Error in terminology.loadData:', error);
      throw new Meteor.Error('load-failed', error.message);
    }
  },

  /**
   * Rebuild vector index
   */
  'terminology.rebuildIndex': async function(options = {}) {
    console.log('terminology.rebuildIndex', options);

    // Check authorization (admin only)
    if (!this.userId) {
      throw new Meteor.Error('unauthorized', 'User must be logged in');
    }

    check(options, {
      provider: Match.Maybe(String)
    });

    try {
      // Initialize vector search if needed
      if (!SnomedVectorSearch.initialized) {
        const config = {
          embeddingProvider: options.provider || 'auto'
        };
        await SnomedVectorSearch.initialize(config);
      }

      // Build index
      const result = await SnomedVectorSearch.buildIndex();

      return result;

    } catch (error) {
      console.error('Error in terminology.rebuildIndex:', error);
      throw new Meteor.Error('rebuild-failed', error.message);
    }
  },

  // ---------------------------------------------------------------------------
  // STATISTICS METHODS
  // ---------------------------------------------------------------------------

  /**
   * Get terminology statistics
   */
  'terminology.getStats': async function() {
    console.log('terminology.getStats');

    try {
      // Get loader stats
      const loaderStats = await SnomedLoader.getStats();

      // Get vector search stats
      const vectorStats = SnomedVectorSearch.getStats();

      // Get collection stats
      const conceptCount = await SnomedConcepts.countAsync({});

      // Sample concepts
      const sampleConcepts = await SnomedConcepts.find({}, {
        limit: 5,
        sort: { term: 1 }
      }).fetchAsync();

      return {
        success: true,
        collection: {
          count: conceptCount,
          loaded: loaderStats.loaded,
          source: loaderStats.source,
          loadedAt: loaderStats.loadedAt,
          samples: sampleConcepts.map(function(c) {
            return {
              conceptId: c.conceptId,
              term: c.term
            };
          })
        },
        vectorSearch: vectorStats,
        config: TerminologyUtilities.getTerminologyConfig()
      };

    } catch (error) {
      console.error('Error in terminology.getStats:', error);
      throw new Meteor.Error('stats-failed', error.message);
    }
  },

  /**
   * Get provider information
   */
  'terminology.getProviders': async function() {
    console.log('terminology.getProviders');

    try {
      const providers = {
        current: null,
        available: []
      };

      // Current provider
      if (SnomedVectorSearch.embeddingProvider) {
        providers.current = SnomedVectorSearch.embeddingProvider.getInfo();
      }

      // Check which providers are available
      const providerNames = ['openai', 'claude', 'ollama', 'fake'];

      for (const name of providerNames) {
        const hasApiKey = {
          openai: !!process.env.OPENAI_API_KEY,
          claude: !!process.env.ANTHROPIC_API_KEY,
          ollama: true, // Local, no key needed
          fake: true
        };

        providers.available.push({
          name: name,
          configured: hasApiKey[name] || false,
          current: providers.current?.name === name
        });
      }

      return {
        success: true,
        providers: providers
      };

    } catch (error) {
      console.error('Error in terminology.getProviders:', error);
      throw new Meteor.Error('providers-failed', error.message);
    }
  },

  // ---------------------------------------------------------------------------
  // UTILITY METHODS
  // ---------------------------------------------------------------------------

  /**
   * Validate SNOMED concept ID format
   */
  'terminology.validateConceptId': function(conceptId) {
    check(conceptId, String);

    return {
      valid: TerminologyUtilities.isValidConceptId(conceptId),
      conceptId: conceptId
    };
  },

  /**
   * Format concept as FHIR CodeableConcept
   */
  'terminology.toCodeableConcept': async function(conceptId) {
    check(conceptId, String);

    try {
      const concept = await SnomedConcepts.findOneAsync({ conceptId: conceptId });

      if (!concept) {
        throw new Meteor.Error('not-found', 'Concept not found');
      }

      return {
        success: true,
        codeableConcept: TerminologyUtilities.toCodeableConcept(concept)
      };

    } catch (error) {
      console.error('Error in terminology.toCodeableConcept:', error);
      throw new Meteor.Error('format-failed', error.message);
    }
  }
});
