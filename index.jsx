// packages/terminology/index.jsx

import React from 'react';
import { get } from 'lodash';

// Placeholder page component (will create full UI in next sprint)
function TerminologyBrowserPage() {
  return (
    <div style={{ padding: 20 }}>
      <h1>SNOMED Terminology Browser</h1>
      <p>Terminology browser UI coming soon...</p>
      <p>For now, use Meteor methods:</p>
      <ul>
        <li>Meteor.call('terminology.searchSnomed', {'{'} query: 'diabetes', searchType: 'semantic' {'}'})</li>
        <li>Meteor.call('terminology.lookupCode', {'{'} conceptId: '73211009' {'}'})</li>
        <li>Meteor.call('terminology.getStats')</li>
      </ul>
    </div>
  );
}

// Import collections and utilities
import { SnomedConcepts, TerminologyCollections } from './lib/collections.js';
import { TerminologyUtilities } from './lib/utilities.js';

// =============================================================================
// ROUTE DEFINITIONS
// =============================================================================

let DynamicRoutes = [{
  name: 'TerminologyBrowser',
  path: '/terminology',
  element: <TerminologyBrowserPage />,
  requireAuth: false,
  description: 'SNOMED CT terminology browser and search'
}];

// =============================================================================
// SIDEBAR INTEGRATION
// =============================================================================

let SidebarWorkflows = [{
  primaryText: "Terminology",
  to: '/terminology',
  iconName: 'book',
  requireAuth: false
}];

// =============================================================================
// SETTINGS INTEGRATION
// =============================================================================

// Check if package is enabled in settings
if (!get(Meteor, 'settings.public.terminology.enabled', true)) {
  DynamicRoutes = [];
  SidebarWorkflows = [];
}

// Check sidebar visibility
if (!get(Meteor, 'settings.public.terminology.showInSidebar', true)) {
  SidebarWorkflows = [];
}

// =============================================================================
// EXPORTS
// =============================================================================

export {
  // Routes
  DynamicRoutes,
  SidebarWorkflows,

  // Components
  TerminologyBrowserPage,

  // Collections
  SnomedConcepts,
  TerminologyCollections,

  // Utilities
  TerminologyUtilities
};
