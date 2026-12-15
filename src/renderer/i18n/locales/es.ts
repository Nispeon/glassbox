import type { TranslationCatalog } from '../types.js';

export const es: TranslationCatalog = {
  localeNames: {
    en: 'English',
    fr: 'Français',
    es: 'Español',
  },
  topBar: {
    walkthroughViewAriaLabel: 'Vista del recorrido',
    liveWalkthroughTab: 'Recorrido en vivo',
    codeWalkthroughTab: 'Revisión de código',
    browserUrlAriaLabel: 'URL del navegador',
    goButton: 'Ir',
    guidedTourButton: 'Visita guiada',
    diagramAndChatButton: 'Diagrama y chat',
    resetSessionButton: 'Reiniciar sesión',
    endWalkthroughButton: 'Finalizar recorrido',
    languageTitle: 'Idioma',
    disconnectedBadge: 'Desconectado',
    agentStatus: {
      connected: 'Conectado',
      waiting: 'Escuchando',
      paused: 'En pausa',
      ended: 'Finalizado',
    },
  },
  emptyState: {
    tagline: 'Mira a través de cada PR.',
    heading: 'No hay ningún recorrido activo',
    description:
      'Conecta tu agente de código mediante MCP para que inicie un recorrido interactivo en Glassbox de tu rama o pull request.',
    waitingRightPane: 'Esperando una sesión de recorrido del agente…',
  },
  viewport: {
    viewingSnapshotBanner: (stepNumber) => `Viendo captura del paso ${stepNumber}`,
    returnToLiveButton: 'Volver al vivo',
    snapshotImageAlt: (stepNumber) => `Captura del paso ${stepNumber}`,
    snapshotFallbackTitle: 'Captura del paso',
    noScreenshotCaptured: 'No se capturó ninguna imagen para este paso.',
    tourPreviewImageAlt: (title) => `Vista previa: ${title}`,
    tourPreviewPausedMessage: 'Navegador en vivo en pausa mientras la visita guiada está abierta.',
    liveBrowserActive: 'Navegador en vivo activo',
    resizePanesAriaLabel: 'Redimensionar paneles',
    resizeChatPanelAriaLabel: 'Redimensionar el panel de chat',
  },
  transport: {
    stepsAriaLabel: 'Pasos del recorrido',
    runNextStepButton: 'Siguiente paso',
    replayFromStartButton: 'Repetir desde el paso 1',
  },
  stepInspector: {
    noStepsDefined: 'No hay pasos definidos en el recorrido.',
    stepKicker: (current, total, isPreview) =>
      `Paso ${current} de ${total}${isPreview ? ' · Vista previa' : ''}`,
    stepExecutionFailed: 'Falló la ejecución del paso.',
    sendErrorToAgentButton: 'Enviar error al agente',
    animatedFlowDiagramToggle: 'Diagrama de flujo animado',
    writtenExplanationToggle: 'Explicación escrita',
    noWrittenExplanation: 'No hay una explicación detallada para este paso.',
    actions: {
      gotoVerb: 'Ir a',
      clickVerb: 'Clic',
      fillVerb: 'Rellenar',
      selectVerb: 'Seleccionar',
      pressVerb: 'Pulsar',
      waitVerb: 'Esperar',
      assertVerb: 'Comprobar',
      highlightVerb: 'Resaltar',
      placeholderPrefix: 'marcador',
      pressOn: (key, target) => `${key} en ${target}`,
      waitFor: (target) => `a ${target}`,
      assertDetail: (state, target, textContains) =>
        `${state} ${target}${textContains ? ` que contenga "${textContains}"` : ''}`,
    },
  },
  flowDiagram: {
    svgAriaLabelFallback: 'Diagrama de flujo de arquitectura',
    selectedNodeDetailsAriaLabel: 'Detalles del nodo seleccionado',
    dismissButton: 'Cerrar',
    zoomOutAriaLabel: 'Alejar',
    zoomInAriaLabel: 'Acercar',
    resetZoomButton: 'Restablecer zoom',
    closeDiagramButton: 'Cerrar diagrama',
    expandDiagramButton: 'Ampliar diagrama',
    expandedDialogAriaLabelFallback: 'Diagrama de flujo ampliado',
    modalTitleFallback: 'Diagrama de flujo',
  },
  networkDrawer: {
    title: 'Backend y red',
    summaryLabel: 'Resumen',
    httpGraphqlLabel: (count) => `HTTP / GraphQL (${count})`,
    noRequestsCaptured: 'No se capturaron peticiones en este paso.',
    errorStatusFallback: 'ERR',
    errorLabel: 'Error',
    requestBodyLabel: 'Cuerpo de la petición',
    responseBodyLabel: 'Cuerpo de la respuesta',
    noBodyCaptured: 'No se capturó ningún cuerpo.',
    webSocketsLabel: (count) => `WebSockets (${count})`,
    consoleLabel: (count) => `Consola (${count})`,
    codePointersLabel: (count) => `Punteros de código (${count})`,
  },
  chat: {
    sectionAriaLabel: 'Chat con el agente',
    header: 'Chat con el agente',
    emptyPrompt: 'Haz una pregunta sobre este paso o pide modificar el plan.',
    senders: {
      user: 'Tú',
      agent: 'Agente',
      system: 'Sistema',
    },
    inputAriaLabel: 'Mensaje al agente',
    placeholderEnded: 'Recorrido finalizado',
    placeholderActive: 'Pregunta al agente sobre este paso…',
    sendButton: 'Enviar',
  },
  codeWalkthrough: {
    tags: {
      'key-change': 'Cambio clave',
      context: 'Contexto',
    },
    emptyHeading: 'No hay revisión de código adjunta',
    emptyDescriptionBeforeCode: 'Pide a tu agente que llame a ',
    emptyDescriptionAfterCode:
      ' para adjuntar una revisión de código narrativa lado a lado a esta sesión.',
    stopsRailAriaLabel: 'Paradas de la revisión de código',
    walkthroughStopsHeading: 'Paradas de la revisión',
    collapseRailAriaLabel: 'Contraer panel de paradas',
    collapseRailTitle: 'Mostrar/ocultar paradas ([)',
    expandRailAriaLabel: 'Expandir panel de paradas',
    expandRailTitle: 'Mostrar paradas ([)',
    reviewedProgress: (reviewed, total) => `${reviewed}/${total} revisadas`,
    diffCoverage: (covered, total) =>
      `Cobertura del diff: ${covered}/${total} archivos cubiertos`,
    fileCount: (count) => `${count} ${count === 1 ? 'archivo' : 'archivos'}`,
    markStopReadTitle: 'Marcar como leída (r)',
    markStopReadAriaLabel: (stopNumber) => `Marcar parada ${stopNumber} como leída`,
    otherMechanicalChanges: 'Otros / cambios mecánicos',
    uncoveredDiffsKicker: 'Diffs sin cubrir',
    uncoveredDiffsDescription:
      'Archivos o bloques modificados no asignados a una parada narrativa.',
    stopKicker: (current, total) => `Parada ${current} de ${total}`,
    jumpToLiveStepButton: 'Ir al paso en vivo',
    highlightInDiagramButton: 'Resaltar en el diagrama',
    diffLayoutAriaLabel: 'Diseño del diff',
    sideBySideButton: 'Lado a lado',
    unifiedButton: 'Unificado',
    exportMarkdownButton: 'Exportar Markdown',
    exportHtmlButton: 'Exportar HTML',
    observationsLabel: 'Observaciones:',
    drawerAriaLabel: 'Diagrama y chat con el agente',
    drawerHeader: 'Diagrama y chat',
    closeDrawerAriaLabel: 'Cerrar panel de Diagrama y chat',
    closeDrawerButton: 'Cerrar',
    askAboutLinesPrompt: (file, lineRef, isOldSide) =>
      `Sobre ${file}:${lineRef}${isOldSide ? ' (anterior)' : ''}: `,
    askAboutHunkPrompt: (file, startLine, endLine) => {
      const rangePart =
        startLine !== undefined || endLine !== undefined
          ? ` (líneas ${startLine ?? 1}-${endLine ?? 'fin'})`
          : '';
      return `Sobre ${file}${rangePart}: `;
    },
  },
  diffCard: {
    statuses: {
      modified: 'Modificado',
      added: 'Añadido',
      deleted: 'Eliminado',
      renamed: 'Renombrado',
      binary: 'Binario',
    },
    inlineSource: 'En línea',
    endKeyword: 'fin',
    askAboutHunkButton: 'Preguntar sobre este bloque',
    binaryFileEmpty: 'Archivo binario modificado (sin diff de texto disponible).',
    missingHunksEmpty: 'No se encontraron bloques de diff para esta referencia.',
    noTextHunksEmpty: 'No hay bloques de texto modificados.',
    tableAriaLabel: (file, hunkNumber) => `${file} bloque de diff ${hunkNumber}`,
    selectOldLineAriaLabel: (lineNumber) => `Seleccionar línea anterior ${lineNumber}`,
    selectNewLineAriaLabel: (lineNumber) => `Seleccionar línea ${lineNumber}`,
    selectLineTitle: 'Clic para seleccionar · Mayús+clic o arrastra para un rango',
    selectedLinesRegionAriaLabel: 'Líneas de diff seleccionadas',
    oldSidePill: 'anterior',
    selectionHint: 'Mayús+clic o arrastra los números de línea para elegir un rango',
    askAboutRangeButton: (rangeLabel) => `Preguntar sobre ${rangeLabel}`,
    clearSelectionAriaLabel: 'Limpiar selección de líneas',
    clearButton: 'Limpiar',
  },
  tour: {
    dialogAriaLabel: 'Visita guiada de Glassbox',
    stepKicker: (current, total) => `VISITA GUIADA · PASO ${current} DE ${total}`,
    closeAriaLabel: 'Cerrar visita guiada',
    closeTitle: 'Cerrar visita (Esc)',
    stepsTablistAriaLabel: 'Pasos de la visita',
    goToStepAriaLabel: (stepNumber, title) => `Ir al paso ${stepNumber}: ${title}`,
    skipTourButton: 'Omitir visita',
    backButton: 'Anterior',
    finishButton: 'Finalizar',
    nextButton: 'Siguiente',
    steps: {
      'live-viewport': {
        title: 'Navegador integrado y focos en vivo',
        description:
          'Glassbox ejecuta tu app local dentro del recorrido y dibuja focos azul océano pulsantes (con insignias numeradas) sobre los elementos de UI cambiados en la PR.',
      },
      'transport-bar': {
        title: 'Control de pasos y capturas congeladas',
        description:
          'Pulsa Siguiente paso para avanzar por el plan del agente, Repetir desde el paso 1 para reiniciar, o haz clic en cualquier paso completado para ver su captura sin perder el vivo.',
      },
      'flow-diagram': {
        title: 'Diagrama de flujo animado de 5 capas',
        description:
          'Observa la ruta del backend animarse de Browser → API → Service → DB → External en cada paso. Haz clic en nodos para ver archivos y notas, haz zoom o amplía a pantalla completa.',
      },
      'network-drawer': {
        title: 'Backend, red y punteros de código',
        description:
          'Captura automáticamente peticiones y respuestas HTTP reales, payloads JSON, tramas WebSocket, registros de consola y punteros directos al código en cada paso.',
      },
      'agent-chat': {
        title: 'Chat interactivo en vivo con el agente',
        description:
          'Haz preguntas sobre cualquier paso, lanza pruebas fuera de guion (prueba «test invalid promo» o «test express») o pide al agente que ajuste el plan en vivo.',
      },
      'view-switcher': {
        title: 'Selector Recorrido en vivo ↔ Revisión de código',
        description:
          'Alterna sin fricciones entre el recorrido en el navegador en vivo y una revisión de código narrativa a ventana completa del diff de la PR.',
      },
      'code-stops-rail': {
        title: 'Paradas narrativas y cobertura del diff',
        description:
          'Revisa los cambios en orden lógico entre múltiples archivos, con etiquetas de Cambio clave / Contexto, progreso revisado, cobertura del diff y sección para cambios mecánicos.',
      },
      'code-diff-stage': {
        title: 'Diff lado a lado y selección de líneas estilo GitHub',
        description:
          'Compara cambios lado a lado o unificados. Haz clic, Mayús+clic o arrastra números de línea para preguntar al agente sobre esas líneas exactas, o exporta a Markdown/HTML.',
      },
    },
  },
  webDemo: {
    iframeTitle: 'Demo Acme Cloud Express Checkout',
    ribbonPill: 'Demo en navegador',
    ribbonText:
      'Glassbox — Demo interactiva (APIs Acme Cloud y WebSocket /ws simulados)',
    guidedTourButton: 'Visita guiada',
    githubLink: 'GitHub',
  },
};
