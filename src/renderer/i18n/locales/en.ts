import type { TranslationCatalog } from '../types.js';

export const en: TranslationCatalog = {
  localeNames: {
    en: 'English',
    fr: 'Français',
    es: 'Español',
  },
  topBar: {
    walkthroughViewAriaLabel: 'Walkthrough view',
    liveWalkthroughTab: 'Live Walkthrough',
    codeWalkthroughTab: 'Code Walkthrough',
    browserUrlAriaLabel: 'Browser URL',
    goButton: 'Go',
    guidedTourButton: 'Guided Tour',
    diagramAndChatButton: 'Diagram & Chat',
    resetSessionButton: 'Reset session',
    endWalkthroughButton: 'End walkthrough',
    languageTitle: 'Language',
    disconnectedBadge: 'Disconnected',
    agentStatus: {
      connected: 'Connected',
      waiting: 'Listening',
      paused: 'Paused',
      ended: 'Ended',
    },
  },
  emptyState: {
    tagline: 'See through every PR.',
    heading: 'No active walkthrough',
    description:
      'Connect your coding agent via MCP so it can start an interactive Glassbox walkthrough of your branch or pull request.',
    waitingRightPane: 'Waiting for an agent walkthrough session…',
  },
  viewport: {
    viewingSnapshotBanner: (stepNumber) => `Viewing Step ${stepNumber} snapshot`,
    returnToLiveButton: 'Return to Live',
    snapshotImageAlt: (stepNumber) => `Step ${stepNumber} snapshot`,
    snapshotFallbackTitle: 'Step snapshot',
    noScreenshotCaptured: 'No screenshot captured for this step.',
    tourPreviewImageAlt: (title) => `${title} preview`,
    tourPreviewPausedMessage: 'Live browser paused while the guided tour is open.',
    liveBrowserActive: 'Live browser active',
    resizePanesAriaLabel: 'Resize panes',
    resizeChatPanelAriaLabel: 'Resize chat panel',
  },
  transport: {
    stepsAriaLabel: 'Walkthrough steps',
    runNextStepButton: 'Run next step',
    replayFromStartButton: 'Replay from Step 1',
  },
  stepInspector: {
    noStepsDefined: 'No walkthrough steps defined.',
    stepKicker: (current, total, isPreview) =>
      `Step ${current} of ${total}${isPreview ? ' · Preview' : ''}`,
    stepExecutionFailed: 'Step execution failed.',
    sendErrorToAgentButton: 'Send error to agent',
    animatedFlowDiagramToggle: 'Animated Flow Diagram',
    writtenExplanationToggle: 'Written Explanation',
    noWrittenExplanation: 'No detailed written explanation for this step.',
    actions: {
      gotoVerb: 'Go to',
      clickVerb: 'Click',
      fillVerb: 'Fill',
      selectVerb: 'Select',
      pressVerb: 'Press',
      waitVerb: 'Wait',
      assertVerb: 'Assert',
      highlightVerb: 'Highlight',
      placeholderPrefix: 'placeholder',
      pressOn: (key, target) => `${key} on ${target}`,
      waitFor: (target) => `for ${target}`,
      assertDetail: (state, target, textContains) =>
        `${state} ${target}${textContains ? ` containing "${textContains}"` : ''}`,
    },
  },
  flowDiagram: {
    svgAriaLabelFallback: 'Architecture flow diagram',
    selectedNodeDetailsAriaLabel: 'Selected node details',
    dismissButton: 'Dismiss',
    zoomOutAriaLabel: 'Zoom out',
    zoomInAriaLabel: 'Zoom in',
    resetZoomButton: 'Reset zoom',
    closeDiagramButton: 'Close diagram',
    expandDiagramButton: 'Expand diagram',
    expandedDialogAriaLabelFallback: 'Expanded Flow Diagram',
    modalTitleFallback: 'Flow Diagram',
  },
  networkDrawer: {
    title: 'Backend & Network',
    summaryLabel: 'Summary',
    httpGraphqlLabel: (count) => `HTTP / GraphQL (${count})`,
    noRequestsCaptured: 'No requests captured for this step.',
    errorStatusFallback: 'ERR',
    errorLabel: 'Error',
    requestBodyLabel: 'Request Body',
    responseBodyLabel: 'Response Body',
    noBodyCaptured: 'No body captured.',
    webSocketsLabel: (count) => `WebSockets (${count})`,
    consoleLabel: (count) => `Console (${count})`,
    codePointersLabel: (count) => `Code Pointers (${count})`,
  },
  chat: {
    sectionAriaLabel: 'Agent chat',
    header: 'Agent Chat',
    emptyPrompt: 'Ask a question about this step or request a plan edit.',
    senders: {
      user: 'You',
      agent: 'Agent',
      system: 'System',
    },
    inputAriaLabel: 'Message agent',
    placeholderEnded: 'Walkthrough ended',
    placeholderActive: 'Ask the agent about this step…',
    sendButton: 'Send',
  },
  codeWalkthrough: {
    tags: {
      'key-change': 'Key change',
      context: 'Context',
    },
    emptyHeading: 'No code walkthrough attached',
    emptyDescriptionBeforeCode: 'Ask your coding agent to call ',
    emptyDescriptionAfterCode:
      ' to attach a narrative side-by-side diff walkthrough to this session.',
    stopsRailAriaLabel: 'Code walkthrough stops',
    walkthroughStopsHeading: 'Walkthrough Stops',
    collapseRailAriaLabel: 'Collapse stops rail',
    collapseRailTitle: 'Toggle stops rail ([)',
    expandRailAriaLabel: 'Expand stops rail',
    expandRailTitle: 'Show stops rail ([)',
    reviewedProgress: (reviewed, total) => `${reviewed}/${total} reviewed`,
    diffCoverage: (covered, total) => `Diff coverage: ${covered}/${total} files covered`,
    fileCount: (count) => `${count} ${count === 1 ? 'file' : 'files'}`,
    markStopReadTitle: 'Mark stop as read (r)',
    markStopReadAriaLabel: (stopNumber) => `Mark stop ${stopNumber} as read`,
    otherMechanicalChanges: 'Other / Mechanical Changes',
    uncoveredDiffsKicker: 'Uncovered Diffs',
    uncoveredDiffsDescription:
      'Changed files or hunks not assigned to a narrative walkthrough stop.',
    stopKicker: (current, total) => `Stop ${current} of ${total}`,
    jumpToLiveStepButton: 'Jump to Live Step',
    highlightInDiagramButton: 'Highlight in Diagram',
    diffLayoutAriaLabel: 'Diff layout',
    sideBySideButton: 'Side-by-side',
    unifiedButton: 'Unified',
    exportMarkdownButton: 'Export Markdown',
    exportHtmlButton: 'Export HTML',
    observationsLabel: 'Observations:',
    drawerAriaLabel: 'Diagram and Agent Chat',
    drawerHeader: 'Diagram & Chat',
    closeDrawerAriaLabel: 'Close Diagram and Chat drawer',
    closeDrawerButton: 'Close',
    askAboutLinesPrompt: (file, lineRef, isOldSide) =>
      `Regarding ${file}:${lineRef}${isOldSide ? ' (old)' : ''}: `,
    askAboutHunkPrompt: (file, startLine, endLine) => {
      const rangePart =
        startLine !== undefined || endLine !== undefined
          ? ` (lines ${startLine ?? 1}-${endLine ?? 'end'})`
          : '';
      return `Regarding ${file}${rangePart}: `;
    },
  },
  diffCard: {
    statuses: {
      modified: 'Modified',
      added: 'Added',
      deleted: 'Deleted',
      renamed: 'Renamed',
      binary: 'Binary',
    },
    inlineSource: 'Inline',
    endKeyword: 'end',
    askAboutHunkButton: 'Ask agent about this hunk',
    binaryFileEmpty: 'Binary file changed (no text diff available).',
    missingHunksEmpty: 'No matching diff hunks found for this reference.',
    noTextHunksEmpty: 'No text hunks changed.',
    tableAriaLabel: (file, hunkNumber) => `${file} diff hunk ${hunkNumber}`,
    selectOldLineAriaLabel: (lineNumber) => `Select old line ${lineNumber}`,
    selectNewLineAriaLabel: (lineNumber) => `Select line ${lineNumber}`,
    selectLineTitle: 'Click to select line · Shift+click or drag for range',
    selectedLinesRegionAriaLabel: 'Selected diff lines',
    oldSidePill: 'old',
    selectionHint: 'Shift+click or drag line numbers to select a range',
    askAboutRangeButton: (rangeLabel) => `Ask agent about ${rangeLabel}`,
    clearSelectionAriaLabel: 'Clear line selection',
    clearButton: 'Clear',
  },
  tour: {
    dialogAriaLabel: 'Glassbox guided tour',
    stepKicker: (current, total) => `GUIDED TOUR · STEP ${current} OF ${total}`,
    closeAriaLabel: 'Close guided tour',
    closeTitle: 'Close tour (Esc)',
    stepsTablistAriaLabel: 'Tour steps',
    goToStepAriaLabel: (stepNumber, title) => `Go to step ${stepNumber}: ${title}`,
    skipTourButton: 'Skip tour',
    backButton: 'Back',
    finishButton: 'Finish',
    nextButton: 'Next',
    tryItBadge: 'Try it',
    languagePickerAriaLabel: 'Choose language',
    stepExecutedHint: '✓ Step executed — watch the spotlight!',
    quickActionTestInvalidPromo: 'Try: "test invalid promo"',
    steps: {
      language: {
        title: 'Choose your language',
        description:
          'Switch between English, Français, and Español anytime from the top bar.',
      },
      'run-next-step': {
        title: 'Run a live step',
        description:
          'Click Run next step to watch the app update live with Ocean Blue spotlights.',
      },
      'flow-diagram': {
        title: 'Explore the animated backend flow',
        description:
          'Click any glowing node in the 5-layer diagram to inspect its file reference and notes.',
      },
      'network-drawer': {
        title: 'Inspect captured HTTP & WebSockets',
        description:
          'Click any request to expand its live JSON payload, WebSocket frames, and code pointers.',
      },
      'agent-chat': {
        title: 'Chat live with the agent',
        description:
          'Ask a question here, or trigger an off-script browser test in one click.',
      },
      'code-tab': {
        title: 'Switch to Code Walkthrough',
        description:
          'Click Code Walkthrough to review the PR diff in logical narrative order.',
      },
      'code-diff-stage': {
        title: 'Select lines like GitHub',
        description:
          'Click or Shift+click any line numbers to ask the agent about those exact lines.',
      },
    },
  },
  webDemo: {
    iframeTitle: 'Acme Cloud Express Checkout Demo',
    ribbonPill: 'Browser Demo',
    ribbonText:
      'Glassbox — Interactive Browser Demo (simulated Acme Cloud APIs & /ws fulfillment)',
    guidedTourButton: 'Guided Tour',
    githubLink: 'GitHub',
  },
};
