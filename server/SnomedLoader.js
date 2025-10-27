// packages/terminology/server/SnomedLoader.js

import { Meteor } from 'meteor/meteor';
import { SnomedConcepts } from '../lib/collections.js';
import { get } from 'lodash';
import fs from 'fs';
import path from 'path';

// Import papaparse via Npm.require
let Papa;
try {
  Papa = Npm.require('papaparse');
} catch (error) {
  console.error('Failed to load papaparse:', error.message);
  Papa = null;
}

// =============================================================================
// SNOMED CSV LOADER
// =============================================================================

export const SnomedLoader = {

  /**
   * Load SNOMED concepts from CSV file into MongoDB
   * @param {Object} options - Loading options
   * @param {string} options.filePath - Path to CSV file
   * @param {boolean} options.force - Force reload even if data exists
   * @param {number} options.batchSize - Batch size for inserts (default: 1000)
   * @returns {Promise<Object>} Loading statistics
   */
  loadFromCSV: async function(options = {}) {
    console.log('SnomedLoader: Starting CSV load...');

    if (!Papa) {
      throw new Error('Papaparse library not available');
    }

    // Get file path
    const filePath = options.filePath || this.getDefaultCSVPath();

    if (!fs.existsSync(filePath)) {
      throw new Error(`SNOMED CSV file not found: ${filePath}`);
    }

    // Check if data already exists
    const existingCount = await SnomedConcepts.countAsync({});
    if (existingCount > 0 && !options.force) {
      console.log(`SnomedLoader: Data already loaded (${existingCount} concepts). Use force=true to reload.`);
      return {
        success: true,
        alreadyLoaded: true,
        count: existingCount
      };
    }

    // Clear existing data if force reload
    if (existingCount > 0 && options.force) {
      console.log('SnomedLoader: Clearing existing data...');
      await SnomedConcepts.removeAsync({});
    }

    // Load and parse CSV
    console.log(`SnomedLoader: Reading CSV file: ${filePath}`);
    const fileContent = fs.readFileSync(filePath, 'utf8');

    const parseResult = Papa.parse(fileContent, {
      header: true,
      skipEmptyLines: true,
      transformHeader: function(header) {
        return header.trim();
      }
    });

    if (parseResult.errors.length > 0) {
      console.error('CSV parsing errors:', parseResult.errors);
      throw new Error(`CSV parsing failed: ${parseResult.errors[0].message}`);
    }

    const rows = parseResult.data;
    console.log(`SnomedLoader: Parsed ${rows.length} rows from CSV`);

    // Validate CSV structure
    if (rows.length === 0) {
      throw new Error('CSV file is empty');
    }

    const firstRow = rows[0];
    if (!firstRow.conceptId || !firstRow.term) {
      console.error('CSV columns:', Object.keys(firstRow));
      throw new Error('CSV must have "conceptId" and "term" columns (case-sensitive)');
    }

    // Insert concepts in batches
    const batchSize = options.batchSize || 1000;
    const batches = [];
    let currentBatch = [];
    let insertedCount = 0;
    let errorCount = 0;

    const startTime = Date.now();

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];

      // Validate row
      if (!row.conceptId || !row.term) {
        errorCount++;
        continue;
      }

      // Create document
      const doc = {
        conceptId: String(row.conceptId).trim(),
        term: String(row.term).trim(),
        metadata: {
          source: 'SNOMEDDescriptionsIndex.csv',
          loadedAt: new Date(),
          rowNumber: i + 1
        }
      };

      currentBatch.push(doc);

      // Insert batch when full
      if (currentBatch.length >= batchSize) {
        try {
          await this.insertBatch(currentBatch);
          insertedCount += currentBatch.length;
          currentBatch = [];

          // Progress logging every 10,000 records
          if (insertedCount % 10000 === 0) {
            const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            const rate = Math.round(insertedCount / elapsed);
            console.log(`  Inserted ${insertedCount}/${rows.length} concepts (${rate}/sec)`);
          }

        } catch (error) {
          console.error('Batch insert error:', error.message);
          errorCount += currentBatch.length;
          currentBatch = [];
        }
      }
    }

    // Insert remaining batch
    if (currentBatch.length > 0) {
      try {
        await this.insertBatch(currentBatch);
        insertedCount += currentBatch.length;
      } catch (error) {
        console.error('Final batch insert error:', error.message);
        errorCount += currentBatch.length;
      }
    }

    const elapsedTime = ((Date.now() - startTime) / 1000).toFixed(1);
    const rate = Math.round(insertedCount / elapsedTime);

    console.log(`SnomedLoader: Load complete!`);
    console.log(`  Total rows: ${rows.length}`);
    console.log(`  Inserted: ${insertedCount}`);
    console.log(`  Errors: ${errorCount}`);
    console.log(`  Time: ${elapsedTime}s (${rate}/sec)`);

    return {
      success: true,
      totalRows: rows.length,
      insertedCount: insertedCount,
      errorCount: errorCount,
      elapsedSeconds: parseFloat(elapsedTime),
      recordsPerSecond: rate
    };
  },

  /**
   * Insert batch of documents into MongoDB
   * @param {Array} documents - Documents to insert
   */
  insertBatch: async function(documents) {
    if (documents.length === 0) return;

    try {
      // Use Meteor v3 async API
      // Note: insertAsync doesn't support bulk insert, so we use MongoDB directly
      const collection = SnomedConcepts.rawCollection();
      await collection.insertMany(documents, { ordered: false });

    } catch (error) {
      // Ignore duplicate key errors (11000)
      if (error.code !== 11000) {
        throw error;
      } else {
        console.warn(`Batch contained ${error.writeErrors?.length || 0} duplicate concept IDs`);
      }
    }
  },

  /**
   * Get default CSV file path
   * @returns {string} Path to CSV file
   */
  getDefaultCSVPath: function() {
    // Try multiple possible locations
    const possiblePaths = [
      path.join(process.cwd(), 'packages', 'terminology', 'SNOMEDDescriptionsIndex.csv'),
      path.join(process.cwd(), '..', '..', 'packages', 'terminology', 'SNOMEDDescriptionsIndex.csv'),
      path.join(process.cwd(), 'assets', 'app', 'SNOMEDDescriptionsIndex.csv')
    ];

    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        console.log(`SnomedLoader: Found CSV at ${p}`);
        return p;
      }
    }

    // Return first path as default (will error later if not found)
    return possiblePaths[0];
  },

  /**
   * Get loading statistics
   * @returns {Promise<Object>} Statistics
   */
  getStats: async function() {
    const count = await SnomedConcepts.countAsync({});

    if (count === 0) {
      return {
        loaded: false,
        count: 0
      };
    }

    // Get sample document to check metadata
    const sample = await SnomedConcepts.findOneAsync({});

    return {
      loaded: true,
      count: count,
      source: get(sample, 'metadata.source'),
      loadedAt: get(sample, 'metadata.loadedAt')
    };
  },

  /**
   * Check if SNOMED data is loaded
   * @returns {Promise<boolean>} True if data exists
   */
  isLoaded: async function() {
    const count = await SnomedConcepts.countAsync({});
    return count > 0;
  }
};
