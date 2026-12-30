# Rediseño UI/UX de Momentia

## Dirección visual

- Fondo `#F3F5F8`, superficies blancas, texto `#263449`, secundario `#64748B`, primario `#344762`, bordes `#E2E6EC` y selección `#E9EDF5`.
- Manrope como tipografía principal con una pila de sistema como respaldo.
- Bordes finos, radios moderados, sombras casi imperceptibles y acciones de altura compacta.
- Iconos SVG propios y reutilizables en `apps/web/src/Icon.tsx`; no se agregó dependencia de iconos.
- Se evita el uso de rojo y beige como colores principales del espacio de organización. La invitación pública conserva el diseño editorial y la ilustración originales.

## Componentes y decisiones

- `App.tsx`: pantalla de acceso, shell responsive del organizador, tarjetas de evento, estado vacío y estado de error al cargar eventos.
- `PhotoUploader`: acciones de cámara y selector de archivos en un área compacta, con cuota, progreso, error y confirmación visibles.
- `GalleryLinkManager`: estado legible del QR, QR vigente, copia, prueba y WhatsApp.
- `PhotoGallery.tsx`: cuadrícula adaptable, estado vacío/carga/error, moderación y visor de foto.
- `WeddingInvitations.tsx`: el administrador familiar hereda la paleta y los campos del espacio. El diseño e imagen de la invitación pública no se alteraron.
- `event-photos.ts`: `GET /api/events/:eventId/cover` entrega una redirección temporal a la portada firmada. Comprueba pertenencia, estado de foto y fecha de apertura. El organizador tampoco recibe la portada antes de la fecha del evento.
- `app.ts`: las rutas públicas de fotos por QR se montan antes del router protegido de organización. Así la comprobación de sesión del organizador no intercepta solicitudes de invitados.
- `acceptance.test.ts`: los flujos antiguos de sesión individual fueron alineados al QR único por evento; el test de carga comprueba las reservas simultáneas, el visor y la URL firmada de portada.
- La navegación lateral solo muestra Eventos porque es la única sección superior disponible. Invitaciones y Álbum/QR se administran desde cada tarjeta. Archivar vive en el menú contextual; el producto todavía no tiene una lista de archivo.
- No se añadieron campos, contadores ni estadísticas que no devuelva la API.

## Responsive

- Menos de 768 px: cabecera móvil, una tarjeta por fila, controles cómodos al tacto y campos en una sola columna.
- Desde 768 px: navegación lateral y dos tarjetas por fila.
- Desde 1320 px: hasta tres tarjetas por fila.
- Una sola tarjeta conserva ancho limitado para no ocupar toda la pantalla.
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
