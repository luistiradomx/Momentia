# Arquitectura propuesta

## Estado del repositorio

El repositorio comenzó como documentación y ahora contiene una implementación inicial en `feat/photo-uploads`: workspaces para API y web, esquema/migraciones Prisma y fases P1–P6 codificadas. El usuario confirmó manualmente captura móvil; la galería y las cuentas persistentes de invitado están en implementación y su verificación funcional queda pendiente. R2 requiere un bucket de prueba. Esta arquitectura combina el estado implementado con las decisiones pendientes del roadmap.

## Estructura lógica

Propongo un monolito modular en TypeScript. Reduce el coste operativo inicial y permite separar responsabilidades sin introducir coordinación entre servicios.

```text
apps/
  api/       Express: autenticación, eventos, invitaciones, cargas, galería y administración
  web/       React + Tailwind: experiencia móvil de organizadores e invitados
prisma/
  schema.prisma y migraciones de PostgreSQL
```

Los contratos compartidos se pueden extraer a un paquete cuando haya esquemas utilizados por ambos workspaces; por ahora cada aplicación conserva sus validaciones.

La API es la autoridad para autenticación, autorización, límites y cambios de estado. Prisma accede a PostgreSQL. Las fotografías se almacenan en un bucket R2 privado; la base conserva sus metadatos y claves de objeto. El navegador carga bytes directamente a R2 usando URLs firmadas de corta duración emitidas por la API, para no hacer pasar archivos grandes por el servidor.

## Límites de dominio

- **Autenticación:** cuentas separadas de organizador e invitado, sesiones revocables y recuperación de acceso del organizador. Las contraseñas usan `scrypt`; el hash de cada token opaco se guarda en PostgreSQL y el navegador recibe una cookie `HttpOnly`, `SameSite=Lax` y `Secure` en producción. El correo de recuperación del organizador usa Resend. La recuperación de contraseña de invitado está pendiente.
- **Eventos:** CRUD del organizador, portada, privacidad y comprobación de propiedad.
- **Invitaciones:** una membresía de invitado por evento con enlaces individuales revocables y QR. El enlace permite crear o vincular una cuenta global de invitado; esa cuenta puede tener membresías en eventos distintos.
- **Cargas:** reserva de cuota, autorización de carga, verificación del objeto y transición de estados.
- **Galería:** paginación de fotos y entrega de URLs firmadas tras validar acceso al evento.
- **Administración:** eliminación/moderación de fotos y exportación del álbum completo.
- **Invitación de boda:** página pública personalizada por familia, RSVP grupal y QRs personales independientes para acceder a Momentia.

La API se expone bajo `/api`. Las rutas de propietario autentican al organizador. Las rutas de fotos de invitado exigen una sesión de cuenta más una membresía activa seleccionada; esa membresía determina el invitado y evento autorizados en el servidor. El token de invitación sin procesar aparece solo en el enlace compartido y nunca se persiste: la base guarda su hash.

Por defecto, el enlace individual no caduca automáticamente y el organizador puede revocarlo o rotarlo. Al abrirlo, el invitado crea una cuenta global o inicia sesión con una existente; la API vincula esa cuenta a la membresía del evento y crea una sesión de 14 días. La invitación sigue siendo necesaria para la primera vinculación de cada evento. Iniciar sesión después no necesita un enlace de invitación. La revocación de una membresía invalida el acceso a ese evento aunque la cuenta siga activa para otros. La aplicación retira el token de la barra de direcciones tras aceptarlo y declara `no-referrer`.

La privacidad `INVITE_ONLY` permite ver el álbum al organizador y a invitados con sesión activa. En `GALLERY_LINK`, el organizador puede crear, rotar o revocar un enlace de solo lectura; la base guarda únicamente su hash. Cualquier persona con el token del enlace puede ver las fotos, pero para subirlas sigue necesitando invitación individual. Las URLs firmadas de lectura duran 5 minutos por defecto.

## Modelo de datos inicial

Los nombres son conceptuales; se pueden adaptar al esquema Prisma durante la implementación.

| Entidad | Campos principales | Relaciones e invariantes |
| --- | --- | --- |
| `User` | `id`, `email`, `passwordHash`, `displayName`, `createdAt`, `updatedAt` | Organizador; `email` único normalizado. Tiene sesiones revocables. |
| `Session` | `id`, `userId`, `tokenHash`, `createdAt`, `expiresAt` | Pertenece a un usuario; hash único del token opaco, nunca el token de cookie. El borrado del usuario elimina sus sesiones. |
| `Event` | `id`, `ownerId`, `name`, `eventDate`, `privacy`, `galleryTokenHash?`, `coverPhotoId?`, `createdAt`, `updatedAt`, `deletedAt?` | Pertenece a un usuario. Privacidad inicial `INVITE_ONLY`; opcionalmente `GALLERY_LINK` para lectura con enlace. La carga siempre requiere invitación individual. |
| `Guest` | `id`, `eventId`, `guestAccountId?`, `invitationGroupId?`, `displayName`, `email?`, `reservedPhotoCount`, `acceptedPhotoCount`, `createdAt`, `revokedAt?` | Membresía de una cuenta de invitado en un evento y miembro opcional de una familia de invitación. Restricción `reservedPhotoCount >= 0`, `acceptedPhotoCount >= 0` y suma `<= 30`. El email es opcional antes de aceptar la invitación y único por evento cuando está presente. |
| `GuestAccount` | `id`, `email`, `passwordHash`, `displayName`, `createdAt`, `updatedAt` | Cuenta global con email único y contraseña hasheada. Puede guardar membresías de invitado en varios eventos; no concede acceso a un evento sin la relación `Guest`. |
| `GuestAccountSession` | `id`, `accountId`, `activeGuestId?`, `tokenHash`, `createdAt`, `expiresAt` | Sesión revocable de una cuenta global; `activeGuestId` selecciona una membresía. La API comprueba que esa membresía pertenece a la cuenta y no está revocada. |
| `WeddingInvitationSettings` | `id`, `eventId`, `coupleNames`, ceremony/reception venues, addresses/times, `rsvpDeadline?`, `attire?`, `heroImageUrl?`, `footerNote?` | Ajustes únicos por evento para la página editorial. Los enlaces de mapa y portada, cuando se usen, son HTTPS. |
| `InvitationGroup` | `id`, `eventId`, `familyName`, `contactName?`, `contactEmail?`, `contactPhone?`, `tokenHash`, `rsvpStatus`, `attendingCount?`, `rsvpNote?`, `respondedAt?`, `revokedAt?` | Grupo familiar que comparte una página pública y una respuesta RSVP. El contacto solo se devuelve al organizador. El hash permite rotar/revocar la página. |
| `InviteLink` | `id`, `guestId`, `tokenHash`, `expiresAt?`, `revokedAt?`, `createdAt` | Pertenece a un invitado; `tokenHash` único. Permite revocar/rotar enlaces y generar un QR a partir del enlace activo. |
| `GuestSession` | `id`, `inviteLinkId`, `tokenHash`, `createdAt`, `expiresAt` | Sesión antigua de invitación conservada para compatibilidad durante la transición; las sesiones nuevas se guardan en `GuestAccountSession`. |
| `Photo` | `id`, `eventId`, `guestId`, `objectKey`, `originalName`, `contentType`, `sizeBytes`, `width?`, `height?`, `status`, `createdAt`, `reservationExpiresAt`, `uploadedAt?`, `hiddenAt?`, `deletedAt?` | Pertenece al evento y al invitado. `objectKey` único; estados `RESERVED`, `READY`, `FAILED`, `DELETED`. `hiddenAt` excluye una foto de galerías y exportaciones públicas sin borrarla. No se guardan bytes en PostgreSQL. |

Índices sugeridos: `Session(tokenHash) UNIQUE`, `Session(userId, expiresAt)`, `Session(expiresAt)`, `Event(ownerId, createdAt)`, `Guest(eventId)`, `Guest(guestAccountId)`, `Guest(invitationGroupId)`, `GuestAccount(email) UNIQUE`, `GuestAccountSession(tokenHash) UNIQUE`, `GuestAccountSession(accountId, expiresAt)`, `GuestAccountSession(expiresAt)`, `WeddingInvitationSettings(eventId) UNIQUE`, `InvitationGroup(tokenHash) UNIQUE`, `InvitationGroup(eventId, rsvpStatus)`, `InviteLink(tokenHash) UNIQUE`, `GuestSession(tokenHash) UNIQUE`, `GuestSession(inviteLinkId, expiresAt)`, `GuestSession(expiresAt)`, `Photo(eventId, status, createdAt)`, `Photo(eventId, status, hiddenAt, uploadedAt)`, `Photo(guestId, status)` y `Photo(objectKey) UNIQUE`. La portada referencia una foto del mismo evento; validar esa pertenencia también en la capa de servicio o con una restricción/migración específica.

## Límite de 30 con cargas simultáneas

Una verificación del tipo «contar fotos y luego insertar» tiene una condición de carrera. El backend debe reservar los espacios en PostgreSQL antes de entregar una URL de carga:

1. Validar sesión de invitado activa, JPEG/PNG/WebP, máximo inicial de 20 MiB por archivo y hasta 10 archivos por solicitud.
2. Incrementar `Guest.reservedPhotoCount` en una transacción con `UPDATE ... WHERE ... RETURNING`, solo si `reservedPhotoCount + acceptedPhotoCount + cantidadSolicitada <= 30`; la restricción SQL impide exceder la cuota incluso ante concurrencia.
3. Crear filas `Photo` en `RESERVED` con vencimiento a 15 minutos y devolver URLs PUT firmadas de 5 minutos, asociadas a claves aleatorias. La API no firma solicitudes si el bucket R2 no está configurado.
4. Al finalizar, verificar en R2 la existencia, tamaño, tipo declarado y firma binaria del objeto; dentro de una transacción pasar `RESERVED` a `READY`, restar la reserva y sumar el contador aceptado. Repetir la confirmación no suma dos veces.
5. Liberar reservas canceladas o vencidas de forma idempotente y borrar objetos parciales cuando R2 esté disponible; un barrido periódico procesa expiraciones.

Así las reservas pendientes también ocupan cuota y peticiones paralelas no pueden exceder 30. Las transiciones deben ser idempotentes para que reintentos no dupliquen contadores. Al borrar una foto `READY`, la API primero elimina el objeto de R2 y después cambia su estado y reduce el contador aceptado dentro de una transacción; si R2 falla, conserva la foto y la cuota para permitir reintentar.

## Flujos de archivos y privacidad

- **Invitación:** crear token aleatorio de alta entropía, guardar hash, mostrar URL/QR una vez y verificar caducidad/revocación en el backend. El invitado crea o usa una cuenta y la membresía resultante queda vinculada a ella.
- **Acceso posterior:** iniciar sesión como invitado, elegir un evento asociado si hay más de uno y operar dentro de la membresía elegida. Cada invitación nueva se agrega a la cuenta existente tras autenticarla.
- **Invitación familiar:** una URL/QR revocable muestra los detalles públicos y nombres del grupo, no su teléfono/email. La familia confirma una vez; al aceptar, el backend guarda como asistentes a todos los integrantes activos de la lista y no acepta una cantidad desde el navegador.
- **Acceso a Momentia:** cada miembro recibe su propia URL/QR `/invite/:token`; el alta de grupo no comparte ni aumenta la cuota individual de 30 fotos.
- **Subida:** validar autorización, número de archivos, tamaño y formato; reservar cuota; firmar `PUT` solo para claves generadas por servidor. El cliente no elige `objectKey` ni puede escribir en otro evento.
- **Visualización:** listar metadatos mediante API con paginación; firmar `GET` de corta duración tras verificar la política del evento y la invitación.

## API de carga y galería implementada

- `POST /api/guest/photos/uploads` recibe `photos: [{ originalName, contentType, sizeBytes }]`, reserva el lote atómicamente y devuelve un ID de foto, URL PUT temporal y cabecera `Content-Type` por archivo.
- El navegador carga cada archivo directamente a R2 y después llama `POST /api/guest/photos/:photoId/complete`.
- `POST /api/guest/photos/:photoId/cancel` libera una reserva que el cliente ya no usará. El servidor también libera reservas vencidas periódicamente.
- `GET /api/guest/photos` lista fotos visibles para una invitación activa; `GET /api/events/:eventId/photos` lo hace para el organizador propietario y permite incluir ocultas solo en su vista de administración.
- `POST /api/events/:eventId/photos/:photoId/cover` fija portada; `PATCH /api/events/:eventId/photos/:photoId` oculta o restaura; `DELETE` elimina una foto propia.
- `GET /api/events/:eventId/photos/export` transmite un ZIP64 autenticado con fotos visibles del evento. La API pagina los metadatos y transmite cada objeto directamente desde R2; usa un archivo temporal privado solo para el directorio ZIP y lo elimina al completar o fallar. No guarda el álbum completo ni genera URL de descarga separada. La respuesta es `private, no-store`; el acceso requiere sesión válida del dueño.
- `POST` y `DELETE /api/events/:eventId/gallery-link` crean/rotan o revocan el enlace de solo lectura. `GET /api/gallery/:token/photos` valida ese token antes de listar.
- `GET/PUT /api/events/:eventId/wedding-invitation/settings` administran el diseño y contenido público; `GET/POST /api/events/:eventId/wedding-invitation/groups` administran familias y generan sus enlaces.
- `POST /api/events/:eventId/wedding-invitation/groups/:groupId/rotate` rota la página familiar; `DELETE` la revoca. `POST .../guests/:guestId/photo-link` renueva el QR personal de Momentia.
- `GET /api/wedding-invitations/:token` carga la página pública; `POST /api/wedding-invitations/:token/rsvp` guarda el RSVP grupal. La respuesta pública excluye datos de contacto y claves personales de subida.
- Las páginas devuelven solo metadatos autorizados y URLs GET firmadas de vida corta. No exponen claves R2.
- Los uploads se deshabilitan cuando R2 no está configurado. El bucket privado debe permitir CORS para el origen exacto de `APP_ORIGIN`, método `PUT` y cabecera `Content-Type`.
- **Descarga completa:** el organizador dueño solicita un ZIP64 transmitido por la API. Se incluyen fotos `READY`, no borradas ni ocultas que estaban listas al comenzar la solicitud. Solo el directorio se almacena en un temporal privado eliminado al terminar; no hacer público el bucket. Si R2 falla después de iniciar la respuesta, la descarga se interrumpe y el usuario puede reintentarlo.
- **Portada:** `Event.coverPhotoId` referencia una foto `READY` del mismo evento; la API valida que pertenezca al organizador y limpia la relación al borrarla.

## Decisiones que quedan para implementación

Definir proveedor de correo y política de recuperación de contraseña, expiración de invitaciones, zona horaria de los eventos, política de retención, límites de tasa y procedimiento de recuperación de exportación interrumpida. El diseño móvil y las rutas se ajustarán al alcance de cada fase del roadmap.
