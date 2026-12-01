/**
 * Minimal typed-by-convention i18n layer.
 *
 * English source text doubles as the key, so a missing translation falls back
 * to readable English instead of a raw identifier. Spanish is the default for
 * new installs; the choice is persisted in Settings.
 */

export type Language = 'en' | 'es';

const ES: Record<string, string> = {
  /* Shell and navigation */
  Overview: 'Resumen',
  Files: 'Archivos',
  Folders: 'Carpetas',
  Map: 'Mapa',
  Cleanup: 'Limpieza',
  Apps: 'Aplicaciones',
  Settings: 'Ajustes',
  Scan: 'Analizar',
  'Scanning.': 'Analizando…',
  'Scanning · {n} files': 'Analizando · {n} archivos',
  Ready: 'Listo',
  'Free space': 'Espacio libre',
  '{size} free': '{size} libres',
  'Move to Recycle Bin': 'Mover a la Papelera',
  Clear: 'Limpiar',
  'Keyboard shortcuts': 'Atajos de teclado',
  'clear': 'limpiar',
  'rescan': 'reanalizar',
  'delete': 'eliminar',
  'local only': 'solo local',
  'Open settings': 'Abrir ajustes',
  '{n} items selected': '{n} elementos seleccionados',
  '{size} to free': '{size} para liberar',
  'Views': 'Vistas',
  'selected': 'seleccionados',
  'selected.one': 'seleccionado',
  'selected.many': 'seleccionados',
  'to free': 'para liberar',
  'Preparing the walk.': 'Preparando el recorrido.',
  'Scan progress': 'Progreso del análisis',
  'Indexing locally': 'Indexando localmente',
  'Cancel scan': 'Cancelar análisis',
  'Scanning…': 'Analizando…',
  '{size} free on {root}': '{size} libres en {root}',
  'Scan cancelled': 'Análisis cancelado',
  'The previous snapshot was kept.': 'Se conservó la instantánea anterior.',
  'Scan failed': 'Error en el análisis',
  'Scan could not start': 'No se pudo iniciar el análisis',
  'Scan complete': 'Análisis completado',
  '{files} files · {size} indexed.': '{files} archivos · {size} indexados.',
  'Scan finished, but the view could not refresh': 'El análisis terminó, pero la vista no se pudo actualizar',
  'Could not refresh the view': 'No se pudo actualizar la vista',
  'Could not load files': 'No se pudieron cargar los archivos',
  'Could not load cleanup suggestions': 'No se pudieron cargar las sugerencias de limpieza',
  'Could not read installed apps': 'No se pudieron leer las aplicaciones instaladas',
  'Settings not saved': 'Ajustes no guardados',
  'Could not start Kerf': 'No se pudo iniciar Kerf',

  /* Shared words */
  'Collapse groups': 'Contraer grupos',
  'Laying out map…': 'Componiendo el mapa…',
  'Nothing to draw here': 'Nada que dibujar aquí',
  'Map details': 'Detalles del mapa',
  'All': 'Todos',
  'All categories': 'Todas las categorías',
  'File': 'Archivo',
  'Folder': 'Carpeta',
  'file': 'archivo',
  'files': 'archivos',
  'item': 'elemento',
  'items': 'elementos',
  'group': 'grupo',
  'groups': 'grupos',
  'suggestion': 'sugerencia',
  'suggestions': 'sugerencias',
  'app': 'aplicación',
  'apps': 'aplicaciones',
  'game': 'juego',
  'games': 'juegos',
  'project': 'proyecto',
  'projects': 'proyectos',
  'title': 'título',
  'titles': 'títulos',
  'workspace': 'espacio de trabajo',
  'workspaces': 'espacios de trabajo',
  'used': 'usado',
  'free': 'libres',
  'total': 'total',
  'of': 'de',
  'this item': 'este elemento',
  'unknown': 'desconocido',
  'just now': 'ahora mismo',
  '{n} min ago': 'hace {n} min',
  '1 hour ago': 'hace 1 hora',
  '{n} hours ago': 'hace {n} horas',
  'yesterday': 'ayer',
  '{n} days ago': 'hace {n} días',
  'last week': 'la semana pasada',
  '{n} weeks ago': 'hace {n} semanas',
  'last month': 'el mes pasado',
  '{n} months ago': 'hace {n} meses',
  'last year': 'el año pasado',
  '{n} years ago': 'hace {n} años',
  'Admin': 'Admin',
  'est.': 'est.',
  'Open': 'Abrir',
  'Open folder': 'Abrir carpeta',
  'Open map': 'Abrir mapa',
  'Open in map': 'Abrir en el mapa',
  'Select': 'Seleccionar',
  'Selected': 'Seleccionado',
  'Clear filter': 'Quitar filtro',
  'View all': 'Ver todo',
  'Back': 'Atrás',
  'Up one level': 'Subir un nivel',
  'Details': 'Detalles',
  'Actions': 'Acciones',
  'Name': 'Nombre',
  'Category': 'Categoría',
  'Location': 'Ubicación',
  'Modified': 'Modificado',
  'Size': 'Tamaño',
  'Type': 'Tipo',
  'Children': 'Elementos',
  'Share': 'Proporción',
  'Reveal in Explorer': 'Mostrar en el Explorador',
  'Copy full path': 'Copiar ruta completa',
  'Copy path': 'Copiar ruta',
  'Dismiss notification': 'Descartar notificación',
  'Cancel': 'Cancelar',
  'Close': 'Cerrar',
  'Working…': 'Procesando…',

  /* Categories */
  Video: 'Vídeo',
  Audio: 'Audio',
  Images: 'Imágenes',
  Documents: 'Documentos',
  Archives: 'Archivos comprimidos',
  Development: 'Desarrollo',
  Applications: 'Aplicaciones',
  Games: 'Juegos',
  'App data': 'Datos de aplicaciones',
  'AI models': 'Modelos de IA',
  System: 'Sistema',
  Other: 'Otros',
  'Docs': 'Documentos',
  'Dev': 'Desarrollo',

  /* Group kinds */
  Steam: 'Steam',
  'Epic Games': 'Epic Games',
  GOG: 'GOG',
  EA: 'EA',
  Ubisoft: 'Ubisoft',
  Xbox: 'Xbox',
  'Battle.net': 'Battle.net',
  Riot: 'Riot',
  Amazon: 'Amazon',
  'itch.io': 'itch.io',
  Project: 'Proyecto',
  Projects: 'Proyectos',
  Custom: 'Personalizado',

  /* Welcome */
  'Welcome': 'Bienvenido',
  'Local disk explorer': 'Explorador de disco local',
  'See where your space went.': 'Descubre adónde fue tu espacio.',
  'Pick a drive or folder. Kerf maps every byte by category, surfaces the largest files and lets you reclaim space without leaving the Recycle Bin behind.':
    'Elige una unidad o carpeta. Kerf asigna cada byte a una categoría, muestra los archivos más grandes y te permite recuperar espacio sin renunciar a la Papelera de reciclaje.',
  'Available drives': 'Unidades disponibles',
  'or choose a folder': 'o elige una carpeta',
  'Everything stays on this device. Your files are never uploaded.':
    'Todo permanece en este equipo. Tus archivos nunca se suben.',
  'Local disk': 'Disco local',
  'Scan {mount} {label}': 'Analizar {mount} {label}',
  '{size} total': '{size} en total',
  'Scan a drive': 'Analizar una unidad',
  'Choose folder': 'Elegir carpeta',
  'No snapshot': 'Sin instantánea',
  'Nothing scanned yet': 'Aún no hay nada analizado',
  'Choose a drive or folder to build your first snapshot.':
    'Elige una unidad o carpeta para crear tu primera instantánea.',
  'No files to list yet': 'Aún no hay archivos que listar',
  'Run a scan and the 500 largest files will appear here, sortable and ready to clean up.':
    'Analiza una unidad y los 500 archivos más grandes aparecerán aquí, ordenados y listos para limpiar.',
  'No smart groups yet': 'Aún no hay grupos inteligentes',
  'Once a scan finds games, projects or pinned folders, they will be collected here.':
    'Cuando un análisis encuentre juegos, proyectos o carpetas fijadas, se reunirán aquí.',
  'The map is empty': 'El mapa está vacío',
  'A completed scan fills this canvas with a proportional map of everything on disk.':
    'Un análisis completado llena este lienzo con un mapa proporcional de todo el disco.',
  'Nothing to clean yet': 'Aún no hay nada que limpiar',
  'Run a scan and conservative cleanup suggestions will appear here.':
    'Analiza una unidad y aquí aparecerán sugerencias de limpieza conservadoras.',
  'No apps to list yet': 'Aún no hay aplicaciones que listar',
  'Run a scan to match installed applications against the folders on disk.':
    'Analiza una unidad para vincular las aplicaciones instaladas con las carpetas del disco.',

  /* Overview */
  'Scanned folder': 'Carpeta analizada',
  '{size} scanned': '{size} analizados',
  'on disk': 'en disco',
  'scanned in {n}s': 'analizado en {n} s',
  'Local disk {mount}': 'Disco local {mount}',
  '{pct} used': '{pct} usado',
  'of {size}': 'de {size}',
  '{pct} of the disk is used': '{pct} del disco está en uso',
  'Scanned bytes by category': 'Bytes analizados por categoría',
  'Categories': 'Categorías',
  'Largest files': 'Archivos más grandes',
  'Top {n} of {total} files': 'Los {n} mayores de {total} archivos',
  'Folders that behave like apps': 'Carpetas que funcionan como aplicaciones',
  'Bytes': 'Bytes',
  'Largest': 'Mayores',
  'Click to filter this category': 'Haz clic para filtrar esta categoría',
  '{label}, {size}, {pct} of scanned bytes': '{label}, {size}, {pct} de los bytes analizados',
  'largest item': 'elemento mayor',
  'largest items': 'elementos mayores',
  'Scan again': 'Analizar de nuevo',

  /* Files */
  'All scan results': 'Todos los resultados',
  'No folder scanned': 'Ninguna carpeta analizada',
  'indexed': 'indexados',
  'Search file names...': 'Buscar nombres de archivo...',
  'Search file names': 'Buscar nombres de archivo',
  'Clear search': 'Borrar búsqueda',
  'Filter by category': 'Filtrar por categoría',
  'Sort files': 'Ordenar archivos',
  'Sort: Size': 'Ordenar: Tamaño',
  'Sort: Name': 'Ordenar: Nombre',
  'Sort: Modified': 'Ordenar: Modificado',
  'Loading files…': 'Cargando archivos…',
  'Searching…': 'Buscando…',
  'No files match this view': 'Ningún archivo coincide con esta vista',
  'No files indexed yet': 'Aún no hay archivos indexados',
  'Try a different name, path or category filter.':
    'Prueba otro nombre, ruta o filtro de categoría.',
  'Run a scan and the largest files will appear here.':
    'Analiza una unidad y los archivos más grandes aparecerán aquí.',
  'Clear filters': 'Borrar filtros',

  /* Folders */
  'Nothing in this filter': 'Nada en este filtro',
  'Try another group type or show all detected folders.':
    'Prueba otro tipo de grupo o muestra todas las carpetas detectadas.',
  'Show all groups': 'Mostrar todos los grupos',
  'Mark a folder as a group': 'Marcar una carpeta como grupo',
  'Filter smart groups': 'Filtrar grupos inteligentes',
  '{n} of {m} groups': '{n} de {m} grupos',
  '{n} installed titles': '{n} títulos instalados',
  '{n} detected workspaces': '{n} espacios de trabajo detectados',
  '{n} detected workspace': '1 espacio de trabajo detectado',
  'pinned by you': 'fijados por ti',
  'of largest': 'del mayor',
  '{pct} of largest': '{pct} del mayor',
  'relative size': 'tamaño relativo',
  '{pct} relative size': '{pct} del tamaño',
  'Smart groups': 'Grupos inteligentes',
  'Game libraries, development workspaces and folders you pin yourself — each one is a single element in the map.':
    'Bibliotecas de juegos, espacios de desarrollo y carpetas que fijes tú: cada una es un solo elemento del mapa.',
  'Groups are detected from Steam, Epic Games, GOG, EA, Ubisoft, Xbox, Battle.net and project markers such as .git or Cargo.toml.':
    'Los grupos se detectan en Steam, Epic Games, GOG, EA, Ubisoft, Xbox, Battle.net y marcadores de proyecto como .git o Cargo.toml.',
  'Mark a project, game library or any folder as a group. It becomes one tile in the map and one card here.':
    'Marca un proyecto, una biblioteca de juegos o cualquier carpeta como grupo. Se convierte en una ficha del mapa y una tarjeta aquí.',

  /* Cleanup */
  'Space you can probably get back': 'Espacio que probablemente puedas recuperar',
  'Conservative suggestions from your snapshot. Nothing is selected automatically; review each item and use the same confirmation as any other deletion.':
    'Sugerencias conservadoras a partir de tu instantánea. Nada se selecciona automáticamente; revisa cada elemento y usa la misma confirmación que en cualquier otro borrado.',
  'Select all low risk': 'Seleccionar todo de bajo riesgo',
  'Potential': 'Potencial',
  'Low risk': 'Bajo riesgo',
  'Needs admin': 'Requiere administrador',
  'Review before deleting': 'Revisa antes de borrar',
  'of suggestions': 'de las sugerencias',
  '{pct} of suggestions': '{pct} de las sugerencias',
  'Filter cleanup suggestions by risk': 'Filtrar sugerencias de limpieza por riesgo',
  'Medium risk': 'Riesgo medio',
  'High risk': 'Riesgo alto',
  'Low': 'Bajo',
  'Medium': 'Medio',
  'High': 'Alto',
  'No cleanup candidates': 'Sin candidatos de limpieza',
  'No old installers, temporary folders or stale development caches matched the current rules. You can edit the cleanup rules in Settings.':
    'Ningún instalador antiguo, carpeta temporal o caché de desarrollo obsoleta coincide con las reglas actuales. Puedes editar las reglas de limpieza en Ajustes.',
  'Suggestions are heuristics. Keep anything you still need; the dry-run switch in Settings previews a batch without touching disk.':
    'Las sugerencias son heurísticas. Conserva lo que aún necesites; el modo de simulación de Ajustes previsualiza un lote sin tocar el disco.',
  'User temporary files': 'Archivos temporales del usuario',
  '%TEMP%: leftover installers, extraction folders and process debris.':
    '%TEMP%: instaladores sobrantes, carpetas de extracción y restos de procesos.',
  'Windows temporary files': 'Archivos temporales de Windows',
  'Shared system temporary folder.': 'Carpeta temporal compartida del sistema.',
  'Windows Update cache': 'Caché de Windows Update',
  'Downloaded update payloads that Windows can fetch again.':
    'Paquetes de actualización descargados que Windows puede volver a obtener.',
  'Direct3D shader cache': 'Caché de shaders de Direct3D',
  'Compiled shaders. Games regenerate them on demand.':
    'Shaders compilados. Los juegos los regeneran cuando hace falta.',
  'NVIDIA shader cache': 'Caché de shaders de NVIDIA',
  'AMD shader cache': 'Caché de shaders de AMD',
  'GPU shader cache. It regenerates automatically.':
    'Caché de shaders de la GPU. Se regenera automáticamente.',
  'Chrome cache': 'Caché de Chrome',
  'Browsing and code cache for Google Chrome.':
    'Caché de navegación y código de Google Chrome.',
  'Edge cache': 'Caché de Edge',
  'Browsing and code cache for Microsoft Edge.':
    'Caché de navegación y código de Microsoft Edge.',
  'Untouched node_modules': 'node_modules sin tocar',
  'Node.js dependencies with no recent activity. Reinstall with npm install.':
    'Dependencias de Node.js sin actividad reciente. Reinstala con npm install.',
  'Untouched Rust target': 'target de Rust sin tocar',
  'Rust build artifacts with no recent activity. Rebuild with cargo build.':
    'Artefactos de compilación de Rust sin actividad reciente. Recompila con cargo build.',
  'Old installers in Downloads': 'Instaladores antiguos en Descargas',
  'Executables and ISO images older than 60 days in Downloads.':
    'Ejecutables e imágenes ISO con más de 60 días en Descargas.',
  'Large screen recording. Review it before removing.':
    'Grabación de pantalla grande. Revísala antes de eliminarla.',
  'AI model weights. Re-download only if you still need this model.':
    'Pesos de un modelo de IA. Vuelve a descargarlos solo si aún necesitas este modelo.',
  'Rust build artifacts. Rebuild with cargo build.':
    'Artefactos de compilación de Rust. Recompila con cargo build.',
  'Temporary files left by applications and installers.':
    'Archivos temporales dejados por aplicaciones e instaladores.',
  '{n} of {m} suggestions': '{n} de {m} sugerencias',
  'Select {name}': 'Seleccionar {name}',
  'Open {name} in map': 'Abrir {name} en el mapa',
  'Reveal {name}': 'Mostrar {name}',

  /* Apps */
  'Installed apps': 'Aplicaciones instaladas',
  'Read from the Windows uninstall registry and matched to your snapshot. Uninstall only runs the vendor command after confirmation.':
    'Leídas del registro de desinstalación de Windows y vinculadas con tu instantánea. La desinstalación solo ejecuta el comando del fabricante tras confirmarlo.',
  'Search apps or publishers...': 'Buscar aplicaciones o editores...',
  'Search installed apps': 'Buscar aplicaciones instaladas',
  'Known footprint': 'Huella conocida',
  'Publishers': 'Editores',
  '{n} matched to the scan': '{n} vinculadas con el análisis',
  '{pct} of entries measured': '{pct} de las entradas medidas',
  'From the uninstall registry': 'Del registro de desinstalación',
  '{n} of {m} apps': '{n} de {m} aplicaciones',
  'Registry sizes are estimates; matched sizes come from the scan.':
    'Los tamaños del registro son estimaciones; los vinculados provienen del análisis.',
  'No matching apps': 'Ninguna aplicación coincide',
  'No installed apps found': 'No se encontraron aplicaciones instaladas',
  'Try a different name, publisher or path.':
    'Prueba otro nombre, editor o ruta.',
  'The uninstall registry is empty or unreadable on this machine.':
    'El registro de desinstalación está vacío o no se puede leer en este equipo.',
  'Unknown publisher': 'Editor desconocido',
  'Install location not published': 'Ubicación de instalación no publicada',
  'Installed {date}': 'Instalado el {date}',
  'Install date unknown': 'Fecha de instalación desconocida',
  'Open {name} folder': 'Abrir la carpeta de {name}',
  'Uninstall': 'Desinstalar',
  'Uninstall application': 'Desinstalar aplicación',
  'Uninstall {name}?': '¿Desinstalar {name}?',
  'This launches the vendor\'s uninstaller. It may remove application data, settings and caches outside the scanned folder.':
    'Esto inicia el desinstalador del fabricante. Puede eliminar datos, ajustes y cachés de la aplicación fuera de la carpeta analizada.',
  'The command comes from the Windows uninstall registry and is shown before it runs.':
    'El comando proviene del registro de desinstalación de Windows y se muestra antes de ejecutarse.',
  'Run uninstaller': 'Ejecutar desinstalador',
  'Starting…': 'Iniciando…',

  /* Settings */
  'Preferences': 'Preferencias',
  'Scan behaviour, custom groups and privacy.':
    'Comportamiento del análisis, grupos personalizados y privacidad.',
  'Saved': 'Guardado',
  'Scanning': 'Analizando',
  'folders': 'carpetas',
  '{n} folders': '{n} carpetas',
  'elapsed': 'transcurridos',
  '{time}s elapsed': '{time} s transcurridos',
  '{n} inaccessible items': '{n} elementos inaccesibles',
  'Scan settings': 'Análisis',
  'Trade speed for how much of the machine the scan may use.':
    'Intercambia velocidad por cuánta capacidad del equipo puede usar el análisis.',
  'Worker threads': 'Hilos de trabajo',
  'Parallel directory walks. Auto uses half the logical CPUs.':
    'Recorridos de directorios en paralelo. Automático usa la mitad de las CPU lógicas.',
  'Auto': 'Automático',
  'Automatic worker threads': 'Hilos de trabajo automáticos',
  'Worker thread count': 'Número de hilos de trabajo',
  'Auto · {n} threads': 'Automático · {n} hilos',
  '{n} threads': '{n} hilos',
  'Gentle scan': 'Análisis suave',
  'Throttles I/O between directory batches so the rest of the system stays responsive.':
    'Limita la E/S entre lotes de directorios para que el resto del sistema siga respondiendo.',
  'Collapse groups by default': 'Contraer grupos por defecto',
  'Show detected games and projects as a single tile when the map opens.':
    'Muestra los juegos y proyectos detectados como una sola ficha al abrir el mapa.',
  'Size on disk (allocated)': 'Tamaño en disco (asignado)',
  'Cluster-rounded and compressed sizes instead of logical file lengths. Applies to the next scan.':
    'Tamaños redondeados por clúster y comprimidos en lugar de longitudes lógicas. Se aplica al próximo análisis.',
  'Measure size on disk': 'Medir el tamaño en disco',
  'Deduplicate hard links': 'Deduplicar enlaces duros',
  'Count a file with several hard links once. Applies to the next scan.':
    'Cuenta una sola vez un archivo con varios enlaces duros. Se aplica al próximo análisis.',
  'Custom groups': 'Grupos personalizados',
  'Folders you want treated as a single app-like unit.':
    'Carpetas que quieres tratar como una sola unidad tipo aplicación.',
  'Add folder': 'Añadir carpeta',
  'No custom groups yet. Pin any folder to make it a first-class tile.':
    'Aún no hay grupos personalizados. Fija cualquier carpeta para convertirla en una ficha de primer nivel.',
  'Remove group': 'Quitar grupo',
  'Remove custom group {path}': 'Quitar el grupo personalizado {path}',
  'Rules': 'Reglas',
  'Optional TOML overrides for categories, groups, protection and cleanup.':
    'Anulaciones TOML opcionales para categorías, grupos, protección y limpieza.',
  'Reload': 'Recargar',
  'Loading rules…': 'Cargando reglas…',
  'Open rules folder': 'Abrir carpeta de reglas',
  'Changes apply on the next scan.': 'Los cambios se aplican en el próximo análisis.',
  '{categories} category rules · {groups} group rules · {protected} protected · {cleanup} cleanup':
    '{categories} reglas de categoría · {groups} de grupo · {protected} protegidas · {cleanup} de limpieza',
  'Everything stays local.': 'Todo permanece local.',
  'Kerf reads the filesystem directly on this machine. There is no cloud sync, no account and no telemetry. The update check is the only outbound request, and it can be turned off.':
    'Kerf lee el sistema de archivos directamente en este equipo. No hay sincronización en la nube, ni cuenta, ni telemetría. La comprobación de actualizaciones es la única petición saliente y se puede desactivar.',
  'Network access': 'Acceso a la red',
  'Update check only': 'Solo comprobación de actualizaciones',
  'Updates': 'Actualizaciones',
  'Update available': 'Actualización disponible',
  'Kerf {version} is out': 'Kerf {version} ya está disponible',
  'Release notes': 'Notas de la versión',
  'Kerf is portable: download Kerf.exe, close it and replace your copy. Nothing on disk is touched for you.':
    'Kerf es portable: descarga Kerf.exe, ciérralo y sustituye tu copia. Nada del disco se modifica por ti.',
  'Skip this version': 'Omitir esta versión',
  'Remind me later': 'Recordármelo más tarde',
  'Download Kerf.exe': 'Descargar Kerf.exe',
  'Kerf is portable: it never installs anything silently. The check only reads the latest GitHub release.':
    'Kerf es portable: nunca instala nada en silencio. La comprobación solo lee la última versión publicada en GitHub.',
  'Check for updates': 'Buscar actualizaciones',
  'One request to GitHub at most once a day. Turn it off and Kerf makes no network calls on its own.':
    'Una petición a GitHub como máximo una vez al día. Si lo desactivas, Kerf no hace ninguna llamada de red por su cuenta.',
  'Last check: {date}': 'Última comprobación: {date}',
  'Not checked yet': 'Sin comprobar todavía',
  'Skipped v{version}': 'Omitida la v{version}',
  'Checking…': 'Comprobando…',
  'The check only reads the public release: no account, no identifiers and nothing about your files.':
    'La comprobación solo lee la versión pública: sin cuenta, sin identificadores y sin nada sobre tus archivos.',
  'The browser demo cannot check for updates.': 'La demo del navegador no puede buscar actualizaciones.',
  'You are up to date': 'Estás al día',
  'v{version} is the latest release.': 'La v{version} es la última versión publicada.',
  'Could not check for updates': 'No se pudieron buscar actualizaciones',
  'None': 'Ninguno',
  'Telemetry': 'Telemetría',
  'Off': 'Desactivada',
  'Disabled': 'Desactivado',
  'Settings file': 'Archivo de ajustes',
  'Safe by default.': 'Seguro por defecto.',
  'Recycle Bin by default. Permanent deletion requires typing DELETE; protected paths are refused.':
    'Papelera de reciclaje por defecto. El borrado permanente exige escribir DELETE; las rutas protegidas se rechazan.',
  'Items move to the Recycle Bin unless you explicitly choose permanent delete.':
    'Los elementos van a la Papelera salvo que elijas explícitamente el borrado permanente.',
  'The scan root and rule-protected system folders can never be removed.':
    'La raíz del análisis y las carpetas del sistema protegidas por reglas nunca se pueden eliminar.',
  'Locked files are reported individually, not silently skipped.':
    'Los archivos bloqueados se notifican individualmente, no se omiten en silencio.',
  'Dry run': 'Simulación',
  'Simulate deletions without touching disk.':
    'Simula borrados sin tocar el disco.',
  'Protected paths': 'Rutas protegidas',
  'No extra paths. The rules protect system folders by default.':
    'Sin rutas adicionales. Las reglas protegen las carpetas del sistema por defecto.',
  'Remove protected path {path}': 'Quitar la ruta protegida {path}',
  'Open actions log': 'Abrir registro de acciones',
  'Runtime': 'Entorno',
  'Browser demo': 'Demo del navegador',
  'Last root': 'Última raíz',
  'Language': 'Idioma',
  'Interface language': 'Idioma de la interfaz',
  'English': 'Inglés',
  'Español': 'Español',
  'Spanish': 'Español',
  'Choose the language used across the interface. It applies immediately.':
    'Elige el idioma de toda la interfaz. Se aplica de inmediato.',
  'v{version} · local-only Windows disk explorer':
    'v{version} · explorador de disco para Windows, solo local',

  /* Details panel */
  'Selected item': 'Elemento seleccionado',
  'Preview': 'Vista previa',
  'Top smart group': 'Grupo inteligente principal',
  'Storage health': 'Salud del almacenamiento',
  'Good': 'Bueno',
  'Scanned coverage': 'Cobertura analizada',
  'Scan time': 'Tiempo de análisis',
  'Access errors': 'Errores de acceso',
  'of used': 'de lo usado',
  '{pct} of used': '{pct} de lo usado',
  '{size} used': '{size} usados',
  '{pct} of groups': '{pct} de los grupos',
  'Deletions go to the Recycle Bin. The scan root is protected.':
    'Los borrados van a la Papelera. La raíz del análisis está protegida.',
  'Nothing to preview': 'Nada que previsualizar',
  'Run a scan to populate this panel.':
    'Analiza una unidad para llenar este panel.',
  'No file selected': 'Ningún archivo seleccionado',
  'Choose a row to inspect its size, location and actions. You can select several files and remove them together.':
    'Elige una fila para ver su tamaño, ubicación y acciones. Puedes seleccionar varios archivos y quitarlos juntos.',
  'Select a row': 'Seleccionar una fila',
  'Click': 'Clic',
  'Add to selection': 'Añadir a la selección',
  'Select a range': 'Seleccionar un rango',
  'Recycle Bin only. The scan root can never be selected.':
    'Solo Papelera de reciclaje. La raíz del análisis nunca se puede seleccionar.',
  'Item details': 'Detalles del elemento',
  'Move selected items to Recycle Bin': 'Mover los elementos seleccionados a la Papelera',
  'Reveal {name} in Explorer': 'Mostrar {name} en el Explorador',
  'Move {name} to Recycle Bin': 'Mover {name} a la Papelera',

  /* Map */
  'Treemap path': 'Ruta del mapa',
  'Collapse smart groups into one tile': 'Contraer los grupos inteligentes en una ficha',
  'Collapse smart groups': 'Contraer grupos inteligentes',
  'Toggle details': 'Mostrar u ocultar detalles',
  'Export SVG': 'Exportar SVG',
  'Export map as SVG': 'Exportar el mapa como SVG',
  'Filter map by category': 'Filtrar el mapa por categoría',
  'Storage treemap': 'Mapa de almacenamiento',
  'Use arrow keys to move between tiles. Press Space to select, Enter to open a folder, Escape to clear the selection.':
    'Usa las flechas para moverte entre fichas. Pulsa Espacio para seleccionar, Intro para abrir una carpeta y Escape para limpiar la selección.',
  'This folder has no visible children. Go up a level or run another scan.':
    'Esta carpeta no tiene elementos visibles. Sube un nivel o realiza otro análisis.',
  'Hover or select a tile to inspect it.':
    'Pasa el cursor o selecciona una ficha para inspeccionarla.',
  'hidden: {size} in {n} items': 'oculto: {size} en {n} elementos',
  'hidden: {size} in {n} item': 'oculto: {size} en 1 elemento',
  'Click to select · Double-click to open': 'Clic para seleccionar · Doble clic para abrir',
  'Click to select': 'Clic para seleccionar',
  'Hovered item': 'Elemento bajo el cursor',
  'Current folder': 'Carpeta actual',
  'Smart group': 'Grupo inteligente',
  'Scan root': 'Raíz del análisis',
  'Scan root · protected': 'Raíz del análisis · protegida',
  'Could not load this folder': 'No se pudo cargar esta carpeta',
  'Export failed': 'Error al exportar',
  'The map could not be exported right now.':
    'El mapa no se pudo exportar en este momento.',
  'Map exported': 'Mapa exportado',
  'The current map was saved as a standalone SVG.':
    'El mapa actual se guardó como un SVG independiente.',

  /* Delete modal */
  'Confirm cleanup': 'Confirmar limpieza',
  'Delete {n} items?': '¿Borrar {n} elementos?',
  'Delete {n} item?': '¿Borrar 1 elemento?',
  'will be freed.': 'se liberarán.',
  'Deletion mode': 'Modo de borrado',
  'Recycle Bin': 'Papelera de reciclaje',
  'Recoverable. Recommended.': 'Recuperable. Recomendado.',
  'Delete permanently': 'Borrar permanentemente',
  'Cannot be undone.': 'No se puede deshacer.',
  'Dry run is on. No files will be touched.':
    'La simulación está activa. No se tocará ningún archivo.',
  '+ {n} more items': '+ {n} elementos más',
  '+ {n} more item': '+ 1 elemento más',
  'Type DELETE to confirm this cannot be undone.':
    'Escribe DELETE para confirmar que esto no se puede deshacer.',
  'Recoverable from the Recycle Bin. The scan root is protected.':
    'Recuperable desde la Papelera. La raíz del análisis está protegida.',
  'Simulate permanent delete': 'Simular borrado permanente',
  'Simulate move': 'Simular movimiento',
  'Simulate deletion of {n} items?': '¿Simular el borrado de {n} elementos?',
  'Simulate deletion of {n} item?': '¿Simular el borrado de 1 elemento?',
  'Permanently delete {n} items?': '¿Borrar permanentemente {n} elementos?',
  'Permanently delete {n} item?': '¿Borrar permanentemente 1 elemento?',
  'Move {n} items to the Recycle Bin?': '¿Mover {n} elementos a la Papelera?',
  'Move {n} item to the Recycle Bin?': '¿Mover 1 elemento a la Papelera?',
  'This is a dry run.': 'Esta es una simulación.',
  'Everything can be restored from the Recycle Bin.':
    'Todo se puede restaurar desde la Papelera.',
  'Dry run is on: no filesystem changes will be made. The scan root is protected.':
    'La simulación está activa: no se hará ningún cambio en el sistema de archivos. La raíz del análisis está protegida.',
  'Permanent deletion cannot be undone. Protected paths and the scan root are blocked.':
    'El borrado permanente no se puede deshacer. Las rutas protegidas y la raíz del análisis están bloqueadas.',

  /* Toasts and flows */
  'Could not add group': 'No se pudo añadir el grupo',
  'Group added': 'Grupo añadido',
  '{path} now behaves like an app.': '{path} ahora funciona como una aplicación.',
  'Group removed': 'Grupo eliminado',
  'Could not remove group': 'No se pudo quitar el grupo',
  'Dry run: {size} would be freed': 'Simulación: se liberarían {size}',
  '{n} items were not touched.': '{n} elementos no se tocaron.',
  '{n} item was not touched.': '{n} elemento no se tocó.',
  'Freed {size}': '{size} liberados',
  '{n} items were {action}.': '{n} elementos {action}.',
  '{n} item was {action}.': '{n} elemento {action}.',
  'moved to the Recycle Bin': 'movidos a la Papelera',
  'permanently deleted': 'borrados permanentemente',
  'not removed': 'no eliminados',
  '{n} items were not removed': '{n} elementos no se eliminaron',
  '{n} item was not removed': '{n} elemento no se eliminó',
  'The item may be locked or already gone.':
    'El elemento puede estar bloqueado o ya no existir.',
  'Deletion failed': 'Error al borrar',
  'Protected item': 'Elemento protegido',
  'The scan root cannot be deleted.': 'La raíz del análisis no se puede borrar.',
  'Rules need attention': 'Las reglas necesitan atención',
  'Rules reloaded': 'Reglas recargadas',
  'Could not read rules': 'No se pudieron leer las reglas',
  'Rules folder opened': 'Carpeta de reglas abierta',
  'Edit the TOML files, then rescan.': 'Edita los archivos TOML y vuelve a analizar.',
  'Could not open the rules folder': 'No se pudo abrir la carpeta de reglas',
  'Path protected': 'Ruta protegida',
  'Deletions under this path are now blocked.':
    'Los borrados bajo esta ruta ahora están bloqueados.',
  'Could not protect the folder': 'No se pudo proteger la carpeta',
  'Protection removed': 'Protección eliminada',
  'Could not remove the protection': 'No se pudo quitar la protección',
  'Could not open the actions log': 'No se pudo abrir el registro de acciones',
  'Folder picker failed': 'Error al elegir la carpeta',
  'Path copied': 'Ruta copiada',
  'Could not copy path': 'No se pudo copiar la ruta',
  'Clipboard access is not available.': 'El acceso al portapapeles no está disponible.',
  'Demo mode': 'Modo demo',
  'Would reveal {path} in Explorer.': 'Se mostraría {path} en el Explorador.',
  'Would open {name} with its default app.':
    'Se abriría {name} con su aplicación predeterminada.',
  'Could not reveal item': 'No se pudo mostrar el elemento',
  'Could not open item': 'No se pudo abrir el elemento',
  'Uninstaller started': 'Desinstalador iniciado',
  '{name} is being removed by its own uninstaller.':
    '{name} se está eliminando con su propio desinstalador.',
  'Could not start uninstaller': 'No se pudo iniciar el desinstalador',
  'Logical sizes': 'Tamaños lógicos',
  'Size on disk': 'Tamaño en disco',
  'Rescan to apply the new measurement.':
    'Vuelve a analizar para aplicar la nueva medición.',
  'Language changed': 'Idioma cambiado',
  'The interface is now in Spanish.': 'La interfaz ahora está en español.',
  'The interface is now in English.': 'La interfaz ahora está en inglés.',

  /* AI assistant */
  'AI assistant': 'Asistente IA',
  'Pick a provider and ask what a file is and whether it is safe to remove. Optional and off by default.':
    'Elige un proveedor y pregunta qué es un archivo o si es seguro borrarlo. Opcional y desactivado por defecto.',
  'Enable the AI assistant': 'Activar el asistente IA',
  'Enable or disable the AI assistant': 'Activar o desactivar el asistente IA',
  'Add a key, confirm the notice and select a model first':
    'Añade una clave, confirma el aviso y selecciona un modelo primero',
  'Provider': 'Proveedor',
  'Add provider': 'Añadir proveedor',
  'Edit': 'Editar',
  'Delete provider': 'Eliminar proveedor',
  'Local': 'Local',
  'Cloud': 'Nube',
  'API key': 'Clave API',
  'Save key': 'Guardar clave',
  'Remove the API key': 'Quitar la clave API',
  'Remove key': 'Quitar clave',
  'No key required for this local provider.': 'Este proveedor local no necesita clave.',
  'Stored in Windows Credential Manager, never in settings.json or the page.':
    'Se guarda en el Administrador de credenciales de Windows, nunca en settings.json ni en la página.',
  'Local endpoints do not need a key.': 'Los endpoints locales no necesitan clave.',
  'Model': 'Modelo',
  'Load models': 'Cargar modelos',
  'Use model': 'Usar modelo',
  'Paid OpenCode and Go models are listed; free-tier models only work inside OpenCode.':
    'Se listan los modelos de pago de OpenCode y Go; los gratuitos solo funcionan dentro de OpenCode.',
  'Uses the provider model list, or the ID you type.':
    'Usa la lista del proveedor o el ID que escribas.',
  'I understand that file metadata (name, path, size, category and local risk notes) is sent to':
    'Entiendo que los metadatos del archivo (nombre, ruta, tamaño, categoría y notas de riesgo locales) se envían a',
  'when I ask a question.': 'cuando hago una pregunta.',
  'Redact my Windows user name from paths before sending them.':
    'Ocultar mi nombre de usuario de Windows en las rutas antes de enviarlas.',
  'Test connection': 'Probar conexión',
  'The AI is advisory. Local safety rules can raise the risk level but never lower it, and the AI never deletes anything.':
    'La IA es consultiva. Las reglas locales pueden subir el nivel de riesgo pero nunca bajarlo, y la IA nunca borra nada.',
  'Bearer token': 'Token Bearer',
  'api-key header': 'cabecera api-key',
  'No key': 'Sin clave',
  'Current model': 'Modelo actual',
  'Load models or enter an ID': 'Carga modelos o escribe un ID',
  'Select a model': 'Selecciona un modelo',
  'current': 'actual',
  'Key saved · {hint}': 'Clave guardada · {hint}',
  'Paste the API key': 'Pega la clave API',
  'Ask AI': 'Preguntar a la IA',
  'Setup needed': 'Configuración pendiente',
  'Explain': 'Explicar',
  'Can I delete it?': '¿Puedo borrarlo?',
  'Ask about this item…': 'Pregunta sobre este elemento...',
  'Ask the AI about {name}': 'Preguntar a la IA sobre {name}',
  'Ask': 'Preguntar',
  'Configure AI': 'Configurar IA',
  'Loading AI settings…': 'Cargando ajustes de IA...',
  'The AI assistant is off.': 'El asistente IA está desactivado.',
  'No AI provider configured.': 'No hay ningún proveedor de IA configurado.',
  'Add the API key for {provider} in Settings.': 'Añade la clave API de {provider} en Ajustes.',
  'Select a model for {provider} in Settings.': 'Selecciona un modelo para {provider} en Ajustes.',
  'Uses {provider}. Only file metadata is sent; contents are never read.':
    'Usa {provider}. Solo se envían metadatos; el contenido nunca se lee.',
  'Confirm': 'Confirmar',
  'AI settings saved': 'Ajustes de IA guardados',
  'AI settings not saved': 'Ajustes de IA no guardados',
  'Provider saved': 'Proveedor guardado',
  'Provider not saved': 'Proveedor no guardado',
  'API key required': 'Clave API necesaria',
  'Save the API key for {provider} first.': 'Guarda primero la clave API de {provider}.',
  'Models loaded': 'Modelos cargados',
  '{n} chat models available for {provider}.': '{n} modelos de chat disponibles para {provider}.',
  'Could not load models': 'No se pudieron cargar los modelos',
  'Paste the API key for {provider}.': 'Pega la clave API de {provider}.',
  'API key removed': 'Clave API eliminada',
  '{provider} is no longer ready.': '{provider} ya no está listo.',
  'Could not remove the API key': 'No se pudo quitar la clave API',
  'AI connection works': 'La conexión de IA funciona',
  'AI connection failed': 'La conexión de IA falló',
  'Tick the notice in the AI card before enabling the assistant.':
    'Marca el aviso de la tarjeta de IA antes de activar el asistente.',
  'No provider': 'Sin proveedor',
  'Add an AI provider first.': 'Añade primero un proveedor de IA.',
  'Choose a model for {provider} first.': 'Elige primero un modelo para {provider}.',
  'Model required': 'Modelo necesario',
  'Type a model ID first.': 'Escribe primero un ID de modelo.',
  'Provider added': 'Proveedor añadido',
  'Provider removed': 'Proveedor eliminado',
  'AI assistant is off': 'El asistente IA está desactivado',
  'Enable it in Settings and configure a provider.':
    'Actívalo en Ajustes y configura un proveedor.',
  'Confirm the privacy notice': 'Confirma el aviso de privacidad',
  'Remove {provider}?': '¿Eliminar {provider}?',
  'Its saved API key will be deleted. If it is the active provider, the assistant will switch to another one.':
    'Se eliminará su clave API guardada. Si es el proveedor activo, el asistente cambiará a otro.',
  'Remove provider': 'Eliminar proveedor',
  '{n} models loaded': '{n} modelos cargados',
  'Key removed': 'Clave eliminada',
  'Testing…': 'Probando…',
  'Loading models…': 'Cargando modelos…',
  'Ready · {provider}': 'Listo · {provider}',
  'Choose a model for {provider} in Settings.': 'Elige un modelo para {provider} en Ajustes.',

  /* Disk health */
  'Disk health': 'Salud del disco',
  'Storage usage': 'Uso del almacenamiento',
  'Caution': 'Atención',
  'Critical': 'Crítico',
  'Unknown': 'Desconocido',
  'Temperature': 'Temperatura',
  'Power-on hours': 'Horas encendido',
  'Power cycles': 'Ciclos de encendido',
  'Media errors': 'Errores de medios',
  'Written': 'Escrito',
  'Life remaining': 'Vida útil',
  'View SMART details': 'Ver detalles SMART',
  'Retry': 'Reintentar',
  'Unknown drive': 'Unidad desconocida',
  '{pct} life remaining': '{pct} de vida útil',
  'Disk {n}': 'Disco {n}',
  'Firmware {value}': 'Firmware {value}',
  'Serial {value}': 'Serie {value}',
  'ID': 'ID',
  'Attribute': 'Atributo',
  'Value': 'Valor',
  'Worst': 'Peor',
  'Threshold': 'Umbral',
  'Raw': 'Bruto',
  'No attributes reported.': 'No se reportaron atributos.',
  'No SMART data available': 'No hay datos SMART disponibles',
  'SMART data is read-only and provided by the drive.':
    'Los datos SMART son de solo lectura y los proporciona la unidad.',
  'SMART attributes are diagnostic hints, not a guarantee. Back up important data.':
    'Los atributos SMART son indicios de diagnóstico, no una garantía. Haz copias de seguridad.',
  'SMART data is not available for this device.': 'Este dispositivo no expone datos SMART.',
  'SMART access was denied.': 'Se denegó el acceso a SMART.',
  'SMART access was denied. Run Kerf with administrator rights and try again.':
    'Se denegó el acceso a SMART. Ejecuta Kerf como administrador y vuelve a intentarlo.',
  'Storage Spaces does not expose SMART data.': 'Los espacios de almacenamiento no exponen SMART.',
  'This volume spans multiple disks.': 'Este volumen abarca varios discos.',
  'The NVMe controller does not expose a SMART log.':
    'El controlador NVMe no expone un registro SMART.',
  'Critical warning': 'Aviso crítico',
  'Composite temperature': 'Temperatura compuesta',
  'Available spare': 'Reserva disponible',
  'Available spare threshold': 'Umbral de reserva',
  'Percentage used': 'Porcentaje usado',
  'Media and data integrity errors': 'Errores de medios e integridad',
  'Data units read': 'Unidades de datos leídas',
  'Data units written': 'Unidades de datos escritas',
  'Error information log entries': 'Entradas del registro de errores',
  'Warning composite temperature time': 'Tiempo en temperatura de aviso',
  'Critical composite temperature time': 'Tiempo en temperatura crítica',
  'Read error rate': 'Tasa de errores de lectura',
  'Spin-up time': 'Tiempo de arranque',
  'Start/stop count': 'Ciclos de arranque/parada',
  'Reallocated sectors': 'Sectores reasignados',
  'Seek error rate': 'Tasa de errores de búsqueda',
  'Spin retry count': 'Reintentos de arranque',
  'Power cycle count': 'Ciclos de encendido',
  'Program fail count': 'Fallos de programación',
  'Erase fail count': 'Fallos de borrado',
  'Runtime bad block': 'Bloques malos en ejecución',
  'End-to-end error': 'Error de extremo a extremo',
  'Reported uncorrectable errors': 'Errores no corregibles reportados',
  'Command timeout': 'Tiempo de espera de comando',
  'High fly writes': 'Escrituras de vuelo alto',
  'Airflow temperature': 'Temperatura de aire',
  'G-sense error rate': 'Tasa de errores G-sense',
  'Power-off retract count': 'Retracciones al apagar',
  'Load/unload cycle count': 'Ciclos de carga/descarga',
  'Current pending sectors': 'Sectores pendientes',
  'Uncorrectable sectors': 'Sectores no corregibles',
  'UDMA CRC error count': 'Errores CRC UDMA',
  'Remaining life': 'Vida restante',
  'Head flying hours': 'Horas de vuelo del cabezal',
  'Total host writes': 'Escrituras totales del host',
  'Total host reads': 'Lecturas totales del host',
  'Free-fall sensor': 'Sensor de caída libre',
  'Vendor attribute': 'Atributo del fabricante',

  /* AI answer modal */
  'Safe to remove': 'Seguro de eliminar',
  'Review before removing': 'Revisar antes de eliminar',
  'Do not remove': 'No eliminar',
  'Not enough context': 'Contexto insuficiente',
  'Explain this item': 'Explicar este elemento',
  'Can I delete this?': '¿Puedo borrar esto?',
  'Question': 'Pregunta',
  '{pct} confidence': '{pct} de confianza',
  'No summary returned.': 'No se devolvió un resumen.',
  'The model did not return an explanation.': 'El modelo no devolvió una explicación.',
  'Evidence': 'Evidencia',
  'Suggested action': 'Acción sugerida',
  'Metadata only · contents not read': 'Solo metadatos · contenido no leído',
  'Cached': 'En caché',
  'Reading metadata and local risk signals…': 'Leyendo metadatos y señales de riesgo locales...',
  'Only file metadata is sent. The file contents are never read.':
    'Solo se envían metadatos. El contenido del archivo nunca se lee.',
  'Could not get an answer': 'No se pudo obtener una respuesta',
  'Check the API key, the selected model and your connection in Settings.':
    'Revisa la clave API, el modelo seleccionado y la conexión en Ajustes.',

  /* AI provider modal */
  'Edit provider': 'Editar proveedor',
  'Connect a model provider': 'Conectar un proveedor de modelos',
  'Preset': 'Preajuste',
  'Keep current provider type': 'Mantener el tipo actual',
  'Choose a preset...': 'Elige un preajuste...',
  'My provider': 'Mi proveedor',
  'Authentication': 'Autenticación',
  'No key (local)': 'Sin clave (local)',
  'Base URL': 'URL base',
  '(leave blank to keep the saved key)': '(déjalo vacío para conservar la clave)',
  '(optional for local providers)': '(opcional para proveedores locales)',
  'Model (optional)': 'Modelo (opcional)',
  'e.g. gpt-4o-mini or llama3.1:8b': 'p. ej. gpt-4o-mini o llama3.1:8b',
  'Local or LAN endpoint. Allows HTTP for localhost and private addresses; metadata stays on your network.':
    'Endpoint local o de LAN. Permite HTTP en localhost y direcciones privadas; los metadatos se quedan en tu red.',
  'Update the endpoint, key or model for this provider.':
    'Actualiza el endpoint, la clave o el modelo de este proveedor.',
  'Pick a preset, then adjust the fields if needed.':
    'Elige un preajuste y ajusta los campos si hace falta.',
  'Save changes': 'Guardar cambios',
  'already added, use Edit': 'ya añadido, usa Editar',
  'OpenCode (pay-as-you-go + Go)': 'OpenCode (pago por uso + Go)',
  'OpenAI Codex / Responses': 'OpenAI Codex / Responses',
  'Ollama (local)': 'Ollama (local)',
  'LM Studio (local)': 'LM Studio (local)',
  'Custom OpenAI-compatible': 'OpenAI-compatible personalizado',
  'Uses the OpenCode Console API key. The model list includes both pay-as-you-go and Go models.':
    'Usa la clave API de OpenCode Console. La lista incluye modelos de pago por uso y de Go.',
  'Uses the OpenAI Chat Completions API with an OpenAI API key.':
    'Usa la API Chat Completions de OpenAI con una clave API de OpenAI.',
  'Uses the OpenAI Responses API. Requires an OpenAI API key; a ChatGPT/Codex subscription sign-in is not supported.':
    'Usa la API Responses de OpenAI. Requiere una clave API; no se admite el inicio de sesión con suscripción ChatGPT/Codex.',
  'One OpenRouter key gives access to many models, including Anthropic, Google and open-weight models.':
    'Una clave de OpenRouter da acceso a muchos modelos, incluidos Anthropic, Google y modelos abiertos.',
  'Uses the DeepSeek OpenAI-compatible API.': 'Usa la API compatible con OpenAI de DeepSeek.',
  "Uses Groq's OpenAI-compatible endpoint for fast open-weight models.":
    'Usa el endpoint compatible con OpenAI de Groq para modelos abiertos rápidos.',
  "Uses Mistral's OpenAI-compatible API.": 'Usa la API compatible con OpenAI de Mistral.',
  'Uses the xAI OpenAI-compatible API.': 'Usa la API compatible con OpenAI de xAI.',
  'Local models. No API key and no metadata leaves this machine.':
    'Modelos locales. Sin clave API y sin que los metadatos salgan del equipo.',
  'Local models served by LM Studio. No API key and no metadata leaves this machine.':
    'Modelos locales servidos por LM Studio. Sin clave API y sin que los metadatos salgan del equipo.',
  'Any endpoint that implements GET /models and POST /chat/completions. Enter the base URL including /v1 if the provider needs it.':
    'Cualquier endpoint que implemente GET /models y POST /chat/completions. Incluye /v1 en la URL base si el proveedor lo necesita.',
  'Since the last scan': 'Desde el último análisis',
  'more than last time': 'más que la última vez',
  'less than last time': 'menos que la última vez',
  'no change': 'sin cambios',
  'Compared with {date}': 'Comparado con el {date}',
  'See what changed': 'Ver qué cambió',
  'What changed': 'Qué ha cambiado',
  'Added': 'Añadido',
  'Removed': 'Eliminado',
  'Net change': 'Cambio neto',
  'Files changed': 'Archivos cambiados',
  'Every folder': 'Todas las carpetas',
  'No folder changed more than 1 MB.': 'Ninguna carpeta cambió más de 1 MB.',
  'Largest file changes': 'Mayores cambios en archivos',
  'No file changed more than 1 MB.': 'Ningún archivo cambió más de 1 MB.',
  'Nothing changed in this folder.': 'No cambió nada en esta carpeta.',
  'Loading…': 'Cargando…',
  'Sizes are compared with the previous scan of the same folder. Removed items cannot be opened.':
    'Los tamaños se comparan con el análisis anterior de la misma carpeta. Los elementos eliminados no se pueden abrir.',
  'Could not open Explorer': 'No se pudo abrir el Explorador',
  'Could not select that file': 'No se pudo seleccionar ese archivo',
  'It may have been removed by another change.': 'Puede que otro cambio lo haya eliminado.',
  'It may be the scan root or already selected.': 'Puede ser la raíz del análisis o estar ya seleccionado.',
  'Move {name} to the Recycle Bin': 'Mover {name} a la papelera de reciclaje',
  'Included in {name}': 'Incluido en {name}',
  'Already included': 'Ya está incluido',
  '{name} is inside {folder}, which is already selected. Uncheck the folder to select it separately.':
    '{name} está dentro de {folder}, que ya está seleccionado. Desmarca la carpeta para seleccionarlo por separado.',
  'Deleting…': 'Eliminando…',
  'Deleting {current} of {total}': 'Eliminando {current} de {total}',
  'Preparing…': 'Preparando…',
  'Change drive': 'Cambiar de disco',
  'Choose a drive': 'Elegir un disco',
  'Current': 'Actual',
  'New scan': 'Nuevo análisis',
  'Pick another drive or folder. The current snapshot stays until the new scan finishes.':
    'Elige otro disco o carpeta. El análisis actual se mantiene hasta que termine el nuevo.',
  'No drives found.': 'No se encontraron discos.',
  'Drop a folder to scan it': 'Suelta una carpeta para analizarla',
  'Release to start a new scan. Nothing leaves this device.':
    'Al soltarla empieza un análisis nuevo. Nada sale de este equipo.',
  'A scan is already running': 'Ya hay un análisis en curso',
  'Wait for it to finish or cancel it before starting another one.':
    'Espera a que termine o cancélalo antes de empezar otro.',
  'Explorer integration': 'Integración con el Explorador',
  'Right-click a folder or a drive to analyze it with Kerf.':
    'Haz clic derecho en una carpeta o una unidad para analizarla con Kerf.',
  'Add "Analyze with Kerf"': 'Añadir «Analizar con Kerf»',
  'Checking the current registration…': 'Comprobando el registro actual…',
  'Registered for {exe}.': 'Registrado para {exe}.',
  'The registered path no longer matches this executable. Toggle it to repair it.':
    'La ruta registrada ya no coincide con este ejecutable. Desactívalo y actívalo para repararlo.',
  'Not registered. It only writes to your user account.':
    'No registrado. Solo escribe en tu cuenta de usuario.',
  'No administrator rights: the entry lives in your user account and the current executable path is used.':
    'Sin permisos de administrador: la entrada vive en tu cuenta y se usa la ruta del ejecutable actual.',
  'Explorer integration enabled': 'Integración con el Explorador activada',
  'Explorer integration disabled': 'Integración con el Explorador desactivada',
  'The context menu entry was removed from your user account.':
    'La entrada del menú contextual se ha quitado de tu cuenta.',
  'Right-click a folder or drive to analyze it with Kerf.':
    'Haz clic derecho en una carpeta o unidad para analizarla con Kerf.',
  'Could not update the Explorer integration':
    'No se pudo actualizar la integración con el Explorador',
  'Duplicate files': 'Archivos duplicados',
  'Find identical copies of the same file. Kerf reads only files that share a size, so most of the disk is untouched.':
    'Encuentra copias idénticas del mismo archivo. Kerf solo lee los que comparten tamaño, así que casi todo el disco queda intacto.',
  'Find duplicates': 'Buscar duplicados',
  'Same size and same content, in two or more places.':
    'Mismo tamaño y mismo contenido, en dos o más sitios.',
  'Kerf compares files by size and content. Only files that appear more than once are listed.':
    'Kerf compara por tamaño y contenido. Solo se listan los que aparecen más de una vez.',
  'Minimum file size': 'Tamaño mínimo',
  '1 MB': '1 MB',
  '10 MB': '10 MB',
  '100 MB': '100 MB',
  'Reading many large files can take a while. You can cancel at any time.':
    'Leer muchos archivos grandes puede tardar. Puedes cancelar cuando quieras.',
  'Reading files…': 'Leyendo archivos…',
  '{files} of {total} files checked.': '{files} de {total} archivos revisados.',
  'The search failed.': 'La búsqueda falló.',
  'Search cancelled. Results were discarded.': 'Búsqueda cancelada. Los resultados se han descartado.',
  'No duplicates found above the selected size.':
    'No se encontraron duplicados por encima del tamaño elegido.',
  '{groups} groups': '{groups} grupos',
  '{size} recoverable': '{size} recuperables',
  '{n} copies · {size} recoverable': '{n} copias · {size} recuperables',
  'Keep the oldest': 'Conservar el más antiguo',
  'kept': 'se conserva',
  'Showing the {n} largest groups.': 'Mostrando los {n} grupos más grandes.',
  '{n} selected · {size}': '{n} seleccionados · {size}',
  'Cancel search': 'Cancelar búsqueda',
  'Could not start the duplicate search.': 'No se pudo iniciar la búsqueda de duplicados.',
};

let language: Language = 'es';

/** English overrides for keys whose source form needs plural variants. */
const EN: Record<string, string> = {
  'selected.one': 'selected',
  'selected.many': 'selected',
};

export function getLanguage(): Language {
  return language;
}

export function setLanguage(next: Language): void {
  language = next === 'es' ? 'es' : 'en';
}

export function locale(): string {
  return language === 'es' ? 'es-ES' : 'en-US';
}

/** Translate an English source string, substituting `{name}` placeholders. */
export function t(message: string, params?: Record<string, string | number>): string {
  let output = language === 'es' ? (ES[message] ?? message) : (EN[message] ?? message);
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      output = output.split(`{${key}}`).join(String(value));
    }
  }
  return output;
}
