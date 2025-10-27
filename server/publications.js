// packages/terminology/server/publications.js

import { Meteor } from 'meteor/meteor';
import { check, Match } from 'meteor/check';
import { SnomedConcepts } from '../lib/collections.js';

// =============================================================================
// PUBLICATIONS
// =============================================================================

/**
 * Publish paginated SNOMED concepts
 */
Meteor.publish('terminology.snomedConcepts', function(options = {}) {
  check(options, {
    limit: Match.Maybe(Number),
    skip: Match.Maybe(Number),
    search: Match.Maybe(String)
  });

  const limit = Math.min(options.limit || 50, 100); // Max 100 per page
  const skip = options.skip || 0;
  const search = options.search;

  // Build query
  let query = {};

  if (search) {
    // Text search on term field
    query.term = { $regex: search, $options: 'i' };
  }

  return SnomedConcepts.find(query, {
    limit: limit,
    skip: skip,
    sort: { term: 1 },
    fields: {
      conceptId: 1,
      term: 1,
      'metadata.source': 1
    }
  });
});

/**
 * Publish specific SNOMED concept by ID
 */
Meteor.publish('terminology.snomedConcept', function(conceptId) {
  check(conceptId, String);

  return SnomedConcepts.find({ conceptId: conceptId });
});

/**
 * Publish terminology statistics (count only)
 */
Meteor.publish('terminology.stats', async function() {
  const self = this;
  let initializing = true;

  // Observe changes to collection count
  const observer = SnomedConcepts.find({}).observeChanges({
    added: function() {
      if (!initializing) {
        self.changed('terminology_stats', 'count', {
          count: SnomedConcepts.find().count()
        });
      }
    },
    removed: function() {
      self.changed('terminology_stats', 'count', {
        count: SnomedConcepts.find().count()
      });
    }
  });

  // Get initial count
  const initialCount = await SnomedConcepts.countAsync({});

  initializing = false;
  self.added('terminology_stats', 'count', { count: initialCount });
  self.ready();

  // Stop observing when client unsubscribes
  self.onStop(function() {
    observer.stop();
  });
});
