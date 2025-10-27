// packages/terminology/lib/utilities.js

import { get, set } from 'lodash';

// =============================================================================
// TERMINOLOGY UTILITIES
// =============================================================================

export const TerminologyUtilities = {

  // Format SNOMED concept for display
  formatConcept: function(concept) {
    if (!concept) return null;

    return {
      conceptId: get(concept, 'conceptId', ''),
      term: get(concept, 'term', ''),
      display: `${get(concept, 'conceptId', '')} - ${get(concept, 'term', '')}`,
      system: 'http://snomed.info/sct'
    };
  },

  // Parse concept ID from various formats
  parseConceptId: function(input) {
    if (!input) return null;

    // If already a clean concept ID (numeric string)
    if (/^\d+$/.test(input)) {
      return input;
    }

    // Extract from "12345 - Description" format
    const match = input.match(/^(\d+)/);
    if (match) {
      return match[1];
    }

    return null;
  },

  // Create FHIR CodeableConcept from SNOMED concept
  toCodeableConcept: function(concept) {
    if (!concept) return null;

    return {
      coding: [{
        system: 'http://snomed.info/sct',
        code: get(concept, 'conceptId', ''),
        display: get(concept, 'term', '')
      }],
      text: get(concept, 'term', '')
    };
  },

  // Create FHIR Coding from SNOMED concept
  toCoding: function(concept) {
    if (!concept) return null;

    return {
      system: 'http://snomed.info/sct',
      code: get(concept, 'conceptId', ''),
      display: get(concept, 'term', '')
    };
  },

  // Validate SNOMED concept ID format
  isValidConceptId: function(conceptId) {
    if (!conceptId) return false;

    // SNOMED concept IDs are 6-18 digit numbers
    const conceptIdStr = String(conceptId);
    return /^\d{6,18}$/.test(conceptIdStr);
  },

  // Calculate similarity score (0-1 scale)
  normalizeSimilarityScore: function(score, maxDistance = 2.0) {
    // Convert distance to similarity (lower distance = higher similarity)
    // HNSWLib typically returns distance, not similarity
    if (score < 0) {
      // If already a similarity score (0-1), return as-is
      return Math.abs(score);
    }

    // Convert distance to similarity: similarity = 1 / (1 + distance)
    return 1 / (1 + score);
  },

  // Format search results for display
  formatSearchResults: function(results, includeMetadata = false) {
    if (!results || !Array.isArray(results)) {
      return [];
    }

    return results.map(function(result) {
      const formatted = {
        conceptId: get(result, 'conceptId', ''),
        term: get(result, 'term', ''),
        score: get(result, 'score', 0),
        display: `${get(result, 'conceptId', '')} - ${get(result, 'term', '')}`
      };

      if (includeMetadata) {
        formatted.metadata = get(result, 'metadata', {});
      }

      return formatted;
    });
  },

  // Deduplicate search results by concept ID
  deduplicateResults: function(results) {
    if (!results || !Array.isArray(results)) {
      return [];
    }

    const seen = new Set();
    const deduplicated = [];

    for (const result of results) {
      const conceptId = get(result, 'conceptId');
      if (conceptId && !seen.has(conceptId)) {
        seen.add(conceptId);
        deduplicated.push(result);
      }
    }

    return deduplicated;
  },

  // Merge results from multiple search methods (hybrid search)
  mergeSearchResults: function(resultSets, maxResults = 20) {
    const allResults = [];

    // Flatten all result sets
    for (const results of resultSets) {
      if (Array.isArray(results)) {
        allResults.push(...results);
      }
    }

    // Deduplicate by concept ID, keeping highest score
    const conceptMap = new Map();

    for (const result of allResults) {
      const conceptId = get(result, 'conceptId');
      if (!conceptId) continue;

      const existing = conceptMap.get(conceptId);
      const score = get(result, 'score', 0);

      if (!existing || score > get(existing, 'score', 0)) {
        conceptMap.set(conceptId, result);
      }
    }

    // Convert back to array and sort by score
    const merged = Array.from(conceptMap.values());
    merged.sort(function(a, b) {
      return get(b, 'score', 0) - get(a, 'score', 0);
    });

    return merged.slice(0, maxResults);
  },

  // Extract metadata from settings
  getTerminologyConfig: function() {
    const config = {
      enabled: get(Meteor, 'settings.public.terminology.enabled', true),
      showInSidebar: get(Meteor, 'settings.public.terminology.showInSidebar', true),
      autoLoad: get(Meteor, 'settings.private.terminology.autoLoadOnStartup', false),
      provider: get(Meteor, 'settings.private.terminology.embeddingProvider', 'auto'),
      enableWebLLM: get(Meteor, 'settings.public.terminology.enableWebLLM', false)
    };

    return config;
  },

  // Get provider-specific configuration
  getProviderConfig: function(providerName) {
    const baseConfig = {
      openai: {
        model: get(Meteor, 'settings.private.terminology.openai.model', 'text-embedding-3-small'),
        apiKey: process.env.OPENAI_API_KEY || get(Meteor, 'settings.private.openai.apiKey')
      },
      anthropic: {
        apiKey: process.env.ANTHROPIC_API_KEY || get(Meteor, 'settings.private.anthropic.apiKey')
      },
      ollama: {
        baseUrl: get(Meteor, 'settings.private.terminology.ollama.baseUrl', 'http://localhost:11434'),
        model: get(Meteor, 'settings.private.terminology.ollama.model', 'nomic-embed-text')
      }
    };

    return get(baseConfig, providerName, {});
  }
};
