/**
 * Static dictionary for hardcoded UI chrome strings.
 *
 * Shape: nested namespaces where every leaf is `{ en: string; es: string }`.
 * Flat top-level aliases (e.g. `uiStrings.save`) are assigned at the bottom
 * so existing consumers continue to work without change.
 *
 * Note on "confirm" and "create" flat aliases:
 *   The 28 original flat keys include `confirm` and `create`. These are pure
 *   LocaleValue aliases: `{ en: "Confirm", es: "Confirmar" }` and
 *   `{ en: "Create", es: "Crear" }`. The grouped sub-keys live under the
 *   renamed namespaces `confirmDialog` and `creation` respectively, avoiding
 *   the TypeScript collision that arises when a property name is declared twice.
 */

export type LocaleValue = { en: string; es: string };

// ---------------------------------------------------------------------------
// Namespace: common — generic action labels used throughout the app
// ---------------------------------------------------------------------------
const common = {
    save:           { en: "Save",           es: "Guardar" },
    cancel:         { en: "Cancel",         es: "Cancelar" },
    delete:         { en: "Delete",         es: "Eliminar" },
    edit:           { en: "Edit",           es: "Editar" },
    view:           { en: "View",           es: "Ver" },
    back:           { en: "Back",           es: "Atrás" },
    next:           { en: "Next",           es: "Siguiente" },
    remove:         { en: "Remove",         es: "Eliminar" },
    close:          { en: "Close",          es: "Cerrar" },
    dismiss:        { en: "Dismiss",        es: "Descartar" },
    refresh:        { en: "Refresh",        es: "Actualizar" },
    open:           { en: "Open",           es: "Abrir" },
    preview:        { en: "Preview",        es: "Vista previa" },
    upload:         { en: "Upload",         es: "Subir" },
    replace:        { en: "Replace",        es: "Reemplazar" },
    download:       { en: "Download",       es: "Descargar" },
    loading:        { en: "Loading...",     es: "Cargando..." },
    noResults:      { en: "No results",     es: "Sin resultados" },
    noResultsFor:   { en: "No results for", es: "Sin resultados para" },
    noRelatedItemsFound: { en: "No related items found", es: "No se encontraron elementos relacionados" },
    /**
     * Used with interpolate(): "No {{label}} yet"
     */
    noXYet:         { en: "No {{label}} yet", es: "Sin {{label}} aún" },
    unknownSize:    { en: "Unknown size",   es: "Tamaño desconocido" },
    tryDifferentSearch: { en: "Try a different search term", es: "Intenta un término diferente" },
    relatedItemsWillAppear: { en: "Related items will appear here based on your current page", es: "Los elementos relacionados aparecerán aquí según la página actual" },
    manage:         { en: "Manage",         es: "Gestionar" },
    add:            { en: "Add",            es: "Agregar" },
    pressEscToClose: { en: "Press Esc to close", es: "Presiona Esc para cerrar" },
    searchOrJumpTo: { en: "Search or jump to...", es: "Buscar o ir a..." },
    loadingRelatedItems: { en: "Loading related items...", es: "Cargando elementos relacionados..." },
    // --- Phase 9.5 additions ---
    /** An empty home box, and one that lists what comes next */
    noItemsFound:   { en: "No items found", es: "No se encontraron elementos" },
    noUpcomingItems: { en: "No upcoming items", es: "No hay próximos elementos" },
    /** Under the number of a home box that counts */
    totalItems:     { en: "Total items",    es: "Elementos en total" },
    allItems:       { en: "All items",      es: "Todos los elementos" },
    clear:          { en: "Clear",          es: "Limpiar" },
    clearAll:       { en: "Clear all",      es: "Limpiar todo" },
    dialog:         { en: "Dialog",         es: "Diálogo" },
    item:           { en: "Item",           es: "Elemento" },
    language:       { en: "Language",       es: "Idioma" },
    loadFailed:        { en: "We couldn't load this information",       es: "No pudimos cargar esta información" },
    loadFailedHint:    { en: "Check your connection and try again.",    es: "Revisa tu conexión e inténtalo de nuevo." },
    mine:           { en: "Mine",           es: "Mío" },
    /**
     * Used with interpolate(): "New {{singularName}}"
     */
    newPrefix:      { en: "New {{singularName}}", es: "Nuevo {{singularName}}" },
    noItemToShow:   { en: "There's no item to show here", es: "No hay elementos para mostrar" },
    nothingHere:    { en: "Nothing here",   es: "Nada aquí" },
    panel:          { en: "Panel",          es: "Panel" },
    past:           { en: "Past",           es: "Pasado" },
    previous:       { en: "Previous",       es: "Anterior" },
    refreshFailed:     { en: "We couldn't refresh this information",    es: "No pudimos actualizar esta información" },
    refreshFailedHint: { en: "You are seeing what was loaded earlier.", es: "Estás viendo lo que se cargó antes." },
    retry:             { en: "Retry",                                   es: "Reintentar" },
    saving:         { en: "Saving...",      es: "Guardando..." },
    search:         { en: "Search",         es: "Buscar" },
    switchToDarkMode:  { en: "Switch to dark mode",  es: "Cambiar a modo oscuro" },
    switchToLightMode: { en: "Switch to light mode", es: "Cambiar a modo claro" },
    unknownUser:    { en: "Unknown User",   es: "Usuario desconocido" },
    /**
     * Used by SaveStatusIndicator — "You have unsaved changes"
     * Decision: placed in `common` (not a separate `indicators` namespace)
     * because it's a generic UX string reusable outside the indicator widget.
     */
    unsavedChanges: { en: "You have unsaved changes", es: "Tienes cambios sin guardar" },
    upcoming:       { en: "Upcoming",       es: "Próximos" },
    user:           { en: "User",           es: "Usuario" },
};

// ---------------------------------------------------------------------------
// Namespace: forms — labels, placeholders, and messages used in form controls
// ---------------------------------------------------------------------------
const forms = {
    selectAnOption:     { en: "Select an option...",   es: "Selecciona una opción..." },
    searchOptions:      { en: "Search options...",     es: "Buscar opciones..." },
    noOptionsFound:     { en: "No options found",      es: "No se encontraron opciones" },
    amountPlaceholder:  { en: "AMOUNT",                es: "MONTO" },
    filterBy:           { en: "Filter by",             es: "Filtrar por" },
    email:              { en: "Email",                 es: "Correo electrónico" },
    emailPlaceholder:   { en: "you@example.com",       es: "tú@ejemplo.com" },
    presetName:         { en: "Preset Name",           es: "Nombre del preset" },
    presetNamePlaceholder: { en: "e.g., High Priority Tasks", es: "ej., Tareas de alta prioridad" },
    setAsDefault:       { en: "Set as default preset", es: "Establecer como preset predeterminado" },
    currentFilters:     { en: "Current Filters:",      es: "Filtros actuales:" },
    noFiltersApplied:   { en: "No filters applied",    es: "Sin filtros aplicados" },
    required:           { en: "Required",              es: "Requerido" },
    optional:           { en: "Optional",              es: "Opcional" },
    /** In place of the name of a record this person may not see */
    notVisibleToYou:    { en: "Not visible to you",    es: "No visible para ti" },
    /** A needed field was left empty. Uses interpolate(): the field's label */
    fieldRequired:      { en: "{{field}} is required", es: "El campo {{field}} es obligatorio" },
    /** Heading above the fields that failed validation */
    validationError:    { en: "Validation Error",      es: "Error de validación" },
    savedTypeToReplace: { en: "Saved. Type a new value to replace it", es: "Guardado. Escribe un valor nuevo para reemplazarlo" },
    orContinueWith:     { en: "or continue with",      es: "o continuar con" },
};

// ---------------------------------------------------------------------------
// Namespace: confirmDialog — confirmation modal defaults
// (renamed from "confirm" to avoid TypeScript collision with the flat alias)
// ---------------------------------------------------------------------------
const confirmNs = {
    areYouSure:       { en: "Are you sure?",                                    es: "¿Estás seguro?" },
    areYouSureDelete: { en: "Are you sure you want to delete this item?",       es: "¿Estás seguro de que deseas eliminar este elemento?" },
    cannotBeUndone:   { en: "This action cannot be undone.",                    es: "Esta acción no se puede deshacer." },
    confirm:          { en: "Confirm",                                          es: "Confirmar" },
    // --- Phase 9.5 additions ---
    deleteComment:    { en: "Delete this comment?",                             es: "¿Eliminar este comentario?" },
    deleteThisFile:   { en: "Delete this file?",                                es: "¿Eliminar este archivo?" },
    deleteThisPreset: { en: "Delete this preset?",                              es: "¿Eliminar este preset?" },
    noCancel:         { en: "No, cancel",                                       es: "No, cancelar" },
    yesImSure:        { en: "Yes, I'm sure",                                    es: "Sí, estoy seguro" },
};

// ---------------------------------------------------------------------------
// Namespace: creation — creation / bulk-create labels
// (renamed from "create" to avoid TypeScript collision with the flat alias)
// ---------------------------------------------------------------------------
const createNs = {
    arrayEmpty:              { en: "The array is empty. Add at least one item.", es: "El array está vacío. Agrega al menos un elemento." },
    bulkCreate:              { en: "Bulk create",  es: "Creación masiva" },
    /**
     * Used with interpolate(): "Bulk Create {{pluralName}}"
     */
    bulkCreateTitle:         { en: "Bulk Create {{pluralName}}",                es: "Creación masiva de {{pluralName}}" },
    /**
     * Used with interpolate(): "Paste a JSON array or upload a CSV file of {{pluralName}}. Maximum {{max}} items per submission."
     */
    bulkCreateSubtitle:      { en: "Paste a JSON array or upload a CSV file of {{pluralName}}. Maximum {{max}} items per submission.", es: "Pega un array JSON o sube un archivo CSV de {{pluralName}}. Máximo {{max}} elementos por envío." },
    bulkCreateFailed:        { en: "Bulk create failed.",                        es: "La creación masiva falló." },
    /**
     * Used with interpolate(): "Bulk create complete: {{succeeded}} created, {{failed}} failed."
     */
    bulkCreateComplete:      { en: "Bulk create complete: {{succeeded}} created, {{failed}} failed.", es: "Creación masiva completa: {{succeeded}} creados, {{failed}} fallidos." },
    clickToSelectCsv:        { en: "Click to select a .csv file",               es: "Haz clic para seleccionar un archivo .csv" },
    create:                  { en: "Create",       es: "Crear" },
    createNew:               { en: "Create new",   es: "Crear nuevo" },
    created:                 { en: "created",      es: "creados" },
    csvFile:                 { en: "CSV File",     es: "Archivo CSV" },
    /**
     * Used with interpolate(): "CSV parse error: {{message}}"
     */
    csvParseError:           { en: "CSV parse error: {{message}}",              es: "Error al parsear CSV: {{message}}" },
    downloadCsvTemplate:     { en: "Download CSV Template",                     es: "Descargar plantilla CSV" },
    downloadCsvTemplateAriaLabel: { en: "Download CSV template file",            es: "Descargar archivo de plantilla CSV" },
    everyElementMustBeObject:{ en: "Every element in the array must be a plain object ({...}).", es: "Cada elemento del array debe ser un objeto simple ({...})." },
    failed:                  { en: "failed",       es: "fallidos" },
    /**
     * Used with interpolate(): "Go to {{pluralName}}"
     */
    goTo:                    { en: "Go to {{pluralName}}",                      es: "Ir a {{pluralName}}" },
    invalidJsonArray:        { en: "Invalid JSON. Please paste a valid JSON array.", es: "JSON inválido. Por favor pega un array JSON válido." },
    invalidJsonMustBeArray:  { en: "JSON must be an array (e.g. [{...}, {...}]).", es: "El JSON debe ser un array (ej. [{...}, {...}])." },
    jsonInput:               { en: "JSON Input",   es: "Entrada JSON" },
    jsonInputAriaLabel:      { en: "JSON array input for bulk creation",          es: "Entrada de arreglo JSON para creación masiva" },
    noDataRows:              { en: "No data rows found. Add at least one item.", es: "No se encontraron filas de datos. Agrega al menos un elemento." },
    /**
     * Used with interpolate(): "Preview — {{count}} row{{plural}} parsed. Rows with errors will still be submitted; the server is authoritative."
     * Note: plural suffix handled in component.
     */
    previewParsedRows:       { en: "Preview — {{count}} row{{plural}} parsed. Rows with errors will still be submitted; the server is authoritative.", es: "Vista previa — {{count}} fila{{plural}} procesada{{plural}}. Las filas con errores igualmente se enviarán; el servidor es la autoridad." },
    preview:                 { en: "Preview",      es: "Vista previa" },
    results:                 { en: "Results:",     es: "Resultados:" },
    /**
     * Used with interpolate(): "Row {{n}}:"
     */
    row:                     { en: "Row {{n}}:",   es: "Fila {{n}}:" },
    rowCreated:              { en: "Created",      es: "Creado" },
    rowsWithErrors:          { en: "Rows with errors will still be submitted; the server is authoritative.", es: "Las filas con errores igualmente se enviarán; el servidor es la autoridad." },
    showJsonExample:         { en: "Show JSON Example",                         es: "Mostrar ejemplo JSON" },
    showJsonExampleAriaLabel: { en: "Populate textarea with example JSON rows",   es: "Rellenar el área de texto con filas JSON de ejemplo" },
    singleItem:              { en: "Single item",  es: "Elemento individual" },
    /**
     * Used with interpolate(): "Submit ({{count}} items)"
     */
    submitWithCount:         { en: "Submit ({{count}} items)",                  es: "Enviar ({{count}} elementos)" },
    submit:                  { en: "Submit",       es: "Enviar" },
    switchToJson:            { en: "Switch to JSON",                            es: "Cambiar a JSON" },
    /**
     * Used with interpolate(): "Too many items ({{count}}). Maximum allowed is {{max}}."
     */
    tooManyItems:            { en: "Too many items ({{count}}). Maximum allowed is {{max}}.", es: "Demasiados elementos ({{count}}). El máximo permitido es {{max}}." },
    unexpectedError:         { en: "Unexpected error during submission.",        es: "Error inesperado durante el envío." },
    unrecognizedColumnAriaLabel: { en: "unrecognized column",                      es: "columna no reconocida" },
    unrecognizedColumns:     { en: "Unrecognized columns (will be ignored):",   es: "Columnas no reconocidas (serán ignoradas):" },
    unrecognizedColumnTitle: { en: "This CSV column does not match any config field and will be ignored", es: "Esta columna del CSV no coincide con ningún campo de configuración y será ignorada" },
    uploadCsv:               { en: "Upload CSV",   es: "Subir CSV" },
    uploadCsvAriaLabel:      { en: "Upload a CSV file",                         es: "Subir un archivo CSV" },
};

// ---------------------------------------------------------------------------
// Namespace: nav — navigation labels in the sidebar and topbar
// ---------------------------------------------------------------------------
const nav = {
    acceptInviteConfirm:     { en: "Yes, I want to join",      es: "Sí, quiero unirme" },
    accountSettings:         { en: "Account Settings",         es: "Configuración de cuenta" },
    allMembers:              { en: "All members",              es: "Todos los miembros" },
    createWorkspaceConfirm:  { en: "Yes, I want my own workspace", es: "Sí, quiero mi propio espacio de trabajo" },
    dashboard:               { en: "Dashboard",                es: "Panel de control" },
    home:                    { en: "Home",                     es: "Inicio" },
    inviteModalTitle:        { en: "You have been invited to a new workspace, feel like joining?", es: "Has sido invitado a un nuevo espacio de trabajo, ¿te gustaría unirte?" },
    jumpTo:                  { en: "Jump to...",               es: "Saltar a..." },
    jumpToSection:           { en: "Jump to Section",          es: "Saltar a sección" },
    languageSelection:       { en: "Language selection",       es: "Selección de idioma" },
    loadingWorkspace:        { en: "Loading workspace...",     es: "Cargando espacio de trabajo..." },
    manageWorkspace:         { en: "Manage workspace",         es: "Gestionar espacio" },
    manageYourWorkspace:     { en: "Manage your workspace",    es: "Gestiona tu espacio de trabajo" },
    memberFilter:            { en: "Member filter",            es: "Filtro de miembros" },
    navigateToSection:       { en: "Navigate to section",      es: "Ir a la sección" },
    newWorkspace:            { en: "Create new workspace",     es: "Crear nuevo espacio" },
    none:                    { en: "None",                     es: "Ninguno" },
    noWorkspaceWelcome:      { en: "Welcome to your dashboard, we've noticed that you don't have any workspace, do you want to create one?", es: "Bienvenido a tu panel de control. Notamos que no tienes ningún espacio de trabajo, ¿quieres crear uno?" },
    openQuickNavigation:     { en: "Open quick navigation",    es: "Abrir navegación rápida" },
    parentOf:                { en: "Parent",                   es: "Padre" },
    billingAdmin:            { en: "Billing operations",       es: "Operaciones de facturación" },
    queueManagement:         { en: "Queue management",         es: "Gestión de cola" },
    relatedTo:               { en: "Related to",               es: "Relacionado con" },
    selectOptionFromSidebar: { en: "Select an option from the sidebar to get started", es: "Selecciona una opción del menú lateral para comenzar" },
    selectWorkspace:         { en: "Select workspace",         es: "Seleccionar espacio" },
    siblingOf:               { en: "Sibling",                  es: "Hermano" },
    systemAdmin:             { en: "System admin",             es: "Admin del sistema" },
    timeline:                { en: "Timeline",                  es: "Línea de tiempo" },
    timelineItem:            { en: "Timeline item",             es: "Elemento de línea de tiempo" },
    toggleNavigationMenu:    { en: "Toggle navigation menu",   es: "Alternar menú de navegación" },
    /**
     * Used with interpolate(): "User menu for {{name}}"
     */
    userMenuFor:             { en: "User menu for {{name}}",   es: "Menú de usuario para {{name}}" },
    viewAll:                 { en: "View All",                 es: "Ver todo" },
    welcomeToDashboard:      { en: "Welcome to your dashboard", es: "Bienvenido a tu panel de control" },
    workspace:               { en: "Workspace",               es: "Espacio de trabajo" },
    workspaces:              { en: "Workspaces",              es: "Espacios de trabajo" },
};

// ---------------------------------------------------------------------------
// Namespace: notifications — notification dropdown chrome strings
// ---------------------------------------------------------------------------
const notifications = {
    /**
     * Used with interpolate(): "Delete notification: {{title}}"
     */
    deleteNotificationLabel: { en: "Delete notification: {{title}}", es: "Eliminar notificación: {{title}}" },
    markAllRead:             { en: "Mark all read",                  es: "Marcar todo como leído" },
    markAllReadFailed:       { en: "Could not mark all notifications as read", es: "No se pudieron marcar todas las notificaciones como leídas" },
    nNew:                    { en: "new",                            es: "nuevas" },
    noNotificationsYet:      { en: "No notifications yet",           es: "Sin notificaciones aún" },
    notifications:           { en: "Notifications",                  es: "Notificaciones" },
    notificationsList:       { en: "Notifications list",             es: "Lista de notificaciones" },
    read:                    { en: "Read",                           es: "Leído" },
    refresh:                 { en: "Refresh",                        es: "Actualizar" },
    systemSender:            { en: "System",                         es: "Sistema" },
    typeError:               { en: "Error",                          es: "Error" },
    typeInfo:                { en: "Info",                           es: "Información" },
    typeSuccess:             { en: "Success",                        es: "Éxito" },
    typeWarning:             { en: "Warning",                        es: "Advertencia" },
    unread:                  { en: "Unread",                         es: "No leído" },
};

// ---------------------------------------------------------------------------
// Namespace: status — UI status label strings (not enum values)
// ---------------------------------------------------------------------------
const status = {
    active:       { en: "Active",       es: "Activo" },
    all:          { en: "All",          es: "Todos" },
    deactivated:  { en: "Deactivated",  es: "Desactivado" },
    error:        { en: "Error",        es: "Error" },
    filterAll:    { en: "All statuses", es: "Todos los estados" },
    inactive:     { en: "Inactive",     es: "Inactivo" },
    ok:           { en: "OK",           es: "OK" },
    status:       { en: "Status",       es: "Estado" },
    unrecognized: { en: "unrecognized", es: "no reconocida" },
};

// ---------------------------------------------------------------------------
// Namespace: auth — login / logout strings
// ---------------------------------------------------------------------------
const auth = {
    alreadyAdmin:                { en: "Already an admin",                              es: "Ya eres administrador" },
    backToLogin:                 { en: "Back to login",                                 es: "Volver al inicio de sesión" },
    checkEmailForCode:           { en: "Check your email for the 6-digit code",         es: "Revisa tu correo para el código de 6 dígitos" },
    checkYourEmail:              { en: "Check your email!",                             es: "¡Revisa tu correo!" },
    closeTabReturnToApp:         { en: "You can close this tab and return to the app",  es: "Puedes cerrar esta pestaña y volver a la aplicación" },
    connectGmail:                { en: "Connect Gmail",                                 es: "Conectar Gmail" },
    connectingToGoogle:          { en: "Connecting to Google...",                       es: "Conectando a Google..." },
    /**
     * Used with interpolate(): "Digit {{n}} of {{m}}"
     */
    digitNOfM:                   { en: "Digit {{n}} of {{m}}",                          es: "Dígito {{n}} de {{m}}" },
    emailVerified:               { en: "Email verified",                                es: "Correo verificado" },
    enterYourCode:               { en: "Enter your 6-digit code",                       es: "Ingresa tu código de 6 dígitos" },
    failedToStartGmailConnect:   { en: "Failed to start Gmail connect",                 es: "No se pudo iniciar la conexión con Gmail" },
    failedToStartSignIn:         { en: "Failed to start sign in",                       es: "No se pudo iniciar sesión" },
    gmailConnected:              { en: "Gmail connected",                               es: "Gmail conectado" },
    gmailConnectSessionExpired:  { en: "Gmail connect session expired",                 es: "La sesión de conexión con Gmail expiró" },
    invalidExpiredLink:          { en: "Invalid or expired link",                       es: "Enlace inválido o expirado" },
    linkExpiresSoon:             { en: "The link expires soon; the email says when",    es: "El enlace expira pronto; el correo indica cuándo" },
    logOut:                      { en: "Log out",                                       es: "Cerrar sesión" },
    pleaseWaitSigningIn:         { en: "Please wait, signing you in...",                es: "Por favor espera, iniciando sesión..." },
    redirectingNow:              { en: "Redirecting now...",                            es: "Redirigiendo ahora..." },
    sendMagicLink:               { en: "Send magic link",                               es: "Enviar enlace mágico" },
    signedIn:                    { en: "Signed in",                                     es: "Sesión iniciada" },
    signInSessionExpired:        { en: "Sign in session expired",                       es: "La sesión de inicio de sesión expiró" },
    signInToContinue:            { en: "Sign in to your account to continue",           es: "Inicia sesión para continuar" },
    signInWithEmail:             { en: "Sign in with email",                            es: "Iniciar sesión con correo" },
    signInWithGoogle:            { en: "Sign in with Google",                           es: "Iniciar sesión con Google" },
    somethingWentWrong:          { en: "Something went wrong",                          es: "Algo salió mal" },
    somethingWentWrongTryAgain:  { en: "Something went wrong. Please try again.",       es: "Algo salió mal. Por favor inténtalo de nuevo." },
    tryDifferentEmail:           { en: "Try a different email",                         es: "Intentar con otro correo" },
    verificationFailed:          { en: "Verification failed",                           es: "Verificación fallida" },
    verifyCode:                  { en: "Verify code",                                   es: "Verificar código" },
    verifyingEmail:              { en: "Verifying your email...",                       es: "Verificando tu correo..." },
    waitingForGmail:             { en: "Waiting for Gmail...",                          es: "Esperando Gmail..." },
    waitingForSignIn:            { en: "Waiting for sign in...",                        es: "Esperando inicio de sesión..." },
    welcomeBackTo:               { en: "Welcome back to",                               es: "Bienvenido de vuelta a" },
    weSentCodeTo:                { en: "We sent a verification code to",                es: "Enviamos un código de verificación a" },
    weSentMagicLinkTo:           { en: "We sent a magic link to",                       es: "Enviamos un enlace mágico a" },

    // --- Phase 4: pwa-bridge-done page + verify Suspense fallback ---

    /** Heading shown on pwa-bridge-done when the OAuth callback returned an error */
    pwaBridgeDoneErrorHeading:   { en: "Something went wrong",                          es: "Algo salió mal" },
    /** Subtext shown on pwa-bridge-done when the OAuth callback returned an error */
    pwaBridgeDoneErrorSubtext:   { en: "Something went wrong. Please return to the app and try again.", es: "Algo salió mal. Por favor vuelve a la aplicación e inténtalo de nuevo." },
    /** Heading on pwa-bridge-done after the Gmail confirm (the app still has to claim it) */
    pwaBridgeDoneGmailHeading:   { en: "Almost done: return to the app to finish connecting Gmail.", es: "Casi listo: vuelve a la aplicación para terminar de conectar Gmail." },
    /** Shared subtext on pwa-bridge-done for all success variants */
    pwaBridgeDoneSubtext:        { en: "You can close this tab and return to the app.", es: "Puedes cerrar esta pestaña y volver a la aplicación." },
    /** Heading shown on pwa-bridge-done after a successful Google sign-in */
    pwaBridgeDoneHeading:        { en: "You are signed in!",                            es: "¡Ya iniciaste sesión!" },
    /** Suspense fallback loading text rendered by the /auth/verify Server Component */
    suspenseFallback:            { en: "Loading...",                                    es: "Cargando..." },

    // --- PWA bridge pairing (installed app ↔ system browser) ---

    /** pwa-bridge-start heading before the user signs in inside the flow */
    pwaBridgeSignInTitle:        { en: "Sign in to the app",                            es: "Inicia sesión en la aplicación" },
    /** pwa-bridge-start intro before the user signs in inside the flow */
    pwaBridgeSignInIntro:        { en: "The app installed on this device asked to sign in. Only continue if you just started this from that app.", es: "La aplicación instalada en este dispositivo pidió iniciar sesión. Continúa solo si acabas de iniciarlo desde esa aplicación." },
    /** Button that starts a fresh Google sign-in inside the bridge flow */
    pwaBridgeContinueWithGoogle: { en: "Continue with Google",                          es: "Continuar con Google" },
    /** pwa-bridge-start heading on the confirm step */
    pwaBridgeConfirmTitle:       { en: "Confirm this request",                          es: "Confirma esta solicitud" },
    /** Uses interpolate(): "{{email}}" is the account being signed in */
    pwaBridgeConfirmSignInBody:  { en: "Another device or app is asking to sign in as {{email}}. Only continue if you started this yourself from the app on this device.", es: "Otro dispositivo o aplicación pide iniciar sesión como {{email}}. Continúa solo si lo iniciaste tú desde la aplicación en este dispositivo." },
    /** Uses interpolate(): "{{email}}" is the Gmail address being connected */
    pwaBridgeConfirmGmailBody:   { en: "Another device or app is asking to connect the Gmail account {{email}} to a workspace. Only continue if you started this yourself from the app on this device.", es: "Otro dispositivo o aplicación pide conectar la cuenta de Gmail {{email}} a un espacio de trabajo. Continúa solo si lo iniciaste tú desde la aplicación en este dispositivo." },
    /** Label of the pairing code input on the confirm step */
    pwaBridgeCodeLabel:          { en: "Type the code shown in the app",                es: "Escribe el código que muestra la aplicación" },
    /** Confirm button on the confirm step */
    pwaBridgeConfirmButton:      { en: "Confirm",                                       es: "Confirmar" },
    /** Wrong pairing code typed on the confirm step */
    pwaBridgeInvalidCode:        { en: "That code is not correct. Check the code shown in the app.", es: "Ese código no es correcto. Revisa el código que muestra la aplicación." },
    /** Bridge unknown, expired, revoked or already used */
    pwaBridgeUnavailable:        { en: "This request has expired or was already used. Start again from the app.", es: "Esta solicitud expiró o ya se usó. Vuelve a empezar desde la aplicación." },
    /** Uses interpolate(): shown in the installed app while it waits */
    pwaBridgeShowCode:           { en: "In the browser window, type this code: {{code}}", es: "En la ventana del navegador, escribe este código: {{code}}" },
    /** Shown under the pairing code in the installed app */
    pwaBridgeNeverShareCode:     { en: "Never share this code. Nobody from support will ask for it.", es: "Nunca compartas este código. Nadie de soporte te lo pedirá." },
};

// ---------------------------------------------------------------------------
// Namespace: preferences — user preferences panel strings
// ---------------------------------------------------------------------------
const preferences = {
    dark:                   { en: "Dark",          es: "Oscuro" },
    language:               { en: "Language",      es: "Idioma" },
    light:                  { en: "Light",         es: "Claro" },
    loadingPreferences:     { en: "Loading preferences…", es: "Cargando preferencias…" },
    locale:                 { en: "Locale",        es: "Idioma" },
    localeDescription:      { en: "Choose the language used throughout the app. When no preference is set, English is used.", es: "Elige el idioma usado en toda la aplicación. Cuando no hay preferencia establecida, se usa inglés." },
    preferences:            { en: "Preferences",   es: "Preferencias" },
    save:                   common.save,
    system:                 { en: "System",        es: "Sistema" },
    systemThemeDesc:        { en: "\"System\" follows your device's color scheme setting.", es: "\"Sistema\" sigue la configuración del esquema de color de tu dispositivo." },
    theme:                  { en: "Theme",         es: "Tema" },
    userPreferences:        { en: "User Preferences", es: "Preferencias de usuario" },
};

// ---------------------------------------------------------------------------
// Namespace: queue — queue management dashboard strings
// ---------------------------------------------------------------------------
const queueNs = {
    activeJobs:              { en: "Active jobs",                              es: "Trabajos activos" },
    actions:                 { en: "Actions",                                  es: "Acciones" },
    attempts:                { en: "Attempts",                                 es: "Intentos" },
    /**
     * Used with interpolate(): "Confirm queue action"
     */
    confirmQueueAction:      { en: "Confirm queue action",                     es: "Confirmar acción de cola" },
    degraded:                { en: "Degraded",                                 es: "Degradado" },
    /**
     * Used with interpolate(): "Drain ALL waiting + delayed jobs from \"{{queueName}}\"? This cannot be undone."
     */
    drainConfirm:            { en: "Drain ALL waiting + delayed jobs from \"{{queueName}}\"? This cannot be undone.", es: "¿Vaciar TODOS los trabajos en espera + diferidos de \"{{queueName}}\"? Esta acción no se puede deshacer." },
    drainAQueue:             { en: "Drain a queue",                            es: "Vaciar una cola" },
    /**
     * Used with interpolate(): "Drain {{queueName}}"
     */
    drainQueue:              { en: "Drain {{queueName}}",                      es: "Vaciar {{queueName}}" },
    failedReason:            { en: "Failed reason",                            es: "Motivo del fallo" },
    healthy:                 { en: "Healthy",                                  es: "Saludable" },
    jobId:                   { en: "Job id",                                   es: "ID de trabajo" },
    /**
     * Used with interpolate(): "Last poll failed: {{error}}"
     */
    lastPollFailed:          { en: "Last poll failed: {{error}}",              es: "Último sondeo falló: {{error}}" },
    liveView:                { en: "Live view of background-job state. Polls every 5 seconds while this tab is visible.", es: "Vista en vivo del estado de trabajos en segundo plano. Actualiza cada 5 segundos mientras esta pestaña está visible." },
    name:                    { en: "Name",                                     es: "Nombre" },
    noJobsToDisplay:         { en: "No jobs to display.",                      es: "Sin trabajos para mostrar." },
    notAvailableForWorkspace:{ en: "Not available for this workspace",         es: "No disponible para este espacio" },
    queue:                   { en: "Queue",                                    es: "Cola" },
    queueManagement:         { en: "Queue management",                         es: "Gestión de cola" },
    redisUnavailable:        { en: "Redis unavailable",                        es: "Redis no disponible" },
    redisUnavailableMessage: { en: "Redis is currently unavailable — the dashboard will resume automatically once the connection is restored.", es: "Redis no está disponible actualmente — el panel se reanudará automáticamente cuando se restaure la conexión." },
    /**
     * Used with interpolate(): "Remove job {{jobId}} from \"{{queueName}}\"? This cannot be undone."
     */
    removeConfirm:           { en: "Remove job {{jobId}} from \"{{queueName}}\"? This cannot be undone.", es: "¿Eliminar trabajo {{jobId}} de \"{{queueName}}\"? Esta acción no se puede deshacer." },
    removeJob:               { en: "Remove",                                   es: "Eliminar" },
    /**
     * Used with interpolate(): "Retry job {{jobId}} on \"{{queueName}}\"?"
     */
    retryConfirm:            { en: "Retry job {{jobId}} on \"{{queueName}}\"?", es: "¿Reintentar trabajo {{jobId}} en \"{{queueName}}\"?" },
    retryJob:                { en: "Retry",                                    es: "Reintentar" },
    state:                   { en: "State",                                    es: "Estado" },
    systemWorkspaceOnly:     { en: "Queue management is only available in the system workspace.", es: "La gestión de cola solo está disponible en el espacio del sistema." },
};

// ---------------------------------------------------------------------------
// Namespace: billingAdmin — system-owner billing operator page
// ---------------------------------------------------------------------------
const billingAdmin = {
    title:                { en: "Billing operations", es: "Operaciones de facturación" },
    subtitle:             { en: "Audited manual actions on platform billing. Every action needs a reason and is recorded in the audit log.", es: "Acciones manuales auditadas sobre la facturación de la plataforma. Cada acción requiere un motivo y queda registrada en el registro de auditoría." },
    systemWorkspaceOnly:  { en: "Billing operations are only available in the system workspace.", es: "Las operaciones de facturación solo están disponibles en el espacio del sistema." },
    // Tenant picker
    tenantSectionTitle:   { en: "Tenant", es: "Espacio" },
    tenantSearchLabel:    { en: "Find a tenant", es: "Buscar un espacio" },
    tenantSearchPlaceholder: { en: "Name, slug or id (at least 2 characters)", es: "Nombre, slug o ID (mínimo 2 caracteres)" },
    tenantSearchTooShort: { en: "Type at least 2 characters.", es: "Escribe al menos 2 caracteres." },
    searchTenants:        { en: "Search", es: "Buscar" },
    noTenantsFound:       { en: "No tenants match.", es: "Ningún espacio coincide." },
    tenantSearchError:    { en: "Could not search tenants.", es: "No se pudieron buscar espacios." },
    tenantSearchCapped:   { en: "Showing the first 20 matches; refine the search to narrow it down.", es: "Se muestran las primeras 20 coincidencias; refina la búsqueda." },
    selectTenant:         { en: "Select tenant", es: "Seleccionar espacio" },
    changeTenant:         { en: "Change tenant", es: "Cambiar espacio" },
    pickTenantHint:       { en: "Search a tenant by name, slug or id to see its platform billing.", es: "Busca un espacio por nombre, slug o ID para ver su facturación de la plataforma." },
    tenantStatusCurrent:  { en: "Tenant status", es: "Estado del espacio" },
    colName:              { en: "Name", es: "Nombre" },
    colSlug:              { en: "Slug", es: "Slug" },
    colIndustry:          { en: "Industry", es: "Industria" },
    overviewError:        { en: "Could not load this tenant's billing.", es: "No se pudo cargar la facturación de este espacio." },
    // State tables
    subscriptionsTitle:   { en: "Subscriptions", es: "Suscripciones" },
    invoicesTitle:        { en: "Platform invoices", es: "Facturas de la plataforma" },
    invoicesHint:         { en: "Platform invoices billed to this tenant, newest first.", es: "Facturas de la plataforma emitidas a este espacio, de la más reciente a la más antigua." },
    previousPage:         { en: "Newer", es: "Más recientes" },
    nextPage:             { en: "Older", es: "Más antiguas" },
    loadingData:          { en: "Loading billing data...", es: "Cargando datos de facturación..." },
    noSubscriptions:      { en: "No subscriptions found.", es: "No se encontraron suscripciones." },
    noInvoices:           { en: "No invoices found.", es: "No se encontraron facturas." },
    colPlan:              { en: "Plan", es: "Plan" },
    colTenant:            { en: "Tenant", es: "Espacio" },
    colStatus:            { en: "Status", es: "Estado" },
    colPrice:             { en: "Price", es: "Precio" },
    colInterval:          { en: "Interval", es: "Intervalo" },
    colCancelAt:          { en: "Cancels at", es: "Se cancela el" },
    colPeriodEnd:         { en: "Period ends", es: "Fin del período" },
    colProviderRef:       { en: "Provider", es: "Proveedor" },
    providerIdMissing:    { en: "Provider id missing: check at the provider by hand", es: "Falta el id del proveedor: revísalo a mano en el proveedor" },
    providerCancelFailing: { en: "Cancellation at the provider is failing", es: "La cancelación en el proveedor está fallando" },
    compUntil:            { en: "Comp until {{date}}", es: "Cortesía hasta {{date}}" },
    trialUntil:           { en: "Trial until {{date}}", es: "Prueba hasta {{date}}" },
    colKind:              { en: "Kind", es: "Tipo" },
    colPeriod:            { en: "Period", es: "Período" },
    colSubscription:      { en: "Subscription", es: "Suscripción" },
    colPaidAt:            { en: "Paid", es: "Pagada" },
    colRefundedAt:        { en: "Refunded", es: "Reembolsada" },
    colInvoice:           { en: "Invoice", es: "Factura" },
    colAmount:            { en: "Amount due", es: "Monto" },
    colProvider:          { en: "Provider", es: "Proveedor" },
    colCreated:           { en: "Created", es: "Creada" },
    selected:             { en: "Selected", es: "Seleccionado" },
    select:               { en: "Select", es: "Seleccionar" },
    // Actions
    actionsTitle:         { en: "Operator action", es: "Acción del operador" },
    actionLabel:          { en: "Action", es: "Acción" },
    targetLabel:          { en: "Target", es: "Objetivo" },
    noTargetSelected:     { en: "Nothing selected. Pick one from the lists above.", es: "Nada seleccionado. Elige uno de las listas de arriba." },
    targetSubscription:   { en: "Subscription", es: "Suscripción" },
    targetInvoice:        { en: "Invoice", es: "Factura" },
    targetTenant:         { en: "Tenant", es: "Espacio" },
    expectedStatus:       { en: "Expected status", es: "Estado esperado" },
    tenantStatusLabel:    { en: "Tenant current status", es: "Estado actual del espacio" },
    reasonLabel:          { en: "Reason (recorded in the audit log)", es: "Motivo (queda en el registro de auditoría)" },
    periodEndLabel:       { en: "Comp until", es: "Cortesía hasta" },
    periodEndHint:        { en: "The comp ends by itself at this date. A later real payment or a new comp replaces it.", es: "La cortesía termina sola en esta fecha. Un pago real posterior o una nueva cortesía la reemplaza." },
    amountLabel:          { en: "Amount received", es: "Monto recibido" },
    currencyLabel:        { en: "Currency (ISO code)", es: "Moneda (código ISO)" },
    externalReferenceLabel: { en: "Payment reference (bank transfer id, receipt...)", es: "Referencia del pago (id de transferencia, recibo...)" },
    endSubscriptionLabel: { en: "Also cancel the linked subscription", es: "Cancelar también la suscripción vinculada" },
    linkedSubscriptionLabel: { en: "Linked subscription: {{plan}} (status: {{status}})", es: "Suscripción vinculada: {{plan}} (estado: {{status}})" },
    noLinkedSubscription: { en: "This invoice is not linked to a subscription of this tenant.", es: "Esta factura no está vinculada a una suscripción de este espacio." },
    reviewAction:         { en: "Review and run", es: "Revisar y ejecutar" },
    // Action names + descriptions
    "action.comp-subscription":   { en: "Comp / extend subscription", es: "Cortesía / extender suscripción" },
    "action.cancel-subscription": { en: "Cancel subscription", es: "Cancelar suscripción" },
    "action.confirm-provider-cancelled": { en: "Confirm cancelled at provider", es: "Confirmar cancelación en el proveedor" },
    "action.mark-invoice-paid":   { en: "Mark invoice paid (offline payment)", es: "Marcar factura pagada (pago offline)" },
    "action.void-invoice":        { en: "Void invoice", es: "Anular factura" },
    "action.refund-invoice":      { en: "Mark invoice refunded", es: "Marcar factura reembolsada" },
    "action.reactivate-tenant":   { en: "Reactivate tenant", es: "Reactivar espacio" },
    "help.comp-subscription":     { en: "Activates or extends the subscription without payment until the chosen date.", es: "Activa o extiende la suscripción sin pago hasta la fecha elegida." },
    "help.cancel-subscription":   { en: "Cancels at the payment provider first; if the provider fails nothing changes.", es: "Cancela primero en el proveedor de pagos; si el proveedor falla no cambia nada." },
    "help.confirm-provider-cancelled": { en: "Only after you cancelled it (or checked that it does not exist) in the provider's own dashboard. If we still hold its id, a cancellation is tried as well.", es: "Solo después de cancelarla (o comprobar que no existe) en el panel del propio proveedor. Si aún tenemos su id, también se intenta cancelarla." },
    "help.mark-invoice-paid":     { en: "Records an offline payment. An active subscription advances its period by one interval.", es: "Registra un pago offline. Una suscripción activa avanza su período un intervalo." },
    "help.void-invoice":          { en: "Voids an unpaid, pending or failed invoice.", es: "Anula una factura sin pagar, pendiente o fallida." },
    "help.refund-invoice":        { en: "Bookkeeping only: no money moves at the provider. Optionally ends the subscription too.", es: "Solo registro contable: no mueve dinero en el proveedor. Opcionalmente termina también la suscripción." },
    "help.reactivate-tenant":     { en: "Unfreezes a paused or inactive tenant. Billing jobs may pause it again if its plan is still the free one.", es: "Descongela un espacio pausado o inactivo. Los trabajos de facturación pueden volver a pausarlo si su plan sigue siendo el gratuito." },
    // Confirm
    confirmTitle:         { en: "Confirm billing action", es: "Confirmar acción de facturación" },
    confirmSummary:       { en: "{{action}} on {{target}} (status: {{status}}). Reason: {{reason}}", es: "{{action}} sobre {{target}} (estado: {{status}}). Motivo: {{reason}}" },
    confirmComp:          { en: " Active until {{date}}.", es: " Activa hasta {{date}}." },
    confirmPaid:          { en: " Records a payment of {{amount}} {{currency}} (ref. {{reference}}).", es: " Registra un pago de {{amount}} {{currency}} (ref. {{reference}})." },
    confirmCancel:        { en: " The subscription is cancelled at the provider first.", es: " La suscripción se cancela primero en el proveedor." },
    confirmRefundEnds:    { en: " The linked subscription is cancelled too.", es: " La suscripción vinculada también se cancela." },
    confirmAudited:       { en: " This is recorded in the audit log.", es: " Queda registrado en el registro de auditoría." },
    // Results
    resultNotApplied:     { en: "No change: the target is no longer in the expected status (now: {{status}}). Reload and retry.", es: "Sin cambios: el objetivo ya no está en el estado esperado (ahora: {{status}}). Recarga e intenta de nuevo." },
    actionFailed:         { en: "The action could not be completed.", es: "No se pudo completar la acción." },
    // Audit
    auditTitle:           { en: "Recent audit log", es: "Registro de auditoría reciente" },
    auditNoTenant:        { en: "Select a tenant to see its audit log.", es: "Selecciona un espacio para ver su registro de auditoría." },
    auditEmpty:           { en: "No audit records for this tenant.", es: "No hay registros de auditoría para este espacio." },
    auditError:           { en: "Could not load the audit log.", es: "No se pudo cargar el registro de auditoría." },
    auditMore:            { en: "Older records exist beyond the latest 25.", es: "Existen registros más antiguos además de los últimos 25." },
    refresh:              { en: "Refresh", es: "Actualizar" },
    colWhen:              { en: "When", es: "Cuándo" },
    colAction:            { en: "Action", es: "Acción" },
    colTarget:            { en: "Target", es: "Objetivo" },
    colReason:            { en: "Reason", es: "Motivo" },
    // Validation errors
    "error.targetRequired":            { en: "Select a target first.", es: "Selecciona primero un objetivo." },
    "error.targetStatusNotAllowed":    { en: "This action cannot run on a target in its current status.", es: "Esta acción no puede ejecutarse sobre un objetivo en su estado actual." },
    "error.reasonRequired":            { en: "A reason is required.", es: "El motivo es obligatorio." },
    "error.reasonTooLong":             { en: "The reason must be at most 1000 characters.", es: "El motivo debe tener como máximo 1000 caracteres." },
    "error.periodEndInvalid":          { en: "Choose a valid future date.", es: "Elige una fecha futura válida." },
    "error.amountInvalid":             { en: "Enter a positive amount.", es: "Ingresa un monto positivo." },
    "error.currencyInvalid":           { en: "Use a 3-letter ISO currency code.", es: "Usa un código de moneda ISO de 3 letras." },
    "error.currencyMismatch":          { en: "The currency must match the invoice currency.", es: "La moneda debe coincidir con la de la factura." },
    "error.amountShort":               { en: "The amount does not cover the invoice.", es: "El monto no cubre la factura." },
    "error.externalReferenceRequired": { en: "A payment reference is required.", es: "La referencia del pago es obligatoria." },
    "error.externalReferenceTooLong":  { en: "The reference must be at most 200 characters.", es: "La referencia debe tener como máximo 200 caracteres." },
    "error.linkedSubscriptionMissing": { en: "This invoice has no linked subscription to cancel.", es: "Esta factura no tiene una suscripción vinculada que cancelar." },
    "error.linkedSubscriptionEnded":   { en: "The linked subscription has already ended.", es: "La suscripción vinculada ya terminó." },
};

// ---------------------------------------------------------------------------
// Namespace: pwa — PWA install banner strings
// ---------------------------------------------------------------------------
const pwa = {
    installTitle:       { en: "Install {{appName}}",                                                                         es: "Instalar {{appName}}" },
    installAction:      { en: "Install",                                                                                es: "Instalar" },
    installDescBrowser: { en: "Add {{appName}} to your home screen for quick access — no browser bar, launches like a native app.", es: "Agrega {{appName}} a tu pantalla de inicio para acceso rápido — sin barra del navegador, se abre como app nativa." },
    installDescIos:     { en: "To install {{appName}}, tap the Share icon and choose 'Add to Home Screen'.",                 es: "Para instalar {{appName}}, toca el ícono de Compartir y elige 'Agregar a pantalla de inicio'." },
    installedSuccess:   { en: "{{appName}} installed!",                                                                      es: "¡{{appName}} instalado!" },
    installCancelled:   { en: "Installation cancelled.",                                                                es: "Instalación cancelada." },
};

// ---------------------------------------------------------------------------
// Namespace: workspace — workspace-level alert and error strings
// ---------------------------------------------------------------------------
const workspace = {
    workspaceFrozenTitle:   { en: "Workspace Frozen - Read-Only Mode",              es: "Espacio congelado - Modo solo lectura" },
    workspaceFrozenDesc:    { en: "Your free trial has expired. You can view existing data but cannot create, edit, or delete anything.", es: "Tu período de prueba ha expirado. Puedes ver los datos existentes pero no puedes crear, editar ni eliminar nada." },
    upgradeNow:             { en: "Upgrade Now",                                     es: "Actualizar ahora" },
    failedToLoadWorkspace:  { en: "Failed to load workspace data",                   es: "Error al cargar los datos del espacio" },
    pleaseRefresh:          { en: "Please refresh the page to try again.",           es: "Por favor actualiza la página para intentarlo de nuevo." },
    /** Above the list of the person's other workspaces when one does not open */
    openAnother:            { en: "Open another workspace",                          es: "Abrir otro espacio" },
    viewExistingData:       { en: "view existing data",                              es: "ver los datos existentes" },
    /** Suffix on internal industries in the system owner's "New workspace" select */
    hiddenIndustrySuffix:   { en: "(hidden)",                                        es: "(oculta)" },
};

// ---------------------------------------------------------------------------
// Namespace: quickMenu — inline row-action menu labels
// ---------------------------------------------------------------------------
const quickMenu = {
    action:      { en: "Action",       es: "Acción" },
    edit:        { en: "Edit",         es: "Editar" },
    moreActions: { en: "More actions", es: "Más acciones" },
    moveDown:    { en: "Move Down",    es: "Bajar" },
    moveUp:      { en: "Move Up",      es: "Subir" },
    /**
     * Used with interpolate(): "Open full {{category}}"
     */
    openFull:    { en: "Open full {{category}}", es: "Abrir {{category}} completo" },
    view:        { en: "View",         es: "Ver" },
};

// ---------------------------------------------------------------------------
// Namespace: planPicker — subscription plan cards
// ---------------------------------------------------------------------------
const planPicker = {
    /** Button of a plan billed with another period than the current paid plan */
    periodSwitchButton: { en: "Not available yet", es: "Aún no disponible" },
    /** Text under that button */
    periodSwitchNote:   { en: "Switching between monthly and yearly billing isn't available yet.", es: "El cambio entre facturación mensual y anual aún no está disponible." },
    currency: { en: "Currency", es: "Moneda" },
    current: { en: "Current", es: "Actual" },
    scheduled: { en: "Scheduled", es: "Programado" },
    free: { en: "Free", es: "Gratis" },
    month: { en: "month", es: "mes" },
    year: { en: "year", es: "año" },
    moreFeatures: { en: "+ {{count}} more features", es: "+ {{count}} características más" },
    downgrade: { en: "Downgrade", es: "Bajar de plan" },
    cancelScheduled: { en: "Cancel Scheduled Change", es: "Cancelar el cambio programado" },
    cancelScheduledTitle: { en: "Cancel scheduled change to {{plan}}?", es: "¿Cancelar el cambio programado a {{plan}}?" },
    cancelScheduledBody: { en: "This will cancel your scheduled change to {{plan}}. Your current plan will continue without any changes.", es: "Se cancelará tu cambio programado a {{plan}}. Tu plan actual seguirá sin cambios." },
    completePayment: { en: "Complete Payment", es: "Completar el pago" },
    downgradeTitle: { en: "Downgrade to {{plan}}?", es: "¿Bajar a {{plan}}?" },
    downgradeBody: { en: "Your current plan will remain active until the end of the billing period, then you'll be switched to {{plan}}.", es: "Tu plan actual seguirá activo hasta el final del período de facturación; después pasarás a {{plan}}." },
    confirmDowngrade: { en: "Confirm Downgrade", es: "Confirmar el cambio" },
    cancelScheduledFirst: { en: "Cancel Scheduled Change First", es: "Primero cancela el cambio programado" },
    completePendingFirst: { en: "Complete Pending Payment First", es: "Primero completa el pago pendiente" },
    changeTitle: { en: "Change to {{plan}}?", es: "¿Cambiar a {{plan}}?" },
    changeBody: { en: "You currently have a scheduled change to {{scheduled}}. Proceeding will cancel that scheduled change and immediately upgrade to {{plan}}.", es: "Tienes un cambio programado a {{scheduled}}. Si continúas, se cancelará y pasarás de inmediato a {{plan}}." },
    proceed: { en: "Proceed with Upgrade", es: "Continuar con el cambio" },
    anotherPlan: { en: "another plan", es: "otro plan" },
    sessionExpired: { en: "Payment session has expired. Please try again.", es: "La sesión de pago venció. Inténtalo de nuevo." },
    openingPayPal: { en: "Opening PayPal payment window...", es: "Abriendo la ventana de pago de PayPal..." },
    blockedByScheduled: { en: "You have a scheduled subscription change to {{plan}}. Please cancel it before upgrading your plan.", es: "Tienes un cambio de suscripción programado a {{plan}}. Cancélalo antes de subir de plan." },
    blockedByPending: { en: "You have a pending payment. Please wait for it to complete or cancel it before scheduling a downgrade.", es: "Tienes un pago pendiente. Espera a que se complete o cancélalo antes de programar un plan menor." },
    noneAvailable: { en: "No {{label}} available", es: "No hay opciones disponibles: {{label}}" },
    payWith: { en: "Pay with {{provider}}", es: "Pagar con {{provider}}" },
    continueToMercadoPago: { en: "Continue to MercadoPago", es: "Continuar a MercadoPago" },
    providerNotSupported: { en: "{{provider}} is not supported yet", es: "{{provider}} aún no está disponible" },
    clientIdMissing: { en: "PayPal client ID is missing. Please configure your merchant account.", es: "Falta el ID de cliente de PayPal. Configura tu cuenta de cobro." },
    approved: { en: "Subscription approved! Your plan will change in a moment.", es: "¡Suscripción aprobada! Tu plan cambiará en un momento." },
    paid: { en: "Payment successful!", es: "¡Pago realizado!" },
    paymentFailed: { en: "Payment failed", es: "El pago falló" },
    paymentCancelled: { en: "Payment cancelled", es: "Pago cancelado" },
    noPaymentMethodForCurrency: { en: "No payment method available for this plan's currency. Connect a provider that supports {{currency}}.", es: "No hay método de pago disponible para la moneda de este plan. Conecta un proveedor que soporte {{currency}}." },
    item: { en: "Item", es: "plan" },
    expires: { en: "Your {{plan}} will expire on {{date}}", es: "Tu {{plan}} vence el {{date}}" },
    scheduledTitle: { en: "Scheduled Subscription Change", es: "Cambio de suscripción programado" },
    activatesOn: { en: "will activate on", es: "se activará el" },
    pendingOne: { en: "Payment Pending", es: "Pago pendiente" },
    pendingMany: { en: "{{count}} Payments Processing", es: "{{count}} pagos en proceso" },
    pendingNote: { en: "Please complete the payment or it will be discarded in 30 minutes.\n\nNotice that it takes a few minutes for the payment provider to process the payment after you have already completed it.", es: "Completa el pago o se descartará en 30 minutos.\n\nTen en cuenta que el proveedor tarda unos minutos en procesar el pago después de que lo completes." },
    loadingPayPal: { en: "Loading PayPal...", es: "Cargando PayPal..." },
    payPalNotLoaded: { en: "Failed to load PayPal", es: "No se pudo cargar PayPal" },
    orderFailed: { en: "Failed to create order", es: "No se pudo crear la orden" },
    subscriptionFailed: { en: "Failed to create subscription", es: "No se pudo crear la suscripción" },
    captureFailed: { en: "Failed to capture payment", es: "No se pudo cobrar el pago" },
    unexpected: { en: "Unexpected error occurred", es: "Ocurrió un error inesperado" },
};

// ---------------------------------------------------------------------------
// Namespace: files — file-management component strings
// ---------------------------------------------------------------------------
const files = {
    delete:           common.delete,
    deleteThisFile:   { en: "Delete this file",                                  es: "Eliminar este archivo" },
    /**
     * Used with interpolate(): "Are you sure you want to delete \"{{name}}\"? This cannot be undone."
     */
    deleteFileConfirm: { en: "Are you sure you want to delete \"{{name}}\"? This cannot be undone.", es: "¿Estás seguro de que deseas eliminar \"{{name}}\"? Esta acción no se puede deshacer." },
    extractDataFromPdf: { en: "Extract data from PDF",                           es: "Extraer datos del PDF" },
    extractPdf:       { en: "Extract from PDF",                                  es: "Extraer del PDF" },
    failedToDeleteFile: { en: "Failed to delete file. Please try again.",        es: "No se pudo eliminar el archivo. Inténtalo de nuevo." },
    failedToLoadImage: { en: "Failed to load image",                             es: "No se pudo cargar la imagen" },
    /**
     * Used with interpolate(): "\"{{name}}\" uploaded successfully"
     */
    fileUploadedSuccessfully: { en: "\"{{name}}\" uploaded successfully",        es: "\"{{name}}\" subido exitosamente" },
    loadingImage:     { en: "Loading image...",                                  es: "Cargando imagen..." },
    loadingPdf:       { en: "Loading PDF...",                                    es: "Cargando PDF..." },
    noFile:           { en: "No file",                                           es: "Sin archivo" },
    noFilesUploaded:  { en: "No files uploaded yet",                             es: "Aún no se han subido archivos" },
    open:             common.open,
    preview:          common.preview,
    replace:          common.replace,
    size:             { en: "Size",                                              es: "Tamaño" },
    unknownSize:      common.unknownSize,
    upload:           common.upload,
    uploaded:         { en: "Uploaded",                                          es: "Subido" },
    uploadedBy:       { en: "Uploaded by",                                       es: "Subido por" },
    /** Used with interpolate(): "Only {{count}} file(s) will be uploaded" */
    uploadOnlyNFiles: { en: "Only {{count}} file(s) will be uploaded",           es: "Solo se subirán {{count}} archivo(s)" },
    /** Used with interpolate(): "Invalid file type(s): {{types}}" */
    uploadInvalidTypes: { en: "Invalid file type(s): {{types}}",                  es: "Tipo(s) de archivo no válido(s): {{types}}" },
    /** Used with interpolate(): "Failed to upload {{name}}: {{reason}}" */
    uploadFailedNamed: { en: "Failed to upload {{name}}: {{reason}}",             es: "No se pudo subir {{name}}: {{reason}}" },
    uploadNetworkError: { en: "Network error",                                    es: "Error de red" },
    uploadSuccessSingle: { en: "File uploaded successfully",                      es: "Archivo subido exitosamente" },
    /** Used with interpolate(): "{{count}} files uploaded successfully" */
    uploadSuccessMultiple: { en: "{{count}} files uploaded successfully",         es: "{{count}} archivos subidos exitosamente" },
    uploadFailedSingle: { en: "Failed to upload file",                            es: "No se pudo subir el archivo" },
    /** Used with interpolate(): "Failed to upload {{count}} files" */
    uploadFailedMultiple: { en: "Failed to upload {{count}} files",               es: "No se pudieron subir {{count}} archivos" },
};

// ---------------------------------------------------------------------------
// Namespace: filters — filter panel chrome strings
// ---------------------------------------------------------------------------
const filters = {
    activeFilters:   { en: "Active filters",       es: "Filtros activos" },
    /**
     * Used with interpolate(): "{{count}} active filter(s)"
     * Note: plural suffix handled in component.
     */
    activeFiltersCount: { en: "{{count}} active filter(s)", es: "{{count}} filtro(s) activo(s)" },
    addFilter:       { en: "Add filter",           es: "Agregar filtro" },
    applyFilters:    { en: "Apply filters",         es: "Aplicar filtros" },
    clearFilters:    { en: "Clear filters",         es: "Limpiar filtros" },
    closeFilters:    { en: "Close filters",         es: "Cerrar filtros" },
    editPreset:      { en: "Edit preset",           es: "Editar preset" },
    enterPresetName: { en: "Please enter a preset name", es: "Por favor ingresa un nombre para el preset" },
    failedToDeletePreset: { en: "Failed to delete preset", es: "No se pudo eliminar el preset" },
    failedToSavePreset: { en: "Failed to save preset",  es: "No se pudo guardar el preset" },
    /**
     * Used with interpolate(): "Filter by {{field}}"
     */
    filterByField:   { en: "Filter by {{field}}",   es: "Filtrar por {{field}}" },
    filterPresets:   { en: "Filter presets",        es: "Presets de filtros" },
    filterResults:   { en: "Filter results",        es: "Resultados de filtros" },
    filters:         { en: "Filters",               es: "Filtros" },
    noPresetsYet:    { en: "No presets yet",        es: "Sin presets aún" },
    savePreset:      { en: "Save preset",           es: "Guardar preset" },
    /**
     * Used with interpolate(): "Sort: {{field}} ({{order}})"
     */
    sortBy:          { en: "Sort: {{field}} ({{order}})", es: "Orden: {{field}} ({{order}})" },
    updatePreset:    { en: "Update preset",         es: "Actualizar preset" },
};

// ---------------------------------------------------------------------------
// Namespace: errors — server-side API error messages (used by sanitizeDbError
// and UserFacingError translation-key variant)
// ---------------------------------------------------------------------------
const errors = {
    /** Thrown when a required item ID is missing from the request body */
    itemIdRequired:         { en: "Item ID is required",                                         es: "Se requiere el ID del elemento" },
    /** Thrown for MongoDB E11000 duplicate-key violations */
    duplicateEntry:         { en: "A record with this value already exists",                     es: "Ya existe un registro con este valor" },
    /** Thrown for Mongoose ValidationError */
    validationError:        { en: "Validation failed",                                           es: "La validación falló" },
    /** Thrown for Mongoose CastError (e.g. invalid ObjectId) */
    invalidId:              { en: "Invalid value provided",                                      es: "Se proporcionó un valor inválido" },
    /** Thrown when the database or cache is unreachable */
    connectionError:        { en: "Service temporarily unavailable, please try again later",     es: "Servicio temporalmente no disponible, inténtalo más tarde" },
    /** Default fallback for unrecognised server errors */
    unexpectedError:        { en: "An error occurred, please try again later",                   es: "Ocurrió un error, inténtalo de nuevo más tarde" },
    /** Returned by apiHandler for unsupported HTTP methods */
    methodNotAllowed:       { en: "Method Not Allowed",                                          es: "Método no permitido" },

    // --- Phase 2: auth-family ---

    /** Thrown when AUTH_SECRET / NEXTAUTH_SECRET environment variable is not set */
    serverConfigError:      { en: "Server configuration error.",                                 es: "Error de configuración del servidor." },
    /** Thrown when the email field is missing or not a string */
    emailRequired:          { en: "Email is required",                                           es: "El correo electrónico es obligatorio" },
    /** Thrown when the email field does not match a basic email pattern */
    invalidEmailFormat:     { en: "Invalid email format",                                        es: "El formato del correo electrónico no es válido" },
    /** Thrown when the loginSessionId query parameter is absent in pwa-bridge/poll */
    loginSessionIdRequired: { en: "loginSessionId query parameter is required",                  es: "El parámetro loginSessionId es obligatorio" },
    /** Thrown when the provider field is missing from pwa-bridge/create */
    providerRequired:       { en: "provider is required",                                        es: "El proveedor es obligatorio" },
    /** Thrown when the provider field is not one of the allowed values */
    invalidProvider:        { en: "Invalid provider value",                                      es: "El valor del proveedor no es válido" },
    /** Thrown when an accepted invite has already been used or when the invite date has passed */
    invitationExpired:      { en: "The invitation is expired",                                   es: "La invitación ha expirado" },

    // --- Phase 3: CRUD, admin, and verifyOtp ---

    /** Refusals of the workspace guard: no such workspace, not a member and not active read the same */
    workspaceAccessDenied:  { en: "You don't have access to this workspace.",                    es: "No tienes acceso a este espacio de trabajo." },
    /** Refusals of a change to a member (`membershipGuard.ts`) */
    memberRoleUnknown:      { en: "Only the workspace owner can manage a member with an unknown role.", es: "Solo el propietario del espacio de trabajo puede gestionar a un miembro con un rol desconocido." },
    memberRoleHigher:       { en: "You cannot manage a member with a higher role than yours.",   es: "No puedes gestionar a un miembro con un rol superior al tuyo." },
    assignedRoleHigher:     { en: "You cannot assign a role higher than your own.",              es: "No puedes asignar un rol superior al tuyo." },
    ownRoleOrStatus:        { en: "You cannot change your own role or status.",                  es: "No puedes cambiar tu propio rol o estado." },
    lastActiveOwner:        { en: "A workspace must keep at least one active owner.",            es: "Un espacio de trabajo debe conservar al menos un propietario activo." },
    /** Thrown when an update would overwrite a value saved by another request while it was under way */
    changedMeanwhile:       { en: "Somebody else changed this at the same moment. Reload to see it, then make your change again.", es: "Otra persona cambió esto en el mismo momento. Recarga para verlo y vuelve a hacer tu cambio." },
    /** Thrown when the user is not assigned to the item they are trying to update */
    notAssignedToItem:      { en: "You need to be assigned to this item to make updates",        es: "Debe estar asignado a este elemento para realizar actualizaciones" },
    /** Thrown when single merchant credentials are saved but the stored ones can't be decrypted (encryption key changed) */
    merchantCredentialsUnreadable: { en: "The saved credentials can't be read any more. Enter all of this provider's credentials again.", es: "Ya no se pueden leer las credenciales guardadas. Ingresa de nuevo todas las credenciales de este proveedor." },
    /** Thrown when the stored email credentials can't be decrypted (encryption key changed) */
    emailCredentialsUnreadable: { en: "The saved credentials can't be read any more. Connect the email account again.", es: "Ya no se pueden leer las credenciales guardadas. Conecta de nuevo la cuenta de correo." },
    /** Thrown when the item to be deleted is not found in the database */
    itemNotFound:           { en: "Item not found",                                              es: "Elemento no encontrado" },
    /** Thrown when the category config sets `preventDelete` (e.g. invoices), and by the models of records to keep */
    deleteNotAllowed:       { en: "These records can't be deleted",                              es: "Estos registros no se pueden eliminar" },
    /** Thrown when an update would rewrite a record that must be kept (activity, job history, transactions) */
    recordChangeNotAllowed: { en: "These records can't be changed",                              es: "Estos registros no se pueden modificar" },
    /** Thrown when bulkUpdate receives an empty or non-array ids field */
    bulkUpdateIdsRequired:  { en: "Invalid request: 'ids' must be a non-empty array",            es: "Solicitud inválida: 'ids' debe ser un arreglo no vacío" },
    /** Thrown when bulkUpdate receives more ids than allowed per request. Uses {{max}}. */
    bulkUpdateTooManyIds:   { en: "Invalid request: at most {{max}} ids per bulk update",        es: "Solicitud inválida: como máximo {{max}} ids por actualización masiva" },
    /** Thrown when the category query parameter is not in the allowed system-category list */
    invalidCategory:        { en: "Invalid category provided",                                   es: "Categoría proporcionada no válida" },
    /** Thrown when a write names a category the workspace does not have; the same words whether or not it exists elsewhere */
    categoryNotFound:       { en: "Category not found",                                          es: "Categoría no encontrada" },
    /** Thrown when the userTenant membership is inactive in the selected workspace */
    userNotActiveInWorkspace: { en: "The user is not currently active in the selected workspace", es: "El usuario no está activo en el espacio de trabajo seleccionado" },
    /** Thrown when the tenantId query parameter is missing from getUserTenantForSocket */
    tenantIdRequired:       { en: "Missing tenantId",                                            es: "El parámetro tenantId es obligatorio" },
    /** Thrown when required query parameters are absent (getAssignedItems) */
    missingRequiredParams:  { en: "Missing required parameters: category, activeTenantId",       es: "Faltan parámetros obligatorios: category, activeTenantId" },
    /** Thrown when a member is not found within the given tenant (getAssignedItems) */
    memberNotFound:         { en: "Member not found in this tenant",                             es: "Miembro no encontrado en este espacio de trabajo" },
    /** Thrown when the deployment (404) or the workspace's industry (403) lacks the route's feature */
    featureNotEnabled:      { en: "This feature is not enabled for this workspace",              es: "Esta función no está habilitada para este espacio de trabajo" },
    /** Thrown when the workspace's industry is outside ENABLED_INDUSTRIES (getFilteredConfigs, write guard) */
    industryNotAvailable:   { en: "This industry is not available on this deployment.",          es: "Esta industria no está disponible en este despliegue." },
    /** Thrown when /api/admin/workspaces gets a system, legacy, unknown or disabled industry */
    industryNotAllowedForWorkspace: { en: "A workspace cannot be created in this industry.",     es: "No se puede crear un espacio de trabajo en esta industria." },
    /** Thrown when /api/admin/workspaces gets a name with no usable slug */
    workspaceNameRequired:  { en: "A workspace name is required",                                es: "El nombre del espacio de trabajo es obligatorio" },
    /** Thrown when /api/admin/workspaces derives a slug another workspace already uses */
    workspaceNameReserved:  { en: "This name is reserved by the app. Please choose another one", es: "La aplicación reserva este nombre. Elige otro, por favor" },
    workspaceSlugTaken:     { en: "A workspace with this name already exists",                   es: "Ya existe un espacio de trabajo con este nombre" },
    /** Thrown when the userTenant record is absent (getFilteredConfigs) */
    userTenantNotFound:     { en: "User tenant membership not found - you may not have access to this workspace", es: "No se encontró la membresía del espacio de trabajo. Es posible que no tenga acceso." },
    /** Thrown when the userTenant record is missing industry or role (getFilteredConfigs) */
    invalidUserTenantData:  { en: "Invalid user tenant data - missing industry or role",         es: "Datos de membresía inválidos: falta la industria o el rol" },
    /** Thrown when the tenantSlug query parameter is missing (getFilteredConfigs) */
    tenantSlugRequired:     { en: "Tenant slug is required",                                     es: "El identificador del espacio de trabajo es obligatorio" },
    /** Thrown when the tenant cannot be found by slug (getFilteredConfigs) */
    tenantNotFound:         { en: "Tenant not found",                                            es: "Espacio de trabajo no encontrado" },
    /** Thrown when the invited user is already a member of the workspace */
    alreadyWorkspaceMember: { en: "This user is already a member of this workspace",             es: "Este usuario ya es miembro de este espacio de trabajo" },
    /** Thrown when the invitation email could not be sent */
    invitationSendFailed:   { en: "We couldn't send the invitation, please try again",           es: "No pudimos enviar la invitación, inténtelo de nuevo" },
    /**
     * Thrown when the queue name is not in the allowed list.
     * Uses interpolate(): "Invalid queueName. Must be one of: {{validNames}}"
     */
    invalidQueueName:       { en: "Invalid queueName. Must be one of: {{validNames}}",           es: "Nombre de cola no válido. Debe ser uno de: {{validNames}}" },
    /**
     * Thrown when the queue action path param is not in the allowed list.
     * Uses interpolate(): "Invalid action. Must be one of: {{validActions}}"
     */
    invalidQueueAction:     { en: "Invalid action. Must be one of: {{validActions}}",            es: "Acción no válida. Debe ser una de: {{validActions}}" },
    /** Thrown when the confirm body field is not true (queue mutations require explicit confirmation) */
    confirmationRequired:   { en: "Confirmation required",                                       es: "Se requiere confirmación" },
    /**
     * Thrown when jobId is missing for a non-drain queue action.
     * Uses interpolate(): "jobId is required for action \"{{action}}\""
     */
    jobIdRequired:          { en: "jobId is required for action \"{{action}}\"",                 es: "Se requiere jobId para la acción \"{{action}}\"" },
    /** Thrown when itemId or category are missing in pdf/extract-and-update */
    pdfMissingRequiredFields: { en: "Missing required fields: itemId and category",              es: "Faltan campos obligatorios: itemId y category" },
    /** Thrown when the Supabase storage deletion fails */
    fileStorageDeleteFailed: { en: "Failed to delete file from storage",                         es: "No se pudo eliminar el archivo del almacenamiento" },
    /** Thrown when the analytics/track request body does not contain an events array */
    eventsArrayRequired:    { en: "Request body must contain an events array",                   es: "El cuerpo de la solicitud debe contener un arreglo de eventos" },
    /**
     * Thrown when too many analytics events are sent in a single request.
     * Uses interpolate(): "Maximum {{max}} events per request (received {{received}})"
     */
    tooManyEvents:          { en: "Maximum {{max}} events per request (received {{received}})",  es: "Máximo {{max}} eventos por solicitud (se recibieron {{received}})" },

    // --- Phase 3: verifyOtp ---

    /** Thrown when the OTP code field is missing or not a string */
    otpCodeRequired:        { en: "Verification code is required",                               es: "El código de verificación es obligatorio" },
    /** Thrown when no verificationToken doc exists for the given email */
    otpNoToken:             { en: "No verification code found. Please request a new magic link.", es: "No se encontró ningún código de verificación. Solicite un nuevo enlace mágico." },
    /** Thrown when the verificationToken doc has passed its 24-hour expiry */
    otpTokenExpired:        { en: "Verification code has expired. Please request a new magic link.", es: "El código de verificación ha expirado. Solicite un nuevo enlace mágico." },
    /** Thrown after exceeding MAX_FAILED_ATTEMPTS incorrect guesses */
    otpTooManyAttempts:     { en: "Too many incorrect attempts. Your code has been invalidated. Please request a new magic link.", es: "Demasiados intentos incorrectos. Su código ha sido invalidado. Solicite un nuevo enlace mágico." },
    /**
     * Thrown on each incorrect OTP guess (before MAX_FAILED_ATTEMPTS).
     * Uses interpolate(): "Incorrect verification code. {{remaining}} attempts remaining."
     */
    otpIncorrectCode:       { en: "Incorrect verification code. {{remaining}} attempts remaining.", es: "Código de verificación incorrecto. Le quedan {{remaining}} intentos." },
    /** Thrown when findOrCreateUser returns null or a document without _id */
    userCreationFailed:     { en: "Failed to create or find user account.",                      es: "No se pudo crear ni encontrar la cuenta de usuario." },
    /** Thrown when a banned user (users.role "banned") tries to sign in via OTP */
    signInNotAllowed:       { en: "This account cannot sign in.",                                es: "Esta cuenta no puede iniciar sesión." },
    /** 401 `session_invalid`: no session, or the user was banned/deleted (verifySessionUser); the client signs out */
    sessionInvalid:         { en: "You need to be logged in to perform this action.",            es: "Debes iniciar sesión para realizar esta acción." },

    // --- Phase 5: Category B — fileSystem/delete ---

    /** Thrown when fileId is missing from the delete request body */
    fileIdRequired:         { en: "fileId is required",                                          es: "Se requiere el ID del archivo" },
    /** Thrown when the file record is not found in the database */
    fileNotFound:           { en: "File not found",                                              es: "Archivo no encontrado" },
    /** Thrown when the file belongs to a different tenant */
    fileTenantMismatch:     { en: "Unauthorized: File belongs to a different tenant",            es: "No autorizado: El archivo pertenece a otro espacio de trabajo" },
    /** Thrown when the user is not the uploader and not an admin */
    fileDeleteNotOwner:     { en: "Unauthorized: You can only delete files you uploaded",        es: "No autorizado: Solo puedes eliminar archivos que tú subiste" },
    /** Thrown when trying to delete a non-empty folder */
    folderNotEmpty:         { en: "Cannot delete a folder that contains files",                  es: "No se puede eliminar una carpeta que contiene archivos" },

    // --- Phase 5: Category B — pdf/extract-and-update ---

    /** Thrown when the user lacks permission to update the item */
    pdfUpdatePermissionDenied: { en: "You don't have permission to update this item",            es: "No tienes permiso para actualizar este elemento" },
    /** Thrown when pdfExtraction is not configured for the category */
    pdfExtractionNotConfigured: { en: "PDF extraction is not configured for this category",      es: "La extracción de PDF no está configurada para esta categoría" },
    /** Thrown when pdfExtraction fieldName is missing from the category config */
    pdfFieldNotConfigured:  { en: "PDF extraction field not configured for this category",       es: "El campo de extracción de PDF no está configurado para esta categoría" },
    /** Thrown when no file exists at the configured PDF field */
    pdfFileNotFound:        { en: "No PDF file found at field: {{fieldName}}",                   es: "No se encontró ningún archivo PDF en el campo: {{fieldName}}" },
    /** Thrown when the file at the PDF field is not a PDF MIME type */
    pdfInvalidMimeType:     { en: "File is not a PDF document. Only PDF files can be extracted.", es: "El archivo no es un documento PDF. Solo se pueden extraer archivos PDF." },
    /** Thrown when the PDF download from storage fails */
    pdfDownloadFailed:      { en: "Failed to download file from storage",                        es: "No se pudo descargar el archivo del almacenamiento" },

    // --- Phase 5: Category B — subscriptions/cancel-scheduled ---

    /** Thrown when the subscription is not found or does not belong to this tenant */
    subscriptionNotFound:   { en: "Subscription not found or you don't have access to it",      es: "Suscripción no encontrada o no tienes acceso a ella" },
    /**
     * Thrown when trying to cancel a subscription that is not in "scheduled" status.
     * Uses interpolate(): "Cannot cancel subscription with status \"{{status}}\". Only scheduled subscriptions can be canceled."
     */
    subscriptionCannotCancelStatus: { en: "Cannot cancel subscription with status \"{{status}}\". Only scheduled subscriptions can be canceled.", es: "No se puede cancelar una suscripción con estado \"{{status}}\". Solo se pueden cancelar suscripciones programadas." },
    /**
     * Thrown when the grace period has expired (less than 48 hours until activation).
     * Uses interpolate(): "Cannot cancel scheduled change - less than 48 hours until activation ({{hours}} hours)"
     */
    subscriptionCancelWindowExpired: { en: "Cannot cancel scheduled change - less than 48 hours until activation ({{hours}} hours)", es: "No se puede cancelar el cambio programado: faltan menos de 48 horas para la activación ({{hours}} horas)" },

    /** Thrown when a paid plan would change between monthly and yearly billing: there is no billing for it yet */
    planChangeInProgress: { en: "Another change to your plan is being saved. Please try again in a moment.", es: "Se está guardando otro cambio de tu plan. Inténtalo de nuevo en un momento." },
    planPeriodSwitchUnavailable: { en: "Switching between monthly and yearly billing isn't available yet. You can choose a plan with your current billing period.", es: "El cambio entre facturación mensual y anual aún no está disponible. Puedes elegir un plan con tu período de facturación actual." },

    // --- Phase 5: Category B — pwa-bridge/poll ---

    /** Returned when the PWA bridge session is not found or has expired */
    pwaBridgeSessionExpired: { en: "Session not found or expired",                               es: "Sesión no encontrada o expirada" },
    /** pwa-bridge/complete: malformed loginSessionId or pairing code */
    pwaBridgeInvalidRequest: { en: "Invalid sign-in request",                                    es: "Solicitud de inicio de sesión no válida" },
    /** State-changing request whose Origin is not this site (CSRF guard) */
    crossSiteRequestRejected: { en: "Request rejected: it did not come from this site",          es: "Solicitud rechazada: no provino de este sitio" },

    // --- Phase 5: Category C — getBulkData ---

    /** Thrown when requests field is not an array */
    bulkRequestsMustBeArray: { en: "requests must be an array",                                  es: "requests debe ser un arreglo" },
    /** Thrown when requests array is empty */
    bulkRequestsRequired:   { en: "requests must be non-empty",                                  es: "requests no puede estar vacío" },
    /**
     * Thrown when the requests array exceeds the maximum allowed categories.
     * Uses interpolate(): "requests exceeds maximum of {{max}} categories"
     */
    bulkRequestsTooMany:    { en: "requests exceeds maximum of {{max}} categories",              es: "requests supera el máximo de {{max}} categorías" },
    /** Thrown when activeTenantId is missing from the bulk request body */
    activeTenantIdRequired: { en: "activeTenantId is required",                                  es: "activeTenantId es obligatorio" },
    /** Thrown when the session tenant does not match the request's activeTenantId */
    forbidden:              { en: "Forbidden",                                                   es: "Acceso denegado" },

    // --- Phase 5: Category C — bulkUpdate ---

    /**
     * Thrown when the Mongoose model is not found for the given category.
     * Uses interpolate(): "Model not found for category: {{category}}"
     */
    modelNotFoundForCategory: { en: "Model not found for category: {{category}}",               es: "Modelo no encontrado para la categoría: {{category}}" },

    // --- Phase 5: Category C — bulkCreate ---

    /**
     * Thrown when the category has not opted into bulk creation.
     * Uses interpolate(): "Bulk creation is not enabled for category '{{category}}'"
     */
    bulkCreateNotEnabled:   { en: "Bulk creation is not enabled for category '{{category}}'",   es: "La creación masiva no está habilitada para la categoría '{{category}}'" },
};

// ---------------------------------------------------------------------------
// Namespace: success — API success response messages (used by serverT in route handlers)
// ---------------------------------------------------------------------------
const success = {
    /** Returned when a new item is created (create route) */
    itemCreated:                     { en: "New {{category}} item created successfully",                                                                   es: "Nuevo elemento de {{category}} creado exitosamente" },
    /** Returned when /api/admin/workspaces is retried for a workspace the caller already created */
    workspaceAlreadyCreated:         { en: "This workspace was already created",                                                                           es: "Este espacio de trabajo ya fue creado" },
    /** Returned when an item is updated (update route) */
    itemUpdated:                     { en: "{{category}} item updated successfully",                                                                       es: "Elemento de {{category}} actualizado exitosamente" },
    /** Returned when a bulk update completes (bulkUpdate route) */
    itemsBulkUpdated:                { en: "Successfully updated {{count}} {{category}} item(s)",                                                          es: "{{count}} elemento(s) de {{category}} actualizados exitosamente" },
    /** Returned when a user successfully joins a workspace (acceptinvite route) */
    workspaceJoined:                 { en: "You have successfully joined the {{workspaceName}}",                                                           es: "Te has unido exitosamente a {{workspaceName}}" },
    /** Returned when a file/folder is renamed (fileSystem/renameItem route) */
    itemRenamed:                     { en: "Renamed successfully",                                                                                         es: "Renombrado exitosamente" },
    /** Returned when a folder is created (fileSystem/createFolder route) */
    folderCreated:                   { en: "Folder created successfully",                                                                                  es: "Carpeta creada exitosamente" },
    /** Returned when a file is deleted (fileSystem/delete route) */
    fileDeleted:                     { en: "File deleted successfully",                                                                                    es: "Archivo eliminado exitosamente" },
    /** Returned when a scheduled subscription change is canceled (subscriptions/cancel-scheduled) */
    scheduledSubscriptionCanceled:   { en: "Scheduled subscription change to {{planName}} has been canceled successfully",                                 es: "El cambio de suscripción programado a {{planName}} ha sido cancelado exitosamente" },
    scheduledSubscriptionCanceledPlanEnds: { en: "The scheduled change to {{planName}} was canceled. Your current plan was also canceled at the payment provider, so it still ends at the end of its period.", es: "El cambio programado a {{planName}} se canceló. Tu plan actual también se canceló en el proveedor de pagos, así que termina igualmente al final de su periodo." },
    /** Returned when assigned items are retrieved (getAssignedItems route) */
    assignedItemsRetrieved:          { en: "Assigned {{category}} retrieved successfully",                                                                 es: "Elementos asignados de {{category}} recuperados exitosamente" },
    /** Returned when global category data is retrieved (global/data route) */
    categoryDataRetrieved:           { en: "{{category}} data retrieved successfully",                                                                     es: "Datos de {{category}} recuperados exitosamente" },
    /** Returned when configs are filtered (getFilteredConfigs route) */
    configsFiltered:                 { en: "Configs filtered successfully",                                                                                es: "Configuraciones filtradas exitosamente" },
    /** Returned when a magic link is sent (auth/send-magic-link route) */
    magicLinkSent:                   { en: "Magic link sent to your email",                                                                                es: "Enlace mágico enviado a tu correo electrónico" },
    /** Returned when PDF extraction completes (pdf/extract-and-update route) */
    pdfExtractionComplete:           { en: "Successfully extracted and updated {{count}} field(s) from PDF",                                               es: "{{count}} campo(s) extraídos y actualizados del PDF exitosamente" },
};

// ---------------------------------------------------------------------------
// Namespace: comments — comment thread component strings
// ---------------------------------------------------------------------------
const comments = {
    addComment:           { en: "Add a comment...",          es: "Agrega un comentario..." },
    cancelEdit:           { en: "Cancel edit",               es: "Cancelar edición" },
    comment:              { en: "Comment",                   es: "Comentario" },
    commentCannotBeEmpty: { en: "Comment cannot be empty",   es: "El comentario no puede estar vacío" },
    comments:             { en: "Comments",                  es: "Comentarios" },
    deleteComment:        { en: "Delete comment",            es: "Eliminar comentario" },
    editComment:          { en: "Edit comment",              es: "Editar comentario" },
    justNow:              { en: "Just now",                  es: "Justo ahora" },
    noCommentsYet:        { en: "No comments yet",           es: "Sin comentarios aún" },
    postComment:          { en: "Post comment",              es: "Publicar comentario" },
    saveComment:          { en: "Save comment",              es: "Guardar comentario" },
    writeAComment:        { en: "Write a comment",           es: "Escribe un comentario" },
};

// ---------------------------------------------------------------------------
// Namespace: dailySummary — the daily email of unread notifications
// All use interpolate(): {{appName}}, {{count}}, {{userName}}
// ---------------------------------------------------------------------------
const dailySummary = {
    subjectOne:   { en: "{{appName}}: you have 1 unread notification",             es: "{{appName}}: tienes 1 notificación sin leer" },
    subjectMany:  { en: "{{appName}}: you have {{count}} unread notifications",    es: "{{appName}}: tienes {{count}} notificaciones sin leer" },
    title:        { en: "Your daily summary",                                      es: "Tu resumen diario" },
    greetingOne:  { en: "Hi {{userName}}, you have 1 unread notification.",        es: "Hola {{userName}}, tienes 1 notificación sin leer." },
    greetingMany: { en: "Hi {{userName}}, you have {{count}} unread notifications.", es: "Hola {{userName}}, tienes {{count}} notificaciones sin leer." },
    view:         { en: "View",                                                    es: "Ver" },
    moreOne:      { en: "+ 1 more notification",                                   es: "+ 1 notificación más" },
    moreMany:     { en: "+ {{count}} more notifications",                          es: "+ {{count}} notificaciones más" },
    open:         { en: "Open {{appName}}",                                        es: "Abrir {{appName}}" },
    reason:       {
        en: "You receive this email, at most once a day, when you have unread notifications in {{appName}}.",
        es: "Recibes este correo, como máximo una vez al día, cuando tienes notificaciones sin leer en {{appName}}.",
    },
    unsubscribe:  { en: "Unsubscribe",                                             es: "Darme de baja" },
    settings:     { en: "Email settings",                                          es: "Ajustes de correo" },
    // The switch in the person's settings
    switchLabel:  { en: "Daily summary email",                                     es: "Correo con el resumen diario" },
    switchHint:   {
        en: "At most one email a day with your unread notifications from all your workspaces.",
        es: "Como máximo un correo al día con tus notificaciones sin leer de todos tus espacios de trabajo.",
    },
    notSending:   { en: "This app is not sending the summary at the moment.",      es: "Esta aplicación no está enviando el resumen en este momento." },
    notLoaded:    { en: "Your current setting could not be loaded. Reload the page.", es: "No se pudo cargar tu ajuste actual. Recarga la página." },
    notSaved:     { en: "Your change was not saved. Please try again.",            es: "Tu cambio no se guardó. Inténtalo de nuevo." },
    // The page behind the unsubscribe link
    stopTitle:    { en: "Stop the daily summary?",                                 es: "¿Dejar de recibir el resumen diario?" },
    stopBody:     {
        en: "You will no longer get the daily email with your unread {{appName}} notifications. Sign-in and invitation emails still arrive.",
        es: "Ya no recibirás el correo diario con tus notificaciones sin leer de {{appName}}. Los correos de acceso e invitación seguirán llegando.",
    },
    stopButton:   { en: "Yes, stop it",                                            es: "Sí, no recibirlo más" },
    stoppedTitle: { en: "You are unsubscribed",                                    es: "Te has dado de baja" },
    stoppedBody:  {
        en: "The daily summary from {{appName}} is off. You can turn it on again in your settings at any time.",
        es: "El resumen diario de {{appName}} está desactivado. Puedes volver a activarlo en tus ajustes cuando quieras.",
    },
    badLinkTitle: { en: "This link does not work",                                 es: "Este enlace no funciona" },
    badLinkBody:  {
        en: "It is incomplete or too old. You can turn the daily summary off in your settings.",
        es: "Está incompleto o es demasiado antiguo. Puedes desactivar el resumen diario en tus ajustes.",
    },
    openSettings: { en: "Open my settings",                                        es: "Abrir mis ajustes" },
    tryAgain:     { en: "That did not work. Please try again in a minute.",        es: "No ha funcionado. Inténtalo de nuevo en un minuto." },
};

// ---------------------------------------------------------------------------
// Build the exported object
// ---------------------------------------------------------------------------

type UiStrings = {
    // Namespaces
    common: typeof common;
    forms: typeof forms;
    /** Confirmation modal sub-keys (areYouSure, yesImSure, etc.) */
    confirmDialog: typeof confirmNs;
    /** Creation/bulk-create sub-keys (createNew, bulkCreate, etc.) */
    creation: typeof createNs;
    nav: typeof nav;
    notifications: typeof notifications;
    status: typeof status;
    auth: typeof auth;
    preferences: typeof preferences;
    pwa: typeof pwa;
    /** Queue management dashboard strings */
    queue: typeof queueNs;
    /** System-owner billing operator page strings */
    billingAdmin: typeof billingAdmin;
    workspace: typeof workspace;
    quickMenu: typeof quickMenu;
    /** Subscription plan cards */
    planPicker: typeof planPicker;
    files: typeof files;
    /** Filter panel chrome strings */
    filters: typeof filters;
    /** Comment thread component strings */
    comments: typeof comments;
    /** Server-side API error messages (used by sanitizeDbError + UserFacingError key variant) */
    errors: typeof errors;
    /** Server-side API success response messages (used by serverT in route handlers) */
    success: typeof success;
    /** The daily email of unread notifications */
    dailySummary: typeof dailySummary;

    // Flat aliases — all 28 original top-level keys kept for backward compat
    save: LocaleValue;
    cancel: LocaleValue;
    delete: LocaleValue;
    edit: LocaleValue;
    view: LocaleValue;
    back: LocaleValue;
    next: LocaleValue;
    remove: LocaleValue;
    /** Pure LocaleValue: { en: "Confirm", es: "Confirmar" } */
    confirm: LocaleValue;
    /** Pure LocaleValue: { en: "Create", es: "Crear" } */
    create: LocaleValue;
    selectAnOption: LocaleValue;
    searchOptions: LocaleValue;
    noOptionsFound: LocaleValue;
    filterBy: LocaleValue;
    createNew: LocaleValue;
    bulkCreate: LocaleValue;
    singleItem: LocaleValue;
    loading: LocaleValue;
    noResults: LocaleValue;
    noResultsFor: LocaleValue;
    noRelatedItemsFound: LocaleValue;
    areYouSure: LocaleValue;
    areYouSureDelete: LocaleValue;
    yesImSure: LocaleValue;
    noCancel: LocaleValue;
    moreActions: LocaleValue;
    moveUp: LocaleValue;
    moveDown: LocaleValue;
};

export const uiStrings: UiStrings = {
    // Namespaces
    common,
    forms,
    confirmDialog: confirmNs,
    creation: createNs,
    nav,
    notifications,
    status,
    auth,
    preferences,
    pwa,
    queue: queueNs,
    billingAdmin,
    workspace,
    quickMenu,
    planPicker,
    files,
    filters,
    comments,
    errors,
    success,
    dailySummary,

    // Flat aliases — point to the same objects as their namespaced equivalents
    // so reference equality holds for consumers: uiStrings.save === uiStrings.common.save
    save:               common.save,
    cancel:             common.cancel,
    delete:             common.delete,
    edit:               common.edit,
    view:               common.view,
    back:               common.back,
    next:               common.next,
    remove:             common.remove,
    // confirm and create are pure LocaleValue aliases (pointing to the sub-key
    // inside their respective namespaces so the string value is the same object)
    confirm:            confirmNs.confirm,
    create:             createNs.create,
    selectAnOption:     forms.selectAnOption,
    searchOptions:      forms.searchOptions,
    noOptionsFound:     forms.noOptionsFound,
    filterBy:           forms.filterBy,
    createNew:          createNs.createNew,
    bulkCreate:         createNs.bulkCreate,
    singleItem:         createNs.singleItem,
    loading:            common.loading,
    noResults:          common.noResults,
    noResultsFor:       common.noResultsFor,
    noRelatedItemsFound: common.noRelatedItemsFound,
    areYouSure:         confirmNs.areYouSure,
    areYouSureDelete:   confirmNs.areYouSureDelete,
    yesImSure:          confirmNs.yesImSure,
    noCancel:           confirmNs.noCancel,
    moreActions:        quickMenu.moreActions,
    moveUp:             quickMenu.moveUp,
    moveDown:           quickMenu.moveDown,
};
