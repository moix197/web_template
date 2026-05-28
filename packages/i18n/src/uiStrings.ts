/**
 * Static dictionary for hardcoded UI chrome strings.
 *
 * Shape: nested namespaces where every leaf is `{ en: string; es: string }`.
 * Flat top-level aliases (e.g. `uiStrings.save`) are assigned at the bottom
 * so existing consumers continue to work without change.
 *
 * Note on "confirm" and "create" namespaces:
 *   The 28 original flat keys include `confirm` and `create` which collide with
 *   namespace names. These two namespace objects are constructed so that they also
 *   carry `en`/`es` at the top level (matching their legacy flat-alias values).
 *   That way `uiStrings.confirm[locale]` still resolves to "Confirm"/"Confirmar"
 *   AND `uiStrings.confirm.areYouSure` resolves to the sub-key.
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
    unknownSize:    { en: "Unknown size",   es: "Tamaño desconocido" },
    tryDifferentSearch: { en: "Try a different search term", es: "Intenta un término diferente" },
    relatedItemsWillAppear: { en: "Related items will appear here based on your current page", es: "Los elementos relacionados aparecerán aquí según la página actual" },
    manage:         { en: "Manage",         es: "Gestionar" },
    add:            { en: "Add",            es: "Agregar" },
    pressEscToClose: { en: "Press Esc to close", es: "Presiona Esc para cerrar" },
    searchOrJumpTo: { en: "Search or jump to...", es: "Buscar o ir a..." },
    loadingRelatedItems: { en: "Loading related items...", es: "Cargando elementos relacionados..." },
};

// ---------------------------------------------------------------------------
// Namespace: forms — labels, placeholders, and messages used in form controls
// ---------------------------------------------------------------------------
const forms = {
    selectAnOption:     { en: "Select an option...",   es: "Selecciona una opción..." },
    searchOptions:      { en: "Search options...",     es: "Buscar opciones..." },
    noOptionsFound:     { en: "No options found",      es: "No se encontraron opciones" },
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
    orContinueWith:     { en: "or continue with",      es: "o continuar con" },
};

// ---------------------------------------------------------------------------
// Namespace: confirm — confirmation modal defaults
//
// Also carries top-level `en`/`es` so that the legacy flat alias
// `uiStrings.confirm[locale]` resolves to "Confirm"/"Confirmar".
// ---------------------------------------------------------------------------
const confirmNs = {
    // Legacy flat-alias value embedded directly in the namespace
    en: "Confirm",
    es: "Confirmar",
    // Sub-keys
    confirm:          { en: "Confirm",                                          es: "Confirmar" },
    areYouSure:       { en: "Are you sure?",                                    es: "¿Estás seguro?" },
    areYouSureDelete: { en: "Are you sure you want to delete this item?",       es: "¿Estás seguro de que deseas eliminar este elemento?" },
    yesImSure:        { en: "Yes, I'm sure",                                    es: "Sí, estoy seguro" },
    noCancel:         { en: "No, cancel",                                       es: "No, cancelar" },
    deleteThisPreset: { en: "Delete this preset?",                              es: "¿Eliminar este preset?" },
    cannotBeUndone:   { en: "This action cannot be undone.",                    es: "Esta acción no se puede deshacer." },
};

// ---------------------------------------------------------------------------
// Namespace: create — creation / bulk-create labels
//
// Also carries top-level `en`/`es` so that the legacy flat alias
// `uiStrings.create[locale]` resolves to "Create"/"Crear".
// ---------------------------------------------------------------------------
const createNs = {
    // Legacy flat-alias value embedded directly in the namespace
    en: "Create",
    es: "Crear",
    // Sub-keys
    create:      { en: "Create",       es: "Crear" },
    createNew:   { en: "Create new",   es: "Crear nuevo" },
    bulkCreate:  { en: "Bulk create",  es: "Creación masiva" },
    singleItem:  { en: "Single item",  es: "Elemento individual" },
};

// ---------------------------------------------------------------------------
// Namespace: nav — navigation labels in the sidebar and topbar
// ---------------------------------------------------------------------------
const nav = {
    home:               { en: "Home",                   es: "Inicio" },
    import:             { en: "Import",                 es: "Importar" },
    systemAdmin:        { en: "System admin",           es: "Admin del sistema" },
    queueManagement:    { en: "Queue management",       es: "Gestión de cola" },
    newWorkspace:       { en: "Create new workspace",   es: "Crear nuevo espacio" },
    manageWorkspace:    { en: "Manage workspace",       es: "Gestionar espacio" },
    workspace:          { en: "Workspace",              es: "Espacio de trabajo" },
    workspaces:         { en: "Workspaces",             es: "Espacios de trabajo" },
    selectWorkspace:    { en: "Select workspace",       es: "Seleccionar espacio" },
    none:               { en: "None",                   es: "Ninguno" },
    viewAll:            { en: "View All",               es: "Ver todo" },
    relatedTo:          { en: "Related to",             es: "Relacionado con" },
    parentOf:           { en: "Parent",                 es: "Padre" },
    siblingOf:          { en: "Sibling",                es: "Hermano" },
};

// ---------------------------------------------------------------------------
// Namespace: notifications — notification dropdown chrome strings
// ---------------------------------------------------------------------------
const notifications = {
    notifications:      { en: "Notifications",             es: "Notificaciones" },
    markAllRead:        { en: "Mark all read",              es: "Marcar todo como leído" },
    noNotificationsYet: { en: "No notifications yet",       es: "Sin notificaciones aún" },
    refresh:            { en: "Refresh",                    es: "Actualizar" },
    systemSender:       { en: "System",                     es: "Sistema" },
    nNew:               { en: "new",                        es: "nuevas" },
    unread:             { en: "Unread",                     es: "No leído" },
    read:               { en: "Read",                       es: "Leído" },
};

// ---------------------------------------------------------------------------
// Namespace: status — UI status label strings (not enum values)
// ---------------------------------------------------------------------------
const status = {
    active:     { en: "Active",       es: "Activo" },
    inactive:   { en: "Inactive",     es: "Inactivo" },
    all:        { en: "All",          es: "Todos" },
    filterAll:  { en: "All statuses", es: "Todos los estados" },
};

// ---------------------------------------------------------------------------
// Namespace: auth — login / logout strings
// ---------------------------------------------------------------------------
const auth = {
    signInWithGoogle:   { en: "Sign in with Google",                    es: "Iniciar sesión con Google" },
    logOut:             { en: "Log out",                                es: "Cerrar sesión" },
    signInWithEmail:    { en: "Sign in with email",                     es: "Iniciar sesión con correo" },
    sendMagicLink:      { en: "Send magic link",                        es: "Enviar enlace mágico" },
    checkYourEmail:     { en: "Check your email!",                      es: "¡Revisa tu correo!" },
    weSentMagicLinkTo:  { en: "We sent a magic link to",                es: "Enviamos un enlace mágico a" },
    linkExpiresIn24h:   { en: "The link expires in 24 hours",           es: "El enlace expira en 24 horas" },
    tryDifferentEmail:  { en: "Try a different email",                  es: "Intentar con otro correo" },
    signInToContinue:   { en: "Sign in to your account to continue",    es: "Inicia sesión para continuar" },
    welcomeBackTo:      { en: "Welcome back to",                        es: "Bienvenido de vuelta a" },
    enterYourCode:      { en: "Enter your 6-digit code",                es: "Ingresa tu código de 6 dígitos" },
    weSentCodeTo:       { en: "We sent a verification code to",         es: "Enviamos un código de verificación a" },
    checkEmailForCode:  { en: "Check your email for the 6-digit code",  es: "Revisa tu correo para el código de 6 dígitos" },
    verifyCode:         { en: "Verify code",                            es: "Verificar código" },
};

// ---------------------------------------------------------------------------
// Namespace: preferences — user preferences panel strings
// ---------------------------------------------------------------------------
const preferences = {
    preferences:    { en: "Preferences",   es: "Preferencias" },
    language:       { en: "Language",      es: "Idioma" },
    theme:          { en: "Theme",         es: "Tema" },
    dark:           { en: "Dark",          es: "Oscuro" },
    light:          { en: "Light",         es: "Claro" },
    system:         { en: "System",        es: "Sistema" },
    save:           { en: "Save",          es: "Guardar" },
};

// ---------------------------------------------------------------------------
// Namespace: pwa — PWA install banner strings
// ---------------------------------------------------------------------------
const pwa = {
    installTitle:       { en: "Install Timioo",                                                                         es: "Instalar Timioo" },
    installAction:      { en: "Install",                                                                                es: "Instalar" },
    installDescBrowser: { en: "Add Timioo to your home screen for quick access — no browser bar, launches like a native app.", es: "Agrega Timioo a tu pantalla de inicio para acceso rápido — sin barra del navegador, se abre como app nativa." },
    installDescIos:     { en: "To install Timioo, tap the Share icon and choose 'Add to Home Screen'.",                 es: "Para instalar Timioo, toca el ícono de Compartir y elige 'Agregar a pantalla de inicio'." },
    installedSuccess:   { en: "Timioo installed!",                                                                      es: "¡Timioo instalado!" },
    installCancelled:   { en: "Installation cancelled.",                                                                es: "Instalación cancelada." },
};

// ---------------------------------------------------------------------------
// Namespace: import — data import page strings
// ---------------------------------------------------------------------------
const importNs = {
    dataImport:         { en: "Data Import",                    es: "Importación de datos" },
    pasteOrUpload:      { en: "Paste a JSON array or upload a .json file. System owners only.", es: "Pega un array JSON o sube un archivo .json. Solo para propietarios del sistema." },
    configKey:          { en: "Config key",                     es: "Clave de configuración" },
    configKeyHelper:    { en: "leave blank to use tenant industry", es: "dejar en blanco para usar la industria del tenant" },
    jsonRecords:        { en: "JSON records",                   es: "Registros JSON" },
    orUploadFile:       { en: "Or upload a .json file",         es: "O sube un archivo .json" },
    dryRun:             { en: "Dry run",                        es: "Ejecución de prueba" },
    dryRunDesc:         { en: "validate without writing to the database", es: "validar sin escribir en la base de datos" },
    continueOnError:    { en: "Continue on error",              es: "Continuar en caso de error" },
    continueOnErrorDesc: { en: "don't stop when a record fails", es: "no parar cuando un registro falla" },
    runDryRun:          { en: "Run dry run",                    es: "Ejecutar prueba" },
    importData:         { en: "Import data",                    es: "Importar datos" },
    /**
     * Used with interpolate(): "Dry run complete — {{count}} records validated"
     */
    dryRunComplete:     { en: "Dry run complete — {{count}} records validated",               es: "Prueba completa — {{count}} registros validados" },
    /**
     * Used with interpolate(): "Import complete — {{succeeded}} succeeded, {{failed}} failed"
     */
    importComplete:     { en: "Import complete — {{succeeded}} succeeded, {{failed}} failed", es: "Importación completa — {{succeeded}} exitosos, {{failed}} fallidos" },
    noActiveTenant:     { en: "No active tenant selected",      es: "No hay espacio activo seleccionado" },
    invalidJson:        { en: "Invalid JSON",                   es: "JSON inválido" },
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
    viewExistingData:       { en: "view existing data",                              es: "ver los datos existentes" },
};

// ---------------------------------------------------------------------------
// Namespace: quickMenu — inline row-action menu labels
// ---------------------------------------------------------------------------
const quickMenu = {
    moreActions:    { en: "More actions",   es: "Más acciones" },
    moveUp:         { en: "Move Up",        es: "Subir" },
    moveDown:       { en: "Move Down",      es: "Bajar" },
};

// ---------------------------------------------------------------------------
// Namespace: files — file-management component strings
// ---------------------------------------------------------------------------
const files = {
    preview:        { en: "Preview",            es: "Vista previa" },
    open:           { en: "Open",               es: "Abrir" },
    delete:         { en: "Delete",             es: "Eliminar" },
    unknownSize:    { en: "Unknown size",        es: "Tamaño desconocido" },
    upload:         { en: "Upload",             es: "Subir" },
    replace:        { en: "Replace",            es: "Reemplazar" },
    extractPdf:     { en: "Extract from PDF",   es: "Extraer del PDF" },
    noFile:         { en: "No file",            es: "Sin archivo" },
};

// ---------------------------------------------------------------------------
// Build the exported object
// ---------------------------------------------------------------------------

/**
 * `confirm` and `create` are both namespace objects AND carry `en`/`es` at the
 * top level so that the 28 existing flat-alias consumers — which read
 * `uiStrings.confirm[locale]` and `uiStrings.create[locale]` — continue to
 * work unmodified.  The sub-keys (`areYouSure`, etc.) are still reachable via
 * `uiStrings.confirm.areYouSure`.
 */
type ConfirmNs = typeof confirmNs;
type CreateNs = typeof createNs;

type UiStrings = {
    // Namespaces
    common: typeof common;
    forms: typeof forms;
    /** Dual-purpose: namespace AND legacy locale value { en: "Confirm", es: "Confirmar" } */
    confirm: ConfirmNs;
    /** Dual-purpose: namespace AND legacy locale value { en: "Create", es: "Crear" } */
    create: CreateNs;
    nav: typeof nav;
    notifications: typeof notifications;
    status: typeof status;
    auth: typeof auth;
    preferences: typeof preferences;
    pwa: typeof pwa;
    import: typeof importNs;
    workspace: typeof workspace;
    quickMenu: typeof quickMenu;
    files: typeof files;

    // Flat aliases — all 28 original top-level keys kept for backward compat
    save: LocaleValue;
    cancel: LocaleValue;
    delete: LocaleValue;
    edit: LocaleValue;
    view: LocaleValue;
    back: LocaleValue;
    next: LocaleValue;
    remove: LocaleValue;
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
    // confirm and create serve as both the namespace and the flat locale value.
    // The `en`/`es` keys on the namespace objects satisfy the flat alias contract.
    confirm: confirmNs,
    create: createNs,
    nav,
    notifications,
    status,
    auth,
    preferences,
    pwa,
    import: importNs,
    workspace,
    quickMenu,
    files,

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
