import type {
  AgentConnectionState,
  ChatMessage,
  CodeWalkthroughTag,
  DiffFileStatus,
} from '../../core/types.js';
import type { VoiceProviderId } from '../../core/voice.js';

export type Locale = 'en' | 'fr' | 'es';

export const SUPPORTED_LOCALES: readonly Locale[] = ['en', 'fr', 'es'];

export type GuidedTourStepId =
  | 'language'
  | 'run-next-step'
  | 'flow-diagram'
  | 'network-drawer'
  | 'agent-chat'
  | 'code-tab'
  | 'code-diff-stage';

export interface GuidedTourStepCopy {
  title: string;
  description: string;
}

export interface TranslationCatalog {
  localeNames: Record<Locale, string>;
  topBar: {
    walkthroughViewAriaLabel: string;
    liveWalkthroughTab: string;
    codeWalkthroughTab: string;
    browserNavigationAriaLabel: string;
    backButton: string;
    backTitle: string;
    forwardButton: string;
    forwardTitle: string;
    reloadButton: string;
    reloadTitle: string;
    stopLoadingButton: string;
    browserUrlAriaLabel: string;
    goButton: string;
    guidedTourButton: string;
    diagramAndChatButton: string;
    resetSessionButton: string;
    endWalkthroughButton: string;
    languageTitle: string;
    disconnectedBadge: string;
    agentStatus: Record<AgentConnectionState, string>;
  };
  emptyState: {
    tagline: string;
    heading: string;
    description: string;
    waitingRightPane: string;
  };
  viewport: {
    viewingSnapshotBanner: (stepNumber: number) => string;
    returnToLiveButton: string;
    snapshotImageAlt: (stepNumber: number) => string;
    snapshotFallbackTitle: string;
    noScreenshotCaptured: string;
    tourPreviewImageAlt: (title: string) => string;
    tourPreviewPausedMessage: string;
    liveBrowserActive: string;
    resizePanesAriaLabel: string;
    resizeChatPanelAriaLabel: string;
  };
  transport: {
    stepsAriaLabel: string;
    runNextStepButton: string;
    replayFromStartButton: string;
  };
  stepInspector: {
    noStepsDefined: string;
    stepKicker: (current: number, total: number, isPreview: boolean) => string;
    stepExecutionFailed: string;
    sendErrorToAgentButton: string;
    clearErrorButton: string;
    animatedFlowDiagramToggle: string;
    writtenExplanationToggle: string;
    noWrittenExplanation: string;
    actions: {
      gotoVerb: string;
      clickVerb: string;
      fillVerb: string;
      selectVerb: string;
      pressVerb: string;
      waitVerb: string;
      assertVerb: string;
      highlightVerb: string;
      placeholderPrefix: string;
      pressOn: (key: string, target: string) => string;
      waitFor: (target: string) => string;
      assertDetail: (state: string, target: string, textContains?: string) => string;
    };
  };
  flowDiagram: {
    svgAriaLabelFallback: string;
    selectedNodeDetailsAriaLabel: string;
    dismissButton: string;
    zoomOutAriaLabel: string;
    zoomInAriaLabel: string;
    resetZoomButton: string;
    closeDiagramButton: string;
    expandDiagramButton: string;
    expandedDialogAriaLabelFallback: string;
    modalTitleFallback: string;
  };
  networkDrawer: {
    title: string;
    summaryLabel: string;
    httpGraphqlLabel: (count: number) => string;
    noRequestsCaptured: string;
    errorStatusFallback: string;
    errorLabel: string;
    requestBodyLabel: string;
    responseBodyLabel: string;
    noBodyCaptured: string;
    webSocketsLabel: (count: number) => string;
    consoleLabel: (count: number) => string;
    codePointersLabel: (count: number) => string;
  };
  chat: {
    sectionAriaLabel: string;
    header: string;
    emptyPrompt: string;
    senders: Record<ChatMessage['sender'], string>;
    inputAriaLabel: string;
    placeholderEnded: string;
    placeholderActive: string;
    sendButton: string;
    copyMessageAriaLabel: string;
    copyCodeAriaLabel: string;
    copyButton: string;
    copiedButton: string;
  };
  linkPreview: {
    dialogAriaLabel: string;
    closeAriaLabel: string;
    fetchingPreview: string;
    unavailableFallback: string;
    noDescriptionFallback: string;
    destinationUrlLabel: string;
    openInGlassboxButton: string;
    openExternallyButton: string;
    copyLinkButton: string;
    copiedButton: string;
    closeButton: string;
  };
  diffTheme: {
    syntaxThemeAriaLabel: string;
    customizeColorsAriaLabel: string;
    colorsButton: string;
    customBadge: string;
    dialogAriaLabel: string;
    popoverSubtitle: string;
    colorInputAriaLabel: (fieldLabel: string) => string;
    hexInputAriaLabel: (fieldLabel: string) => string;
    resetPresetButton: string;
    closeButton: string;
  };
  codeWalkthrough: {
    tags: Record<Exclude<CodeWalkthroughTag, 'normal'>, string>;
    emptyHeading: string;
    emptyDescriptionBeforeCode: string;
    emptyDescriptionAfterCode: string;
    stopsRailAriaLabel: string;
    walkthroughStopsHeading: string;
    collapseRailAriaLabel: string;
    collapseRailTitle: string;
    expandRailAriaLabel: string;
    expandRailTitle: string;
    reviewedProgress: (reviewed: number, total: number) => string;
    diffCoverage: (covered: number, total: number) => string;
    fileCount: (count: number) => string;
    markStopReadTitle: string;
    markStopReadAriaLabel: (stopNumber: number) => string;
    otherMechanicalChanges: string;
    uncoveredDiffsKicker: string;
    uncoveredDiffsDescription: string;
    stopKicker: (current: number, total: number) => string;
    jumpToLiveStepButton: string;
    highlightInDiagramButton: string;
    diffLayoutAriaLabel: string;
    sideBySideButton: string;
    unifiedButton: string;
    exportMarkdownButton: string;
    exportHtmlButton: string;
    observationsLabel: string;
    drawerAriaLabel: string;
    drawerHeader: string;
    closeDrawerAriaLabel: string;
    closeDrawerButton: string;
    askAboutLinesPrompt: (file: string, lineRef: string, isOldSide: boolean) => string;
    askAboutHunkPrompt: (file: string, startLine?: number, endLine?: number) => string;
  };
  diffCard: {
    statuses: Record<DiffFileStatus, string>;
    inlineSource: string;
    endKeyword: string;
    askAboutHunkButton: string;
    binaryFileEmpty: string;
    missingHunksEmpty: string;
    noTextHunksEmpty: string;
    tableAriaLabel: (file: string, hunkNumber: number) => string;
    selectOldLineAriaLabel: (lineNumber: number) => string;
    selectNewLineAriaLabel: (lineNumber: number) => string;
    selectLineTitle: string;
    selectedLinesRegionAriaLabel: string;
    oldSidePill: string;
    selectionHint: string;
    askAboutRangeButton: (rangeLabel: string) => string;
    clearSelectionAriaLabel: string;
    clearButton: string;
  };
  tour: {
    dialogAriaLabel: string;
    stepKicker: (current: number, total: number) => string;
    closeAriaLabel: string;
    closeTitle: string;
    stepsTablistAriaLabel: string;
    goToStepAriaLabel: (stepNumber: number, title: string) => string;
    skipTourButton: string;
    backButton: string;
    finishButton: string;
    nextButton: string;
    tryItBadge: string;
    languagePickerAriaLabel: string;
    stepExecutedHint: string;
    quickActionTestInvalidPromo: string;
    steps: Record<GuidedTourStepId, GuidedTourStepCopy>;
  };
  webDemo: {
    iframeTitle: string;
    ribbonPill: string;
    ribbonText: string;
    guidedTourButton: string;
    githubLink: string;
  };
  voice: {
    optInButton: string;
    optInAriaLabel: string;
    optInTitle: string;
    masterToggleLabel: string;
    masterToggleSubtitle: string;
    enableToTestHint: string;
    uninstallLocalButton: string;
    uninstallingLocalButton: string;
    uninstallLocalDescription: string;
    controlsAriaLabel: string;
    autoPlayStartButton: string;
    autoPlayPauseButton: string;
    autoPlayStartTitle: string;
    autoPlayPauseTitle: string;
    speakButton: string;
    stopSpeakingButton: string;
    speakTitle: string;
    stopSpeakingTitle: string;
    mutedBadgeTitle: string;
    talkButton: string;
    listeningButton: string;
    transcribingButton: string;
    waitingAgentButton: string;
    talkTitle: string;
    stopListeningTitle: string;
    settingsButton: string;
    settingsTitle: string;
    errorSettingsButton: string;
    dismissErrorAriaLabel: string;
    settingsDialogAriaLabel: string;
    settingsTitleHeading: string;
    closeSettingsAriaLabel: string;
    providerSectionLabel: string;
    providers: Record<
      VoiceProviderId,
      {
        title: string;
        description: string;
      }
    >;
    statusReady: string;
    statusSetupRequired: string;
    statusDesktopOnly: string;
    localSectionHeading: string;
    piperStatusLabel: string;
    whisperStatusLabel: string;
    statusInstalled: string;
    statusNotInstalled: string;
    piperVoicesLabel: string;
    installVoiceButton: (localeCode: string) => string;
    installingVoiceButton: (localeCode: string) => string;
    localEndpointLabel: string;
    localEndpointPlaceholder: string;
    localTtsModelLabel: string;
    localTtsModelPlaceholder: string;
    localSttModelLabel: string;
    localSttModelPlaceholder: string;
    saveLocalEndpointButton: string;
    cloudSectionHeading: string;
    cloudVendorLabel: string;
    openAiVendorLabel: string;
    elevenLabsVendorLabel: string;
    openAiKeyLabel: string;
    elevenLabsKeyLabel: string;
    apiKeyPlaceholder: string;
    keySavedBadge: string;
    saveKeyButton: string;
    clearKeyButton: string;
    keysStorageNote: string;
    voiceSelectLabel: string;
    voiceAutoOption: string;
    rateLabel: string;
    readRepliesAloudLabel: string;
    muteOutputLabel: string;
    testVoiceButton: string;
    testingVoiceButton: string;
    testSampleSentence: string;
    closeButton: string;
  };
}
