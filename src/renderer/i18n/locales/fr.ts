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
    steps: {
      'live-viewport': {
        title: 'Navigateur intégré et projecteurs en direct',
        description:
          'Glassbox exécute votre application locale directement dans le parcours et affiche des projecteurs bleu océan pulsants (avec badges numérotés) sur les éléments modifiés par la PR.',
      },
      'transport-bar': {
        title: 'Contrôle des étapes et captures figées',
        description:
          'Cliquez sur Étape suivante pour dérouler le plan de l’agent, sur Rejouer depuis l’étape 1 pour recommencer, ou sur une étape passée pour revoir sa capture figée sans perdre le direct.',
      },
      'flow-diagram': {
        title: 'Diagramme de flux animé en 5 couches',
        description:
          'Suivez le chemin backend animé de Browser → API → Service → DB → External à chaque étape. Cliquez sur les nœuds pour voir les fichiers, zoomez/déplacez ou agrandissez en plein écran.',
      },
      'network-drawer': {
        title: 'Backend, réseau et pointeurs de code',
        description:
          'Capture automatiquement les requêtes/réponses HTTP réelles, charges JSON, trames WebSocket, journaux console et liens directs vers le code pour chaque étape.',
      },
      'agent-chat': {
        title: 'Chat interactif en direct avec l’agent',
        description:
          'Posez des questions sur n’importe quelle étape, lancez des tests hors scénario (essayez « test invalid promo » ou « test express ») ou demandez à l’agent de modifier le plan en direct.',
      },
      'view-switcher': {
        title: 'Bascule Parcours en direct ↔ Revue de code',
        description:
          'Passez instantanément du parcours navigateur en direct à une revue de code narrative plein écran du diff de la PR.',
      },
      'code-stops-rail': {
        title: 'Étapes narratives et couverture du diff',
        description:
          'Relisez les changements dans un ordre logique sur plusieurs fichiers, avec tags Changement clé / Contexte, suivi de relecture, couverture du diff et section pour les éditions mécaniques.',
      },
      'code-diff-stage': {
        title: 'Diff côte à côte et sélection de lignes façon GitHub',
        description:
          'Comparez en mode côte à côte ou unifié. Cliquez, Maj+cliquez ou glissez sur les numéros de ligne pour interroger l’agent précisément sur ces lignes, ou exportez en Markdown/HTML.',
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
