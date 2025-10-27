// packages/terminology/server/index.js

import { Meteor } from 'meteor/meteor';
import { SnomedLoader } from './SnomedLoader.js';
import { SnomedVectorSearch } from './SnomedVectorSearch.js';
import { registerSnomedMcpTool } from './McpToolIntegration.js';
import { TerminologyUtilities } from '../lib/utilities.js';
import { get } from 'lodash';

// =============================================================================
// SERVER INITIALIZATION
// =============================================================================

Meteor.startup(async function() {
  console.log('===================================================');
  console.log('Terminology Package: Starting initialization...');
  console.log('===================================================');

  try {
    // Get configuration
    const config = TerminologyUtilities.getTerminologyConfig();

    console.log('Configuration:', {
      enabled: config.enabled,
      autoLoad: config.autoLoad,
      provider: config.provider,
      showInSidebar: config.showInSidebar
    });

    // Check if package is enabled
    if (!config.enabled) {
      console.log('Terminology package is disabled in settings');
      return;
    }

    // Auto-load CSV data if configured
    if (config.autoLoad) {
      console.log('Auto-load enabled, checking if data needs to be loaded...');

      const isLoaded = await SnomedLoader.isLoaded();

      if (!isLoaded) {
        console.log('No SNOMED data found, loading from CSV...');

        try {
          const loadResult = await SnomedLoader.loadFromCSV();

          if (loadResult.success) {
            console.log(`Successfully loaded ${loadResult.insertedCount} SNOMED concepts`);
          } else {
            console.error('Failed to load SNOMED data');
          }
        } catch (error) {
          console.error('Error loading SNOMED data:', error.message);
          console.error('You can manually load data using: Meteor.call("terminology.loadData")');
        }
      } else {
        const stats = await SnomedLoader.getStats();
        console.log(`SNOMED data already loaded (${stats.count} concepts)`);
      }
    } else {
      console.log('Auto-load disabled. Load data manually with: Meteor.call("terminology.loadData")');
    }

    // Initialize vector search
    console.log('Initializing vector search...');

    const vectorConfig = {
      embeddingProvider: config.provider
    };

    const vectorInitialized = await SnomedVectorSearch.initialize(vectorConfig);

    if (vectorInitialized) {
      const providerInfo = SnomedVectorSearch.embeddingProvider.getInfo();
      console.log(`Vector search initialized with provider: ${providerInfo.name}`);
      console.log(`Dimensions: ${providerInfo.dimensions}`);

      // Register MCP tool if MCP package is available
      setTimeout(function() {
        const mcpRegistered = registerSnomedMcpTool();
        if (mcpRegistered) {
          console.log('MCP tool integration enabled');
        } else {
          console.log('MCP tool integration skipped (MCP package not loaded)');
        }
      }, 2000); // Delay to ensure MCP server is initialized

    } else {
      console.warn('Vector search initialization failed');
      console.warn('Search methods will attempt lazy initialization on first use');
    }

    console.log('===================================================');
    console.log('Terminology Package: Initialization complete');
    console.log('===================================================');

  } catch (error) {
    console.error('===================================================');
    console.error('Terminology Package: Initialization failed');
    console.error(error);
    console.error('===================================================');
  }
});

// =============================================================================
// ENVIRONMENT VARIABLE INJECTION
// =============================================================================

// Inject environment variables into Meteor.settings if not already present
if (Meteor.isServer) {
  // Auto-load setting
  if (process.env.SNOMED_AUTO_LOAD) {
    const autoLoad = process.env.SNOMED_AUTO_LOAD.toLowerCase() === 'true';
    if (!get(Meteor, 'settings.private.terminology.autoLoadOnStartup')) {
      Meteor.settings = Meteor.settings || {};
      Meteor.settings.private = Meteor.settings.private || {};
      Meteor.settings.private.terminology = Meteor.settings.private.terminology || {};
      Meteor.settings.private.terminology.autoLoadOnStartup = autoLoad;
      console.log(`Set autoLoadOnStartup from env: ${autoLoad}`);
    }
  }

  // Embedding provider setting
  if (process.env.SNOMED_EMBEDDING_PROVIDER) {
    if (!get(Meteor, 'settings.private.terminology.embeddingProvider')) {
      Meteor.settings = Meteor.settings || {};
      Meteor.settings.private = Meteor.settings.private || {};
      Meteor.settings.private.terminology = Meteor.settings.private.terminology || {};
      Meteor.settings.private.terminology.embeddingProvider = process.env.SNOMED_EMBEDDING_PROVIDER;
      console.log(`Set embeddingProvider from env: ${process.env.SNOMED_EMBEDDING_PROVIDER}`);
    }
  }

  // OpenAI model setting
  if (process.env.SNOMED_EMBEDDING_MODEL) {
    if (!get(Meteor, 'settings.private.terminology.openai.model')) {
      Meteor.settings = Meteor.settings || {};
      Meteor.settings.private = Meteor.settings.private || {};
      Meteor.settings.private.terminology = Meteor.settings.private.terminology || {};
      Meteor.settings.private.terminology.openai = Meteor.settings.private.terminology.openai || {};
      Meteor.settings.private.terminology.openai.model = process.env.SNOMED_EMBEDDING_MODEL;
      console.log(`Set OpenAI model from env: ${process.env.SNOMED_EMBEDDING_MODEL}`);
    }
  }
}
