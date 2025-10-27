// packages/terminology/server/McpToolIntegration.js

import { Meteor } from 'meteor/meteor';
import { SnomedVectorSearch } from './SnomedVectorSearch.js';
import { get } from 'lodash';

// =============================================================================
// MCP TOOL INTEGRATION
// =============================================================================

/**
 * Register SNOMED search tool with MCP server
 * Only runs if symptomatic:mcp package is available
 */
export const registerSnomedMcpTool = function() {
  // Check if MCP server is available
  if (!Package['symptomatic:mcp']) {
    console.log('MCP package not available, skipping SNOMED tool registration');
    return false;
  }

  try {
    const { McpServer } = Package['symptomatic:mcp'];

    if (!McpServer || !McpServer.instance) {
      console.log('MCP server instance not available');
      return false;
    }

    const mcpServer = McpServer.instance;

    console.log('Registering SNOMED search tool with MCP server...');

    // Get original handlers
    const originalHandlers = {
      toolsList: mcpServer._handlers?.get('tools/list'),
      toolsCall: mcpServer._handlers?.get('tools/call')
    };

    // Extend tools list handler
    mcpServer.setRequestHandler('tools/list', async function(request) {
      // Get original tools list
      const result = originalHandlers.toolsList ?
        await originalHandlers.toolsList(request) :
        { tools: [] };

      // Add SNOMED search tool
      result.tools.push({
        name: 'searchSnomedCodes',
        description: 'Search SNOMED CT codes using semantic vector search to prevent hallucinations. Returns accurate medical codes with similarity scores.',
        inputSchema: {
          type: 'object',
          properties: {
            query: {
              type: 'string',
              description: 'Natural language query or medical term to search for (e.g., "diabetes mellitus", "chest pain")'
            },
            limit: {
              type: 'number',
              description: 'Maximum number of results to return',
              default: 10,
              minimum: 1,
              maximum: 50
            },
            threshold: {
              type: 'number',
              description: 'Similarity threshold (0-1). Higher = more strict matching',
              default: 0.7,
              minimum: 0,
              maximum: 1
            },
            searchType: {
              type: 'string',
              description: 'Search method: semantic (default), exact, fuzzy, or hybrid',
              enum: ['semantic', 'exact', 'fuzzy', 'hybrid'],
              default: 'semantic'
            }
          },
          required: ['query']
        }
      });

      return result;
    });

    // Extend tool call handler
    mcpServer.setRequestHandler('tools/call', async function(request) {
      const { name, arguments: args } = request.params;

      if (name === 'searchSnomedCodes') {
        return await handleSnomedSearch(args);
      }

      // Fall back to original handler
      if (originalHandlers.toolsCall) {
        return await originalHandlers.toolsCall(request);
      }

      throw new Error(`Unknown tool: ${name}`);
    });

    console.log('SNOMED MCP tool registered successfully');
    return true;

  } catch (error) {
    console.error('Failed to register SNOMED MCP tool:', error.message);
    return false;
  }
};

/**
 * Handle SNOMED search requests from MCP
 * @param {Object} args - Search arguments
 * @returns {Promise<Object>} MCP-formatted response
 */
async function handleSnomedSearch(args) {
  try {
    const query = get(args, 'query', '');
    const limit = get(args, 'limit', 10);
    const threshold = get(args, 'threshold', 0.7);
    const searchType = get(args, 'searchType', 'semantic');

    if (!query) {
      return {
        content: [{
          type: 'text',
          text: 'Error: query parameter is required'
        }],
        isError: true
      };
    }

    // Ensure vector search is initialized
    if (!SnomedVectorSearch.initialized) {
      await SnomedVectorSearch.initialize();
    }

    // Perform search based on type
    let results = [];

    switch (searchType) {
      case 'semantic':
        results = await SnomedVectorSearch.searchSemantic(query, limit, threshold);
        break;
      case 'exact':
        const exactMatch = await SnomedVectorSearch.searchExact(query);
        results = exactMatch ? [exactMatch] : [];
        break;
      case 'fuzzy':
        results = await SnomedVectorSearch.searchFuzzy(query, limit);
        break;
      case 'hybrid':
        const exact = await SnomedVectorSearch.searchExact(query);
        const semantic = await SnomedVectorSearch.searchSemantic(query, limit - 1, threshold);
        results = exact ? [exact, ...semantic] : semantic;
        break;
    }

    // Format results for MCP
    const formattedResults = formatMcpResponse(results, query, searchType);

    return {
      content: [{
        type: 'text',
        text: formattedResults
      }]
    };

  } catch (error) {
    console.error('SNOMED search error:', error);

    return {
      content: [{
        type: 'text',
        text: `Error searching SNOMED codes: ${error.message}`
      }],
      isError: true
    };
  }
}

/**
 * Format search results for MCP response
 * @param {Array} results - Search results
 * @param {string} query - Original query
 * @param {string} searchType - Search type used
 * @returns {string} Formatted text response
 */
function formatMcpResponse(results, query, searchType) {
  if (results.length === 0) {
    return `No SNOMED CT codes found for query: "${query}"`;
  }

  let response = `Found ${results.length} SNOMED CT code(s) for "${query}" (${searchType} search):\n\n`;

  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    const score = result.score ? ` (similarity: ${(result.score * 100).toFixed(1)}%)` : '';

    response += `${i + 1}. ${result.conceptId} - ${result.term}${score}\n`;
  }

  response += '\nSystem: http://snomed.info/sct\n';
  response += '\nThese codes are retrieved from a verified SNOMED CT database to prevent hallucinations.';

  return response;
}
