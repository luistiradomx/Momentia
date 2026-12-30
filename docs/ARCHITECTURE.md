# Arquitectura de Momentia

## Estado

Momentia es un monolito modular en TypeScript con una API Express, una interfaz React y una base PostgreSQL. Los organizadores sí tienen cuenta. Las personas que participan en un álbum no necesitan registrarse ni iniciar sesión: entran con un QR compartido por evento.

```text
apps/api/       Express: autenticación de organizadores, eventos, fotos y RSVP
apps/web/       React + Tailwind: panel de organización y experiencias móviles
prisma/         Esquema PostgreSQL y migraciones
Cloudflare R2   Bucket privado para los originales
```

La API conserva la autorización, el límite de cargas y los cambios de estado. El navegador intenta transferir fotos directamente a R2 con URLs firmadas de corta duración; si falla por CORS (por ejemplo, al abrir la app por un túnel temporal), reintenta por una ruta del mismo origen que valida la sesión y retransfiere el archivo a R2. La API inspecciona el objeto antes de publicarlo en la galería.

## Reglas de producto

- El organizador administra varios eventos con nombre, fecha, fotos, portada y exportación.
- Cada evento puede tener un QR activo. El organizador lo crea, lo vuelve a mostrar/compartir sin cambiarlo, lo renueva o lo revoca. Se puede compartir antes de la fecha del evento, pero la galería permanece bloqueada para participantes y organizador hasta las 00:00 de esa fecha en `America/Mexico_City`. Renovarlo invalida el enlace y las sesiones anónimas anteriores.
- Quien abre el QR puede ver el álbum y subir fotos sin cuenta, nombre ni correo.
- El límite de 30 se aplica por sesión anónima de navegador y evento. PostgreSQL reserva lugares antes de firmar las cargas, por lo que varias cargas simultáneas de esa sesión no superan el límite.
- El organizador también puede subir fotos; sus fotos no consumen la cuota de participantes.
- Las invitaciones de boda son otra función: mantienen nombres y contacto agrupados por familia, un enlace/QR por familia y RSVP. La familia confirma cuántas de sus personas invitadas asistirán, entre 1 y el total activo; al declinar se guarda 0. No crean acceso fotográfico individual.
- Las fotos y el bucket permanecen privados. Un QR válido es una credencial de acceso: quien lo tenga puede ver y aportar al álbum.

## Modelo de datos

| Entidad | Responsabilidad e invariantes |
| --- | --- |
| `User` / `Session` | Cuenta y sesión revocable del organizador. Contraseñas `scrypt`; tokens opacos almacenados como hash. |
| `Event` | Propietario, nombre, fecha, hash y token cifrado del QR activo, foto de portada y fecha de archivo. El hash valida el acceso; el token cifrado permite que el propietario vuelva a compartir el mismo QR. |
| `Guest` | En esta versión cubre dos casos internos: nombres de la lista familiar de boda y el registro anónimo de cuota creado al entrar con un QR de evento. Los registros anónimos solo usan el nombre genérico `Invitado`, no guardan email ni identificadores personales. `anonymousAccess` distingue ese registro de las personas listadas para RSVP. |
| `VisitorSession` | Sesión opaca anónima asociada a un registro de cuota y evento; su hash se guarda en PostgreSQL y el navegador recibe una cookie `HttpOnly`. |
| `Photo` | Pertenece a un evento y tiene exactamente un origen: `guestId` para una sesión anónima o `uploaderUserId` para el organizador. Mantiene estado, clave R2, formato, tamaño y fechas de reserva/publicación/moderación. |
| `InvitationGroup` | Familia/grupo, contacto del organizador, hash y token cifrado de invitación, estado de RSVP, cantidad de asistentes elegida por la familia y fecha de respuesta. La cantidad no puede superar los miembros activos de `Guest`. Su invitación no da acceso al álbum. |
| `WeddingInvitationSettings` | Diseño y contenido editorial por evento para la invitación de boda. |

`Photo` usa `RESERVED`, `READY`, `FAILED` y `DELETED`. `Event.coverPhotoId` solo puede apuntar a una foto lista, visible y del mismo evento; la API valida esa pertenencia.

## Acceso con QR y cuota

1. El organizador solicita crear o renovar el QR. La API genera un token aleatorio, guarda su hash y una copia cifrada con AES-256-GCM, y responde con `/event/:token`. Si ya había un QR, invalida sus sesiones anteriores. Un GET autenticado devuelve el QR vigente sin rotarlo.
2. Al abrir el enlace antes de la fecha del evento, la API responde con estado bloqueado y el día en que abrirá; no crea una sesión. Desde las 00:00 de ese día en `America/Mexico_City`, la API reutiliza una sesión anónima válida de ese navegador o crea un registro genérico de cuota y una cookie por evento.
3. Las rutas de galería y carga exigen esa cookie y verifican que el evento siga activo y el QR no haya sido revocado.
4. Para una carga, la API valida JPEG, PNG o WebP, tamaño y número de archivos, luego incrementa `reservedPhotoCount` con un `UPDATE ... WHERE ... RETURNING` en una transacción. Reserva + aceptadas nunca pasan de 30 para esa sesión.
5. Tras la carga directa o por la ruta de reintento a R2, la API valida tamaño, MIME y firma binaria, cambia `RESERVED` a `READY` y mueve el contador de reservado a aceptado de forma idempotente. Cancelaciones y vencimientos liberan lugares.
6. La galería consulta fotos nuevas cada 15 segundos mientras la pestaña está visible. Cada foto ofrece un enlace firmado de descarga individual con nombre de archivo; el endpoint de galería conserva las reglas de sesión, privacidad y fecha de apertura.
7. Si una foto participante se elimina, se elimina el objeto de R2 y se libera una unidad de esa sesión. Las fotos del organizador no afectan la cuota.

Esta cuota no intenta identificar personas. Un invitado que use otro navegador o borre sus cookies puede iniciar otra sesión; endurecerlo más requeriría identificar o rastrear dispositivos, algo que el producto evita deliberadamente. El límite de backend sí es estricto dentro de cada sesión, incluso con cargas concurrentes.

## Rutas principales

- Organizador: `POST/GET/PATCH/DELETE /api/events` y rutas de administración de fotos bajo `/api/events/:eventId/photos`.
- QR compartido: `POST /api/event-access/:token`.
- Participantes: `GET /api/events/:eventId/visitor/photos`, `GET .../quota`, `POST .../uploads`, `PUT .../:photoId/content` (reintento de mismo origen), `POST .../:photoId/complete` y `POST .../:photoId/cancel`.
- QR del evento: `POST`, `GET`, `PUT` y `DELETE /api/events/:eventId/gallery-link` crean/renuevan, vuelven a mostrar, recuperan una vez un token anterior conocido o revocan el enlace. La invitación familiar también ofrece `GET` y `PUT .../groups/:groupId/link` para volver a mostrar o recuperar su enlace vigente.
- Invitación de boda: configuración y familias bajo `/api/events/:eventId/wedding-invitation`; página pública y RSVP bajo `/api/wedding-invitations/:token`.
- Exportación: `GET /api/events/:eventId/photos/export` transmite un ZIP64 privado autenticado por la sesión del organizador.

El navegador nunca recibe claves de objeto R2. Las URLs firmadas de lectura y escritura tienen vida limitada. El bucket debe seguir privado y permitir CORS solo al origen de la aplicación.

## Seguridad y privacidad

- El QR del evento da lectura y carga desde la fecha del evento. Antes de esa fecha, el organizador puede subir fotos, pero no verlas, moderarlas ni descargarlas.
- El QR del evento es una credencial. Se guarda como hash para validación y cifrado para volver a compartirlo. `GALLERY_TOKEN_ENCRYPTION_KEY` debe mantenerse estable y fuera del repositorio.
- La fecha de apertura es la fecha calendario ya guardada en el evento, no una segunda configuración. La invitación de boda permanece disponible antes de esa fecha para que las familias puedan consultar detalles y confirmar asistencia.
- No se crea cuenta, nombre, correo ni contraseña para participantes del álbum. El límite usa una cookie aleatoria, no datos de contacto.
- El QR de boda es separado, revocable y solo sirve para consultar la invitación y guardar el RSVP.
- Las sesiones se guardan como hashes; QR de evento y enlaces familiares se guardan como hash y copia cifrada. Cookies `HttpOnly`, `SameSite=Lax` y `Secure` en producción.
- Archivar un evento bloquea acceso nuevo y conserva datos/fotos; la purga automática está desactivada hasta definir retención.
- La migración `20261224000000_shared_event_qr` elimina cuentas y enlaces individuales antiguos, limpia los tokens de QR anteriores y revoca sesiones previas. Conserva las fotos existentes y anonimiza los registros fotográficos no asociados a una familia.

## Operación pendiente

La captura móvil fue probada manualmente por el usuario. Antes de producción faltan la aplicación de migraciones en el entorno final, validación del flujo QR con R2 real, aceptación funcional en teléfonos, accesibilidad, backups/restauración y monitoreo. Consultar [pruebas y aceptación](TESTING.md), [operación](OPERATIONS.md) y [variables de entorno](ENVIRONMENT.md).
