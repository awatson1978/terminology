# Terminology Package Implementation Plan

## Overview
Create a `packages/terminology` module with a RAG pipeline for SNOMED code validation, using HNSWLib vector search to prevent hallucinated codes. The package will load SNOMEDDescriptionsIndex.csv (~575K lines) and provide search/lookup methods, with optional MCP tool integration.

## Architecture

### 1. Package Structure
```
packages/terminology/
├── package.js                        # Atmosphere package manifest
├── index.jsx                         # Client exports
├── README.md                         # Documentation
├── IMPLEMENTATION.md                 # This file
├── SNOMEDDescriptionsIndex.csv      # SNOMED data (existing)
├── lib/
│   ├── collections.js               # SnomedConcepts collection
│   ├── utilities.js                 # Helper functions
│   └── schemas.js                   # Schema definitions
├── server/
│   ├── index.js                     # Server initialization
│   ├── methods.js                   # Meteor methods
│   ├── publications.js              # Data publications
│   ├── SnomedLoader.js              # CSV -> MongoDB loader
│   ├── SnomedVectorSearch.js        # HNSWLib vector search
│   └── embeddings/
│       ├── EmbeddingProvider.js     # Abstract provider interface
│       ├── OpenAIProvider.js        # OpenAI embeddings
│       ├── ClaudeProvider.js        # Anthropic Claude embeddings
│       ├── OllamaProvider.js        # Ollama local embeddings
│       └── FakeProvider.js          # Testing/fallback
├── client/
│   ├── TerminologyBrowserPage.jsx   # Search UI
│   ├── embeddings/
│   │   └── WebLLMProvider.js        # Browser-based embeddings
│   └── hooks/
│       └── useSnomedSearch.js       # React hook for search
└── configs/
    └── settings.terminology.json    # Example settings
```

### 2. Core Components

**Package Dependencies:**
- Meteor 3.0.4, mongo, check, webapp, ecmascript, react-meteor-data, session
- clinical:extended-api, clinical:hl7-resource-datatypes
- NPM:
  - hnswlib-node (vector index)
  - @langchain/openai (OpenAI embeddings)
  - @langchain/community (community integrations)
  - @langchain/core (core abstractions)
  - @anthropic-ai/sdk (Claude embeddings)
  - papaparse (CSV parsing)
  - (future: @mlc-ai/web-llm for browser embeddings)

**Collections:**
- `SnomedConcepts` - MongoDB collection storing conceptId, term, metadata
- Vector store: `.meteor/local/vector-stores/snomed/` (HNSWLib index files)

**Embedding Providers:**

All providers implement a common interface:
```javascript
{
  async embedText(text: string): Promise<number[]>,
  async embedBatch(texts: string[]): Promise<number[][]>,
  dimensions: number,
  providerName: string
}
```

Supported providers:
1. **OpenAI** - text-embedding-3-small/large (1536/3072 dims)
2. **Claude (Anthropic)** - Anthropic API embeddings (when available)
3. **Ollama** - Local embedding models (nomic-embed-text, all-minilm)
4. **WebLLM** - Browser-based embeddings for client-side search
5. **Fake** - Random vectors for testing/development

**Server Functionality:**
1. **CSV Loader** - Parse SNOMEDDescriptionsIndex.csv, insert into MongoDB
2. **Vector Indexer** - Generate embeddings for SNOMED terms, build HNSWLib index
3. **Search Methods** - Semantic search, exact match, fuzzy search
4. **MCP Tool** (optional) - Register `searchSnomedCodes` tool with MCP server
5. **Embedding Provider Management** - Auto-detect and initialize available providers

**Client Functionality:**
- Sidebar workflow: "Terminology Browser"
- Route: `/terminology` - search interface
- React hook: `useSnomedSearch()` for component integration
- WebLLM support for browser-based semantic search (offline capable)

## 3. Implementation Steps

### Phase 1: Package Scaffold
1. Create package.js with dependencies
2. Create index.jsx with route/sidebar exports
3. Create lib/collections.js (SnomedConcepts collection)
4. Create lib/utilities.js (helper functions)
5. Create lib/schemas.js (SimpleSchema definitions when available)
6. Create server/index.js (initialization)

### Phase 2: Embedding Provider Architecture
7. Create server/embeddings/EmbeddingProvider.js
   - Abstract base class/interface
   - Common methods: embedText, embedBatch, getDimensions
   - Error handling and fallback logic

8. Create server/embeddings/OpenAIProvider.js
   - Use @langchain/openai
   - Support text-embedding-3-small (default), text-embedding-3-large
   - Configuration via OPENAI_API_KEY environment variable

9. Create server/embeddings/ClaudeProvider.js
   - Use @anthropic-ai/sdk
   - Implement embeddings API (may need workaround if not directly available)
   - Configuration via ANTHROPIC_API_KEY environment variable
   - Note: If Anthropic doesn't offer embeddings API, use Claude for text->embedding via prompt

10. Create server/embeddings/OllamaProvider.js
    - HTTP calls to local Ollama server (default: http://localhost:11434)
    - Support models: nomic-embed-text, all-minilm, mxbai-embed-large
    - Configuration via OLLAMA_BASE_URL, OLLAMA_MODEL
    - Graceful degradation if Ollama not available

11. Create server/embeddings/FakeProvider.js
    - Random/deterministic embeddings for testing
    - Fast initialization, no external dependencies

### Phase 3: Data Loading
12. Create server/SnomedLoader.js
    - Parse CSV with papaparse (columns: conceptId, term)
    - Validate column names (conceptId, term - important for RAG)
    - Batch insert into SnomedConcepts collection (1000 records at a time)
    - Progress logging every 10,000 records
    - Configurable via settings (auto-load on startup or manual trigger)
    - Method: `terminology.loadSnomedData()`
    - Support for URL parameter (future NLM download)

### Phase 4: Vector Search (Server)
13. Create server/SnomedVectorSearch.js
    - Initialize HNSWLib vector store (pattern from mcp/server/McpLocalVectorSearch.js)
    - Auto-detect and initialize embedding provider (priority: OpenAI > Claude > Ollama > Fake)
    - Build/load vector index from MongoDB
    - Lazy initialization: build index on first search if not exists
    - Search methods:
      - `searchSemanticAsync(query, limit, threshold)` - vector similarity
      - `searchExactAsync(conceptId)` - exact code lookup
      - `searchFuzzyAsync(term, limit)` - regex text search
    - Save vector index to disk periodically

### Phase 5: Server Methods
14. Create server/methods.js (using Meteor v3 async APIs)
    - `terminology.searchSnomed({ query, limit, searchType, threshold })`
      - Unified search interface
      - searchType: 'semantic' | 'exact' | 'fuzzy' | 'hybrid'
      - Returns: { results: Array<{ conceptId, term, score }>, provider: string }
    - `terminology.lookupCode({ conceptId })`
      - Exact code lookup from MongoDB
    - `terminology.rebuildIndex({ provider })`
      - Rebuild vector index with specified provider
      - Admin-only method
    - `terminology.getStats()`
      - Collection stats (document count, index size, provider info)
    - `terminology.loadData({ force })`
      - Trigger CSV load manually
      - Admin-only method
    - All methods use check() for validation
    - All methods check this.userId for auth

15. Create server/publications.js
    - `terminology.snomedConcepts` - paginated publication
    - `terminology.searchResults` - reactive search results

### Phase 6: Client Embedding Support
16. Create client/embeddings/WebLLMProvider.js
    - Browser-based embeddings using WebLLM (future enhancement)
    - IndexedDB caching of embeddings
    - Fallback to server-side search if not available
    - Progressive enhancement pattern

17. Create client/hooks/useSnomedSearch.js
    - React hook for SNOMED search
    - Debouncing, loading states, error handling
    - Auto-detect client vs server search capability

### Phase 7: Client UI
18. Create client/TerminologyBrowserPage.jsx
    - Material-UI components (TextField, Table, Card, Tabs)
    - Search input with debounce (500ms)
    - Results table with columns: conceptId, term, score, actions
    - Search type toggle: Semantic / Exact / Fuzzy / Hybrid
    - Provider indicator badge (OpenAI/Claude/Ollama/WebLLM)
    - Dark mode support (theme-aware colors)
    - Export results to CSV
    - Pagination for large result sets

### Phase 8: MCP Integration (Optional)
19. Create server/McpToolIntegration.js (if symptomatic:mcp package is loaded)
    - Detect if MCP server is available
    - Register `searchSnomedCodes` tool
    - Tool schema:
      ```javascript
      {
        name: 'searchSnomedCodes',
        description: 'Search SNOMED CT codes using semantic search to prevent hallucinations',
        inputSchema: {
          type: 'object',
          properties: {
            query: { type: 'string', description: 'Natural language query or code to search' },
            limit: { type: 'number', default: 10 },
            threshold: { type: 'number', default: 0.7, description: 'Similarity threshold (0-1)' }
          },
          required: ['query']
        }
      }
      ```
    - Handler calls vector search methods
    - Returns FHIR-formatted results

### Phase 9: Configuration & Documentation
20. Create configs/settings.terminology.json
    ```json
    {
      "public": {
        "terminology": {
          "enabled": true,
          "showInSidebar": true,
          "enableWebLLM": false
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

21. Update README.md with:
    - Installation instructions
    - Usage examples (Meteor methods, React hook)
    - Configuration guide for each embedding provider
    - MCP tool integration guide
    - Troubleshooting section

22. Create CHANGELOG.md for version tracking

## 4. Embedding Provider Configuration

### OpenAI (Recommended for Production)
```bash
export OPENAI_API_KEY=sk-...
export SNOMED_EMBEDDING_MODEL=text-embedding-3-small  # or text-embedding-3-large
```

### Claude/Anthropic (Alternative)
```bash
export ANTHROPIC_API_KEY=sk-ant-...
```
Note: Anthropic may not have direct embeddings API. Implementation will use Claude to generate semantic vectors via prompt engineering.

### Ollama (Local/Offline)
```bash
# Install Ollama: https://ollama.ai
ollama pull nomic-embed-text
export OLLAMA_BASE_URL=http://localhost:11434
export OLLAMA_EMBEDDING_MODEL=nomic-embed-text
```

### WebLLM (Browser - Future)
Automatically enabled in browser when `enableWebLLM: true` in settings. No API keys required.

### Fake (Development/Testing)
Automatically used as fallback when no other provider is configured.

## 5. Provider Selection Logic

Server-side initialization (server/SnomedVectorSearch.js):
```javascript
function selectEmbeddingProvider(config) {
  // 1. Check explicit provider setting
  const preferredProvider = get(config, 'embeddingProvider');
  if (preferredProvider && isProviderAvailable(preferredProvider)) {
    return initializeProvider(preferredProvider);
  }

  // 2. Auto-detect based on environment variables
  if (process.env.OPENAI_API_KEY) {
    return new OpenAIProvider();
  }
  if (process.env.ANTHROPIC_API_KEY) {
    return new ClaudeProvider();
  }
  if (isOllamaRunning()) {
    return new OllamaProvider();
  }

  // 3. Fallback to fake embeddings with warning
  console.warn('No embedding provider configured, using fake embeddings');
  return new FakeProvider();
}
```

Client-side (optional WebLLM):
```javascript
async function selectClientProvider(config) {
  if (get(config, 'enableWebLLM') && isWebLLMSupported()) {
    return new WebLLMProvider();
  }
  // Fallback to server-side search via Meteor methods
  return null;
}
```

## 6. Key Design Decisions

**Column Naming:** Keep CSV columns as `conceptId,term` (validated as important for RAG functionality)

**Vector Dimensions:** Configurable per provider (OpenAI: 1536, Ollama varies)

**Startup Behavior:**
- Check if SnomedConcepts has data on server startup
- If empty AND settings.autoLoadOnStartup = true, trigger CSV load
- Load/build vector index on first search (lazy initialization)
- Log provider selection and initialization

**Search Methods:**
- **Semantic:** Vector similarity search (primary use case, prevents hallucinations)
- **Exact:** MongoDB query on conceptId field
- **Fuzzy:** MongoDB $regex search on term field (case-insensitive)
- **Hybrid:** Combine exact + semantic, merge and deduplicate results

**Future-Proofing:**
- SnomedLoader accepts URL parameter for NLM download capability
- Metadata field in collection for tracking data source/version/timestamp
- CSV can be deprecated when NLM pipeline is implemented
- Provider architecture allows adding new embedding models easily

**Performance Considerations:**
- Batch embeddings during index build (100 terms at a time)
- Cache embeddings in MongoDB (optional future enhancement)
- Lazy load vector index (build on first search if needed)
- Periodic index saves (every 1000 insertions or 10% probability)

## 7. Testing Strategy

### Manual Testing
1. Load CSV: `Meteor.call('terminology.loadData')` - verify 575K records
2. Search semantic: "diabetes mellitus" - expect relevant SNOMED codes
3. Search exact: "73211009" - expect exact code match
4. Search fuzzy: "diabet" - expect partial matches
5. Test each provider (OpenAI, Ollama, Fake)
6. Test MCP tool via Claude Desktop

### Automated Testing (when Meteor 3 test framework stable)
- Unit tests for each embedding provider
- CSV loader tests with sample data
- Vector search accuracy tests
- Method validation tests

### Integration Testing
- Test with existing mcp package
- Test sidebar navigation
- Test UI search functionality
- Test provider failover

## 8. Environment Variables

```bash
# General settings
SNOMED_AUTO_LOAD=true              # Auto-load CSV on startup
SNOMED_VECTOR_PATH=...             # Custom vector store path
SNOMED_EMBEDDING_PROVIDER=openai   # openai|claude|ollama|fake

# OpenAI
OPENAI_API_KEY=sk-...
SNOMED_EMBEDDING_MODEL=text-embedding-3-small

# Anthropic/Claude
ANTHROPIC_API_KEY=sk-ant-...

# Ollama
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_EMBEDDING_MODEL=nomic-embed-text

# WebLLM (client-side)
ENABLE_WEBLLM=true
```

## 9. Success Criteria

✅ CSV loads into MongoDB collection (~575K records)
✅ Vector index builds successfully with multiple providers
✅ Provider auto-detection and failover works
✅ Semantic search returns relevant SNOMED codes (no hallucinations)
✅ Exact code lookup works
✅ Fuzzy/hybrid search works
✅ MCP tool registers and responds to queries
✅ UI is responsive and theme-aware
✅ React hook provides clean component integration
✅ Follows packages/reference-app patterns
✅ Uses Meteor v3 async APIs throughout (findAsync, insertAsync, etc.)
✅ OpenAI, Claude, Ollama, and Fake providers all functional
✅ WebLLM stub exists for future enhancement

## 10. Future Enhancements

1. **NLM Download Pipeline:** Automated download and processing of official SNOMED CT releases from National Library of Medicine
2. **WebLLM Full Implementation:** Complete browser-based embeddings for offline capability
3. **Embedding Caching:** Store embeddings in MongoDB for faster rebuilds
4. **SNOMED Hierarchy:** Load and support SNOMED concept relationships
5. **Multi-terminology Support:** Extend to LOINC, RxNorm, ICD-10
6. **Advanced Search:** Boolean operators, filters by semantic type
7. **Usage Analytics:** Track search patterns, popular codes
8. **Real-time Updates:** Support incremental SNOMED updates without full reload

## 11. Implementation Order (Recommended)

**Sprint 1 (Core Functionality):**
- Steps 1-6: Package scaffold and collections
- Steps 7, 11: Base provider interface + Fake provider
- Steps 12-13: CSV loader + basic vector search with Fake provider
- Step 14: Basic server methods (search, lookup)
- Manual testing with fake embeddings

**Sprint 2 (Production Providers):**
- Steps 8-10: OpenAI, Claude, Ollama providers
- Step 14: Complete all server methods
- Step 15: Publications
- Testing with real embedding providers

**Sprint 3 (UI):**
- Steps 17-18: Client hooks and UI
- Dark mode theming
- User testing and refinements

**Sprint 4 (MCP & Polish):**
- Step 19: MCP integration
- Steps 20-22: Documentation and configuration
- Performance optimization
- Final testing and deployment

**Future Sprint (WebLLM):**
- Step 16: WebLLM client-side provider
- Browser caching and offline support
