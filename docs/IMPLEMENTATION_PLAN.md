# Plan de implementación

Este plan incorpora el modelo de QR compartido por evento y mantiene las invitaciones de boda por familia como una página independiente. La base continúa en PostgreSQL y las fotos en un bucket R2 privado.

## Fases entregadas previamente

- Base de proyecto, workspaces npm, React/Vite, Express/TypeScript y Prisma.
- Cuentas de organizador, gestión de eventos y recuperación de contraseña con Resend.
- Captura desde cámara del teléfono, cargas R2, galería, portada, moderación y exportación ZIP64.
- Configuración de invitación de boda, familias, diseño editorial y RSVP.

## Refactor actual — acceso fotográfico compartido

- [x] Reemplazar invitaciones fotográficas individuales por un token y QR por evento.
- [x] Crear una sesión anónima en cookie por evento, sin pedir nombre, correo o cuenta.
- [x] Mantener el máximo de 30 fotos por sesión de navegador y evento, con reservas concurrentes en PostgreSQL.
- [x] Revocar sesiones anteriores cuando el organizador rota o revoca el QR.
- [x] Permitir al organizador subir fotos con su sesión normal y sin cuota de participante.
- [x] Bloquear la galería y la exportación del organizador hasta la fecha del evento, manteniendo su capacidad de subir fotos.
- [x] Recuperar y volver a compartir el QR vigente sin rotarlo; cifrar el token recuperable y compartir el enlace por WhatsApp.
- [x] Recuperar y volver a compartir enlaces activos de evento y familia sin rotarlos; cifrar los tokens recuperables.
- [x] Recuperar una vez enlaces antiguos pegando la URL original, sin cambiar su token.
- [x] Retirar cuentas y rutas de acceso individuales de invitado.
- [x] Mantener QR y RSVP de invitación de boda por familia, sin ligarlos al acceso fotográfico.
- [x] Reorganizar el panel del evento para reunir QR, subida del organizador y galería.
- [x] Documentar el límite de privacidad: la cuota se mide por sesión anónima, no por persona identificada.
- [ ] Aplicar la migración en la base local y revisar el estado de Prisma.
- [ ] Probar manualmente QR vigente, rotación/revocación, límite, cámara, galería y carga del organizador con R2 local.
- [ ] Revisar el panel en teléfono y ajustar accesibilidad y textos después de la primera prueba.

## Migración de datos

La migración `20261229000000_reusable_gallery_link_owner_lock` agrega los tokens cifrados del QR del evento y de las invitaciones familiares. Los QR existentes conservan sus hashes y siguen funcionando. Como el token original no se puede derivar del hash, si se tiene el enlace original se pega en el panel una sola vez para cifrarlo y volver a compartir ese mismo QR; si no, hace falta renovarlo. Configurar `GALLERY_TOKEN_ENCRYPTION_KEY` antes de crear o recuperar QR.

`20261224000000_shared_event_qr` elimina los modelos y tablas de cuenta de invitado, enlace individual y sesión antigua, y borra los tokens de QR previos. Conserva las fotos previas. Los registros de fotos sin grupo familiar se convierten a registros genéricos `Invitado` sin email; no son accesibles hasta que el organizador emita un QR nuevo para el evento. Las invitaciones de boda y sus nombres permanecen. Aplicar la migración después de respaldar la base local si se quiere conservar un punto de recuperación.

## Orden sugerido para probar localmente

1. Ejecutar `npm run prisma:migrate` y `npm run prisma:generate`.
2. Arrancar API y web con `npm run dev`.
3. Iniciar sesión como organizador, abrir el panel `Álbum y QR` y crear el QR del evento.
4. Abrir el QR en una ventana privada o en otro teléfono. Confirmar que muestra la galería y permite cargar sin registro.
5. Subir hasta 30 fotos desde la misma sesión; comprobar que la siguiente se rechaza. Probar varias cargas concurrentes, y repetir desde otro navegador para ver el alcance por sesión.
6. Subir una foto desde el panel del organizador, revisar el álbum, moderar y descargar.
7. Rotar el QR; confirmar que el anterior ya no entra y el nuevo abre el álbum.
8. Probar la invitación familiar y el RSVP para comprobar que siguen separados del acceso a fotos.

## Pendientes antes de producción

- R2 real, CORS y URLs firmadas.
- Migración en el entorno compartido con respaldo revisado.
- Revisión de acceso, experiencia móvil, accesibilidad, restauración y monitoreo.
- Acordar retención y purga permanente de eventos archivados.

Las variables necesarias están en [ENVIRONMENT.md](ENVIRONMENT.md), y los criterios de aceptación en [TESTING.md](TESTING.md).
