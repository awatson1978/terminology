// packages/terminology/package.js

Package.describe({
  name: 'clinical:terminology',
  version: '0.1.0',
  summary: 'SNOMED CT terminology service with vector search RAG pipeline',
  git: 'https://github.com/clinical-meteor/terminology',
  documentation: 'README.md'
});

Package.onUse(function(api) {
  api.versionsFrom('3.0.4');

  // Core Meteor dependencies - REQUIRED
  api.use([
    'meteor',
    'webapp',
    'ecmascript',
    'react-meteor-data@3.0.1',
    'session',
    'mongo',
    'check',
    'random'
  ]);

  // Clinical/FHIR dependencies - RECOMMENDED
  api.use([
    'clinical:extended-api@3.0.0',
    'clinical:hl7-resource-datatypes@4.0.8'
  ]);

  // Optional MCP integration
  api.use([
    'symptomatic:mcp@0.1.0'
  ], {weak: true});

  // Shared/lib files (client + server)
  api.addFiles([
    'lib/collections.js',
    'lib/utilities.js'
  ], ['client', 'server']);

  // Server files
  api.addFiles([
    'server/embeddings/EmbeddingProvider.js',
    'server/embeddings/FakeProvider.js',
    'server/embeddings/OpenAIProvider.js',
    'server/embeddings/ClaudeProvider.js',
    'server/embeddings/OllamaProvider.js',
    'server/SnomedLoader.js',
    'server/SnomedVectorSearch.js',
    'server/methods.js',
    'server/publications.js',
    'server/McpToolIntegration.js',
    'server/index.js'
  ], 'server');

  // Client entry point
  api.mainModule('index.jsx', 'client');

  // Export collections and utilities
  api.export('SnomedConcepts');
  api.export('TerminologyUtilities', 'client');
});

// NPM dependencies
Npm.depends({
  'papaparse': '5.4.1',
  'hnswlib-node': '3.0.0',
  '@langchain/openai': '0.3.16',
  '@langchain/community': '0.3.0',
  '@langchain/core': '0.3.0',
  'langchain': '0.3.6',
  '@anthropic-ai/sdk': '0.32.1'
});

Package.onTest(function(api) {
  api.use('ecmascript');
  api.use('tinytest');
  api.use('clinical:terminology');
  api.mainModule('tests/terminology-tests.js');
});
