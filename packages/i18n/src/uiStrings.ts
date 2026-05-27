/**
 * Static dictionary for hardcoded UI chrome strings.
 * Keys are stable identifiers; values are locale maps with at minimum "en" and "es".
 */
export const uiStrings: Record<string, Record<string, string>> = {
    // Action buttons
    create: { en: "Create", es: "Crear" },
    save: { en: "Save", es: "Guardar" },
    cancel: { en: "Cancel", es: "Cancelar" },
    delete: { en: "Delete", es: "Eliminar" },
    confirm: { en: "Confirm", es: "Confirmar" },
    edit: { en: "Edit", es: "Editar" },
    view: { en: "View", es: "Ver" },
    back: { en: "Back", es: "Atrás" },
    next: { en: "Next", es: "Siguiente" },
    remove: { en: "Remove", es: "Eliminar" },

    // Form placeholders / labels
    selectAnOption: { en: "Select an option...", es: "Selecciona una opción..." },
    searchOptions: { en: "Search options...", es: "Buscar opciones..." },
    noOptionsFound: { en: "No options found", es: "No se encontraron opciones" },
    filterBy: { en: "Filter by", es: "Filtrar por" },

    // Create / navigation
    createNew: { en: "Create new", es: "Crear nuevo" },
    bulkCreate: { en: "Bulk create", es: "Creación masiva" },
    singleItem: { en: "Single item", es: "Elemento individual" },

    // Status / feedback
    loading: { en: "Loading...", es: "Cargando..." },
    noResults: { en: "No results", es: "Sin resultados" },
    noResultsFor: { en: "No results for", es: "Sin resultados para" },
    noRelatedItemsFound: { en: "No related items found", es: "No se encontraron elementos relacionados" },

    // Confirm modal defaults
    areYouSure: { en: "Are you sure?", es: "¿Estás seguro?" },
    areYouSureDelete: { en: "Are you sure you want to delete this item?", es: "¿Estás seguro de que deseas eliminar este elemento?" },
    yesImSure: { en: "Yes, I'm sure", es: "Sí, estoy seguro" },
    noCancel: { en: "No, cancel", es: "No, cancelar" },

    // Quick menu
    moreActions: { en: "More actions", es: "Más acciones" },
    moveUp: { en: "Move Up", es: "Subir" },
    moveDown: { en: "Move Down", es: "Bajar" },
};
