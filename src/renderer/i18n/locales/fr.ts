import type { TranslationCatalog } from '../types.js';

export const fr: TranslationCatalog = {
  localeNames: {
    en: 'English',
    fr: 'Français',
    es: 'Español',
  },
  topBar: {
    walkthroughViewAriaLabel: 'Vue du parcours',
    liveWalkthroughTab: 'Parcours en direct',
    codeWalkthroughTab: 'Revue de code',
    browserUrlAriaLabel: 'URL du navigateur',
    goButton: 'Aller',
    guidedTourButton: 'Visite guidée',
    diagramAndChatButton: 'Diagramme et chat',
    resetSessionButton: 'Réinitialiser',
    endWalkthroughButton: 'Terminer',
    languageTitle: 'Langue',
    disconnectedBadge: 'Déconnecté',
    agentStatus: {
      connected: 'Connecté',
      waiting: 'À l’écoute',
      paused: 'En pause',
      ended: 'Terminé',
    },
  },
  emptyState: {
    tagline: 'Voyez à travers chaque PR.',
    heading: 'Aucun parcours actif',
    description:
      'Connectez votre agent de code via MCP pour qu’il lance un parcours interactif Glassbox de votre branche ou pull request.',
    waitingRightPane: 'En attente d’une session de parcours agent…',
  },
  viewport: {
    viewingSnapshotBanner: (stepNumber) => `Aperçu figé de l’étape ${stepNumber}`,
    returnToLiveButton: 'Revenir au direct',
    snapshotImageAlt: (stepNumber) => `Capture de l’étape ${stepNumber}`,
    snapshotFallbackTitle: 'Capture d’étape',
    noScreenshotCaptured: 'Aucune capture d’écran enregistrée pour cette étape.',
    tourPreviewImageAlt: (title) => `Aperçu : ${title}`,
    tourPreviewPausedMessage: 'Navigateur en direct en pause pendant la visite guidée.',
    liveBrowserActive: 'Navigateur en direct actif',
    resizePanesAriaLabel: 'Redimensionner les panneaux',
    resizeChatPanelAriaLabel: 'Redimensionner le panneau de chat',
  },
  transport: {
    stepsAriaLabel: 'Étapes du parcours',
    runNextStepButton: 'Étape suivante',
    replayFromStartButton: "Rejouer depuis l'étape 1",
  },
  stepInspector: {
    noStepsDefined: 'Aucune étape de parcours définie.',
    stepKicker: (current, total, isPreview) =>
      `Étape ${current} sur ${total}${isPreview ? ' · Aperçu' : ''}`,
    stepExecutionFailed: 'L’exécution de l’étape a échoué.',
    sendErrorToAgentButton: 'Envoyer l’erreur à l’agent',
    animatedFlowDiagramToggle: 'Diagramme de flux animé',
    writtenExplanationToggle: 'Explication écrite',
    noWrittenExplanation: 'Aucune explication détaillée pour cette étape.',
    actions: {
      gotoVerb: 'Aller à',
      clickVerb: 'Cliquer',
      fillVerb: 'Saisir',
      selectVerb: 'Sélectionner',
      pressVerb: 'Touche',
      waitVerb: 'Attendre',
      assertVerb: 'Vérifier',
      highlightVerb: 'Mettre en avant',
      placeholderPrefix: 'indicatif',
      pressOn: (key, target) => `${key} sur ${target}`,
      waitFor: (target) => `${target}`,
      assertDetail: (state, target, textContains) =>
        `${state} ${target}${textContains ? ` contenant « ${textContains} »` : ''}`,
    },
  },
  flowDiagram: {
    svgAriaLabelFallback: 'Diagramme de flux d’architecture',
    selectedNodeDetailsAriaLabel: 'Détails du nœud sélectionné',
    dismissButton: 'Fermer',
    zoomOutAriaLabel: 'Dézoomer',
    zoomInAriaLabel: 'Zoomer',
    resetZoomButton: 'Réinitialiser le zoom',
    closeDiagramButton: 'Fermer le diagramme',
    expandDiagramButton: 'Agrandir le diagramme',
    expandedDialogAriaLabelFallback: 'Diagramme de flux agrandi',
    modalTitleFallback: 'Diagramme de flux',
  },
  networkDrawer: {
    title: 'Backend et réseau',
    summaryLabel: 'Résumé',
    httpGraphqlLabel: (count) => `HTTP / GraphQL (${count})`,
    noRequestsCaptured: 'Aucune requête capturée pour cette étape.',
    errorStatusFallback: 'ERR',
    errorLabel: 'Erreur',
    requestBodyLabel: 'Corps de la requête',
    responseBodyLabel: 'Corps de la réponse',
    noBodyCaptured: 'Aucun corps capturé.',
    webSocketsLabel: (count) => `WebSockets (${count})`,
    consoleLabel: (count) => `Console (${count})`,
    codePointersLabel: (count) => `Pointeurs de code (${count})`,
  },
  chat: {
    sectionAriaLabel: 'Chat agent',
    header: 'Chat agent',
    emptyPrompt: 'Posez une question sur cette étape ou demandez une modification du plan.',
    senders: {
      user: 'Vous',
      agent: 'Agent',
      system: 'Système',
    },
    inputAriaLabel: 'Envoyer un message à l’agent',
    placeholderEnded: 'Parcours terminé',
    placeholderActive: 'Interrogez l’agent sur cette étape…',
    sendButton: 'Envoyer',
  },
  codeWalkthrough: {
    tags: {
      'key-change': 'Changement clé',
      context: 'Contexte',
    },
    emptyHeading: 'Aucune revue de code attachée',
    emptyDescriptionBeforeCode: 'Demandez à votre agent d’appeler ',
    emptyDescriptionAfterCode:
      ' pour joindre une revue de code narrative côte à côte à cette session.',
    stopsRailAriaLabel: 'Étapes de la revue de code',
    walkthroughStopsHeading: 'Étapes de la revue',
    collapseRailAriaLabel: 'Réduire le panneau des étapes',
    collapseRailTitle: 'Afficher/masquer les étapes ([)',
    expandRailAriaLabel: 'Déplier le panneau des étapes',
    expandRailTitle: 'Afficher les étapes ([)',
    reviewedProgress: (reviewed, total) => `${reviewed}/${total} relues`,
    diffCoverage: (covered, total) =>
      `Couverture du diff : ${covered}/${total} fichiers couverts`,
    fileCount: (count) => `${count} ${count === 1 ? 'fichier' : 'fichiers'}`,
    markStopReadTitle: 'Marquer comme lu (r)',
    markStopReadAriaLabel: (stopNumber) => `Marquer l’étape ${stopNumber} comme lue`,
    otherMechanicalChanges: 'Autres / changements mécaniques',
    uncoveredDiffsKicker: 'Diffs non couverts',
    uncoveredDiffsDescription:
      'Fichiers ou blocs modifiés non rattachés à une étape narrative.',
    stopKicker: (current, total) => `Étape ${current} sur ${total}`,
    jumpToLiveStepButton: 'Aller à l’étape en direct',
    highlightInDiagramButton: 'Voir dans le diagramme',
    diffLayoutAriaLabel: 'Disposition du diff',
    sideBySideButton: 'Côte à côte',
    unifiedButton: 'Unifié',
    exportMarkdownButton: 'Exporter Markdown',
    exportHtmlButton: 'Exporter HTML',
    observationsLabel: 'Observations :',
    drawerAriaLabel: 'Diagramme et chat agent',
    drawerHeader: 'Diagramme et chat',
    closeDrawerAriaLabel: 'Fermer le panneau Diagramme et chat',
    closeDrawerButton: 'Fermer',
    askAboutLinesPrompt: (file, lineRef, isOldSide) =>
      `À propos de ${file}:${lineRef}${isOldSide ? ' (ancien)' : ''} : `,
    askAboutHunkPrompt: (file, startLine, endLine) => {
      const rangePart =
        startLine !== undefined || endLine !== undefined
          ? ` (lignes ${startLine ?? 1}-${endLine ?? 'fin'})`
          : '';
      return `À propos de ${file}${rangePart} : `;
    },
  },
  diffCard: {
    statuses: {
      modified: 'Modifié',
      added: 'Ajouté',
      deleted: 'Supprimé',
      renamed: 'Renommé',
      binary: 'Binaire',
    },
    inlineSource: 'Intégré',
    endKeyword: 'fin',
    askAboutHunkButton: 'Poser une question sur ce bloc',
    binaryFileEmpty: 'Fichier binaire modifié (aucun diff textuel disponible).',
    missingHunksEmpty: 'Aucun bloc de diff correspondant trouvé pour cette référence.',
    noTextHunksEmpty: 'Aucun bloc textuel modifié.',
    tableAriaLabel: (file, hunkNumber) => `${file} bloc de diff ${hunkNumber}`,
    selectOldLineAriaLabel: (lineNumber) => `Sélectionner l’ancienne ligne ${lineNumber}`,
    selectNewLineAriaLabel: (lineNumber) => `Sélectionner la ligne ${lineNumber}`,
    selectLineTitle: 'Cliquer pour sélectionner · Maj+clic ou glisser pour une plage',
    selectedLinesRegionAriaLabel: 'Lignes de diff sélectionnées',
    oldSidePill: 'ancien',
    selectionHint: 'Maj+clic ou glissez sur les numéros pour sélectionner une plage',
    askAboutRangeButton: (rangeLabel) => `Interroger l’agent sur ${rangeLabel}`,
    clearSelectionAriaLabel: 'Effacer la sélection de lignes',
    clearButton: 'Effacer',
  },
  tour: {
    dialogAriaLabel: 'Visite guidée Glassbox',
    stepKicker: (current, total) => `VISITE GUIDÉE · ÉTAPE ${current} SUR ${total}`,
    closeAriaLabel: 'Fermer la visite guidée',
    closeTitle: 'Fermer la visite (Échap)',
    stepsTablistAriaLabel: 'Étapes de la visite',
    goToStepAriaLabel: (stepNumber, title) => `Aller à l’étape ${stepNumber} : ${title}`,
    skipTourButton: 'Passer la visite',
    backButton: 'Précédent',
    finishButton: 'Terminer',
    nextButton: 'Suivant',
    tryItBadge: 'À vous',
    languagePickerAriaLabel: 'Choisir la langue',
    stepExecutedHint: '✓ Étape exécutée — observez le spotlight !',
    quickActionTestInvalidPromo: 'Essayer : « test invalid promo »',
    steps: {
      language: {
        title: 'Choisissez votre langue',
        description:
          'Passez entre English, Français et Español à tout moment depuis la barre du haut.',
      },
      'run-next-step': {
        title: 'Lancez une étape en direct',
        description:
          'Cliquez sur Étape suivante pour voir l’app s’animer avec les spotlights bleu océan.',
      },
      'flow-diagram': {
        title: 'Explorez le flux backend animé',
        description:
          'Cliquez sur un nœud illuminé du diagramme pour voir son fichier et ses notes.',
      },
      'network-drawer': {
        title: 'Inspectez HTTP & WebSockets',
        description:
          'Cliquez sur une requête pour déplier son payload JSON, les frames WS et le code lié.',
      },
      'agent-chat': {
        title: "Discutez en direct avec l'agent",
        description:
          'Posez une question ici ou lancez un test hors-script dans le navigateur en un clic.',
      },
      'code-tab': {
        title: 'Passez à la revue de code',
        description:
          "Cliquez sur Revue de code pour parcourir le diff de la PR dans l'ordre logique.",
      },
      'code-diff-stage': {
        title: 'Sélectionnez des lignes façon GitHub',
        description:
          "Cliquez ou Shift+cliquez sur des numéros de ligne pour interroger l'agent sur ces lignes.",
      },
    },
  },
  webDemo: {
    iframeTitle: 'Démo Acme Cloud Express Checkout',
    ribbonPill: 'Démo navigateur',
    ribbonText:
      'Glassbox — Démo interactive (APIs Acme Cloud & WebSocket /ws simulés)',
    guidedTourButton: 'Visite guidée',
    githubLink: 'GitHub',
  },
};
