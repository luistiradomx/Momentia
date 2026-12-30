# Rediseño UI/UX de Momentia

## Dirección visual

- Fondo cálido `#FBF7F1`, superficies `#FFFDF9`, texto ciruela `#302832`, secundario `#6D606A`, coral `#C74257`, acento mango `#E9A640`, verde jade `#347D6E`, bordes `#E8DDD6` y selección `#F7E4E5`.
- Manrope como tipografía principal con una pila de sistema como respaldo.
- Bordes finos, radios moderados, sombras casi imperceptibles y acciones de altura compacta.
- Iconos SVG propios y reutilizables en `apps/web/src/Icon.tsx`; no se agregó dependencia de iconos.
- El espacio de organización usa coral, mango y jade sobre una base cálida para sentirse festivo sin perder contraste. La invitación pública conserva el diseño editorial y la ilustración originales.

## Componentes y decisiones

- `App.tsx`: pantalla de acceso, shell responsive del organizador, tarjetas adaptables, estado vacío/error y espacio de administración separado del listado.
- `PhotoUploader`: acciones de cámara y selector de archivos en un área compacta, con cuota, progreso, error y confirmación visibles.
- `GalleryLinkManager`: estado legible del QR, QR vigente, copia, prueba y WhatsApp.
- `PhotoGallery.tsx`: cuadrícula adaptable, estado vacío/carga/error, actualización automática del feed cada 15 segundos, descarga individual y visor de foto con moderación.
- `WeddingInvitations.tsx`: el administrador familiar hereda la paleta y organiza familias en tarjetas que pueden cambiar de columna sin comprimir sus acciones. El diseño e imagen de la invitación pública no se alteraron.
- `event-photos.ts`: `GET /api/events/:eventId/cover` entrega una redirección temporal a la portada firmada. Comprueba pertenencia, estado de foto y fecha de apertura. El organizador tampoco recibe la portada antes de la fecha del evento.
- `app.ts`: las rutas públicas de fotos por QR se montan antes del router protegido de organización. Así la comprobación de sesión del organizador no intercepta solicitudes de invitados.
- `acceptance.test.ts`: los flujos antiguos de sesión individual fueron alineados al QR único por evento; el test de carga comprueba las reservas simultáneas, el visor y la URL firmada de portada.
- La navegación lateral solo muestra Eventos porque es la única sección superior disponible. Al abrir un evento se ocultan los demás y aparece una acción para volver a todos; Álbum/QR e Invitación se administran en un panel ancho fuera de la tarjeta. Archivar vive en el menú contextual; el producto todavía no tiene una lista de archivo.
- No se añadieron campos, contadores ni estadísticas que no devuelva la API.

## Responsive

- Menos de 768 px: cabecera móvil, una tarjeta por fila, controles cómodos al tacto y campos en una sola columna.
- La cuadrícula de eventos usa columnas automáticas según el espacio disponible. Con un solo evento, la tarjeta ocupa el ancho disponible y presenta portada y datos lado a lado en pantallas amplias; se apila cuando su contenedor es estrecho.
- El panel de administración ocupa el ancho del área de contenido y mantiene sus propias pestañas para Álbum/QR e Invitación.
- Las acciones de familias fluyen debajo de los datos cuando el ancho no permite ponerlas al costado.
- El álbum muestra dos columnas en móvil, tres desde 768 px y cuatro desde 1320 px.
- El acceso conserva el formulario único en móvil y usa una composición en dos paneles en escritorio.

## Capturas

Las capturas de acceso muestran el registro real, sin cuenta ni datos de ejemplo. Se tomaron a 1000 px de alto; el documento no excedió el ancho configurado en ninguno de los cinco tamaños.

- 390 × 1000: [auth-390.jpg](ui-redesign-screenshots/auth-390.jpg)
- 768 × 1000: [auth-768.jpg](ui-redesign-screenshots/auth-768.jpg)
- 1024 × 1000: [auth-1024.jpg](ui-redesign-screenshots/auth-1024.jpg)
- 1440 × 1000: [auth-1440.jpg](ui-redesign-screenshots/auth-1440.jpg)
- 1920 × 1000: [auth-1920.jpg](ui-redesign-screenshots/auth-1920.jpg)

También se capturó el estado de carga real del panel del organizador, sin insertar eventos de muestra:

- 390 × 1000: [dashboard-loading-390.jpg](ui-redesign-screenshots/dashboard-loading-390.jpg)
- 1440 × 1000: [dashboard-loading-1440.jpg](ui-redesign-screenshots/dashboard-loading-1440.jpg)

La tarjeta de evento con datos reales no se capturó porque no había una sesión de organizador disponible. No se agregaron eventos de muestra para simular esa vista.

## Verificaciones

- `npm run build`: completado. Las pantallas de galería e invitaciones se cargan al abrirlas para reducir el primer bundle.
- `npm test`: 5 pruebas de aceptación completadas. Para esta ejecución, la URL de base se ajustó solo en el proceso de prueba a `5433`, el puerto de Compose.
- Se aplicaron cuatro migraciones pendientes de desarrollo en el contenedor local; no se borraron datos.
- El repositorio no declara un comando de lint.
- En la verificación responsive de la pantalla de registro, `document.documentElement.scrollWidth` coincidió con el viewport en 390, 768, 1024, 1440 y 1920 px.
