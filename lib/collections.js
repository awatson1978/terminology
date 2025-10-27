// packages/terminology/lib/collections.js

import { Mongo } from 'meteor/mongo';
import { Meteor } from 'meteor/meteor';

// =============================================================================
// COLLECTIONS
// =============================================================================

// SNOMED Concepts collection - stores conceptId and term from CSV
export const SnomedConcepts = new Mongo.Collection('SnomedConcepts');

// Client-only collection for search state
let TerminologySearchState;
if (Meteor.isClient) {
  TerminologySearchState = new Mongo.Collection('TerminologySearchState', {
    connection: null // Client-only collection
  });
}

// =============================================================================
// COLLECTION HELPERS
// =============================================================================

export const TerminologyCollections = {
  SnomedConcepts: SnomedConcepts,
  TerminologySearchState: TerminologySearchState,

  // Helper methods
  initializeSearchState: function() {
    if (Meteor.isClient) {
      // Initialize default search state if not exists
      if (TerminologySearchState.find().count() === 0) {
        TerminologySearchState.insert({
          _id: 'default',
          query: '',
          searchType: 'semantic',
          results: [],
          isSearching: false,
          provider: null
        });
      }
    }
  },

  getCurrentSearchState: function() {
    if (Meteor.isClient) {
      return TerminologySearchState.findOne('default') || {};
    }
    return {};
  },

  updateSearchState: function(updates) {
    if (Meteor.isClient) {
      const existing = TerminologySearchState.findOne('default');
      if (existing) {
        TerminologySearchState.update('default', { $set: updates });
      } else {
        TerminologySearchState.insert({ _id: 'default', ...updates });
      }
    }
  },

  resetSearchState: function() {
    if (Meteor.isClient) {
      TerminologySearchState.remove({});
      this.initializeSearchState();
    }
  }
};

// =============================================================================
// INDEXES
// =============================================================================

if (Meteor.isServer) {
  Meteor.startup(async function() {
    try {
      // Create text index on term for fuzzy search
      await SnomedConcepts.createIndexAsync({ term: 'text' });

      // Create unique index on conceptId for exact lookups
      await SnomedConcepts.createIndexAsync({ conceptId: 1 }, { unique: true, sparse: true });

      // Create compound index for metadata queries
      await SnomedConcepts.createIndexAsync({
        'metadata.source': 1,
        'metadata.loadedAt': -1
      });

      console.log('Terminology: MongoDB indexes created successfully');
    } catch (error) {
      console.error('Terminology: Failed to create indexes:', error.message);
    }
  });
}
