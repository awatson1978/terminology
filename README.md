# Terminology Package

SNOMED CT terminology service with vector search RAG (Retrieval-Augmented Generation) pipeline to prevent hallucinated medical codes.

## Features

- ✅ **Vector Search RAG Pipeline** - Semantic search using HNSWLib for accurate code retrieval
- ✅ **Multiple Embedding Providers** - OpenAI, Claude/Anthropic, Ollama, or Fake (testing)
- ✅ **575K+ SNOMED Concepts** - Pre-indexed SNOMED CT descriptions
- ✅ **Multiple Search Modes** - Semantic, exact, fuzzy, and hybrid search
- ✅ **MCP Tool Integration** - Registers with MCP server for AI agent access
- ✅ **FHIR Integration** - Outputs FHIR CodeableConcept and Coding formats

## Installation

```bash
meteor add clinical:terminology
```

## Quick Start

### 1. Load SNOMED Data

```javascript
// Manual load via Meteor method
Meteor.call('terminology.loadData', { force: false }, (error, result) => {
  if (!error) {
    console.log(`Loaded ${result.insertedCount} concepts`);
  }
});
```

Or enable auto-load in settings:

```json
{
  "private": {
    "terminology": {
      "autoLoadOnStartup": true
    }
  }
}
```

### 2. Search SNOMED Codes

```javascript
// Semantic search (prevents hallucinations)
Meteor.call('terminology.searchSnomed', {
  query: 'diabetes mellitus',
  searchType: 'semantic',
  limit: 10,
  threshold: 0.7
}, (error, result) => {
  console.log(result.results);
  // [
  //   { conceptId: '73211009', term: 'Diabetes mellitus', score: 0.95 },
  //   { conceptId: '44054006', term: 'Diabetes mellitus type 2', score: 0.89 },
  //   ...
  // ]
});
```

### 3. Lookup Specific Code

```javascript
Meteor.call('terminology.lookupCode', {
  conceptId: '73211009'
}, (error, result) => {
  console.log(result.concept);
  // { conceptId: '73211009', term: 'Diabetes mellitus' }
});
```

## Configuration

### Environment Variables

```bash
# Data loading
export SNOMED_AUTO_LOAD=true

# Embedding provider selection
export SNOMED_EMBEDDING_PROVIDER=openai  # openai|claude|ollama|fake

# OpenAI configuration
export OPENAI_API_KEY=sk-...
export SNOMED_EMBEDDING_MODEL=text-embedding-3-small

# Claude/Anthropic configuration
export ANTHROPIC_API_KEY=sk-ant-...

# Ollama configuration (local/offline)
export OLLAMA_BASE_URL=http://localhost:11434
export OLLAMA_EMBEDDING_MODEL=nomic-embed-text

# Custom vector store path
export VECTOR_STORE_PATH=/custom/path/to/vector-stores
```

### Settings File

Create `configs/settings.terminology.json`:

```json
{
  "public": {
    "terminology": {
      "enabled": true,
      "showInSidebar": true
    }
  },
  "private": {
    "terminology": {
      "autoLoadOnStartup": true,
      "embeddingProvider": "openai",
      "openai": {
        "model": "text-embedding-3-small"
      },
      "ollama": {
        "baseUrl": "http://localhost:11434",
        "model": "nomic-embed-text"
      }
    }
  }
}
```

## Embedding Providers

### OpenAI (Recommended for Production)

```bash
export OPENAI_API_KEY=sk-...
```

- **Models:** `text-embedding-3-small` (1536 dims), `text-embedding-3-large` (3072 dims)
- **Pros:** High quality, fast batch processing
- **Cons:** Requires API key, costs per usage

### Claude/Anthropic

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

- **Note:** Experimental - uses prompt engineering for embeddings
- **Pros:** Alternative to OpenAI
- **Cons:** Slower, not officially supported by Anthropic

### Ollama (Local/Offline)

```bash
# Install Ollama: https://ollama.ai
ollama pull nomic-embed-text
export OLLAMA_BASE_URL=http://localhost:11434
export OLLAMA_EMBEDDING_MODEL=nomic-embed-text
```

- **Models:** `nomic-embed-text` (768 dims), `all-minilm` (384 dims), `mxbai-embed-large` (1024 dims)
- **Pros:** Free, local, no API key, HIPAA-compliant
- **Cons:** Requires local Ollama installation

### Fake (Testing/Development)

- **Automatic fallback** when no provider configured
- **Pros:** No API keys, instant setup
- **Cons:** Not suitable for production (deterministic random embeddings)

## API Reference

### Meteor Methods

#### `terminology.searchSnomed(options)`

Search SNOMED concepts.

**Parameters:**
- `query` (String) - Search query
- `searchType` (String) - `'semantic'` | `'exact'` | `'fuzzy'` | `'hybrid'`
- `limit` (Number) - Max results (default: 10)
- `threshold` (Number) - Similarity threshold 0-1 (default: 0.7)

**Returns:**
```javascript
{
  success: true,
  results: [
    { conceptId: '73211009', term: 'Diabetes mellitus', score: 0.95 },
    ...
  ],
  count: 10,
  searchType: 'semantic',
  provider: 'openai'
}
```

#### `terminology.lookupCode({ conceptId })`

Lookup exact SNOMED concept by ID.

#### `terminology.getStats()`

Get terminology statistics (concept count, provider info, index stats).

#### `terminology.loadData({ force, filePath })`

Load SNOMED data from CSV (admin only).

#### `terminology.rebuildIndex({ provider })`

Rebuild vector index (admin only).

### Publications

#### `terminology.snomedConcepts`

Subscribe to paginated SNOMED concepts:

```javascript
Meteor.subscribe('terminology.snomedConcepts', {
  limit: 50,
  skip: 0,
  search: 'diabetes'
});
```

## MCP Tool Integration

When the `symptomatic:mcp` package is loaded, a `searchSnomedCodes` tool is automatically registered:

```javascript
// MCP tool schema
{
  name: 'searchSnomedCodes',
  description: 'Search SNOMED CT codes using semantic vector search',
  inputSchema: {
    query: { type: 'string' },
    limit: { type: 'number', default: 10 },
    threshold: { type: 'number', default: 0.7 }
  }
}
```

This allows AI agents to search SNOMED codes without hallucinations.

## FHIR Integration

### Convert to CodeableConcept

```javascript
Meteor.call('terminology.toCodeableConcept', '73211009', (error, result) => {
  console.log(result.codeableConcept);
  // {
  //   coding: [{
  //     system: 'http://snomed.info/sct',
  //     code: '73211009',
  //     display: 'Diabetes mellitus'
  //   }],
  //   text: 'Diabetes mellitus'
  // }
});
```

### Using Utilities

```javascript
import { TerminologyUtilities } from 'meteor/clinical:terminology';

const concept = { conceptId: '73211009', term: 'Diabetes mellitus' };

// Create FHIR Coding
const coding = TerminologyUtilities.toCoding(concept);

// Create FHIR CodeableConcept
const codeableConcept = TerminologyUtilities.toCodeableConcept(concept);
```

## Performance

### CSV Loading
- ~575,000 concepts in 30-60 seconds
- Batch inserts (1000 records at a time)
- Progress logging every 10,000 records

### Vector Index Building
- Depends on embedding provider speed
- OpenAI: ~50-100 concepts/sec (with batching)
- Ollama: ~10-20 concepts/sec (sequential)
- Fake: ~1000 concepts/sec (no API calls)

### Search Performance
- Semantic search: ~10-50ms per query
- Exact lookup: ~1-5ms per query
- Fuzzy search: ~10-50ms per query

## Troubleshooting

### "No SNOMED concepts found in database"

Load data first:
```javascript
Meteor.call('terminology.loadData');
```

### "Embedding provider not initialized"

Check API keys and provider availability:
```javascript
Meteor.call('terminology.getProviders', (error, result) => {
  console.log(result.providers);
});
```

### "CSV file not found"

Ensure `SNOMEDDescriptionsIndex.csv` is in `packages/terminology/` directory.

### "Dimension mismatch"

Rebuild index if you changed embedding providers:
```javascript
Meteor.call('terminology.rebuildIndex', { provider: 'openai' });
```

## Development

### File Structure

```
packages/terminology/
├── package.js
├── index.jsx
├── README.md
├── IMPLEMENTATION.md
├── SNOMEDDescriptionsIndex.csv
├── lib/
│   ├── collections.js
│   └── utilities.js
├── server/
│   ├── embeddings/
│   │   ├── EmbeddingProvider.js
│   │   ├── FakeProvider.js
│   │   ├── OpenAIProvider.js
│   │   ├── ClaudeProvider.js
│   │   └── OllamaProvider.js
│   ├── SnomedLoader.js
│   ├── SnomedVectorSearch.js
│   ├── methods.js
│   ├── publications.js
│   ├── McpToolIntegration.js
│   └── index.js
└── configs/
    └── settings.terminology.json
```

### Running with Fake Embeddings (for testing)

```bash
meteor run --settings configs/settings.terminology.json
```

No API keys required - will auto-fallback to fake embeddings.

### Building Vector Index

```bash
# In Meteor shell
Meteor.call('terminology.rebuildIndex', { provider: 'fake' }, console.log);
```

## License

MIT

## Authors

Clinical Meteor Development Team

## Version

0.1.0
