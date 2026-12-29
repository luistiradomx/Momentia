# Pruebas y criterios de aceptación

La suite API ejecutable usa cuentas ficticias, PostgreSQL local y un doble de almacenamiento compatible con R2. No necesita credenciales reales de Resend ni R2. No usar datos ni credenciales de producción.

Desde la raíz, con PostgreSQL local arriba y `DATABASE_URL` definido en `.env`, ejecuta `npm test`. La suite levanta una API en un puerto efímero, crea usuarios con correos aleatorios `example.test`, ejecuta los flujos y elimina sus usuarios al terminar.

## Capas de prueba

- **Unitarias:** validación de datos, políticas de privacidad, autorización de propietario/invitado, caducidad y revocación de invitaciones, estados de carga y cálculo de cuota.
- **Integración API + PostgreSQL:** rutas Express, restricciones y transacciones Prisma, aislamiento entre organizadores/eventos y acceso usando invitaciones válidas e inválidas.
- **Integración de almacenamiento:** la suite usa un doble de R2 para comprobar firma incorrecta, borrado y streaming ZIP64. La carga firmada, CORS, acceso real y vencimiento de URLs siguen pendientes de un bucket de prueba.
- **Cuota concurrente:** la suite manda cuatro reservas simultáneas de 10 fotos para un invitado y confirma que PostgreSQL acepta 30, rechaza la cuarta y conserva los contadores dentro del límite.
- **E2E móvil:** crear evento, abrir QR/enlace de invitado, seleccionar y subir fotos, navegar galería privada y administrar/descargar álbum desde móvil.
- **Invitación de boda:** guardar detalles por evento, crear familias con varios integrantes, abrir la página mediante token familiar, confirmar asistencia y verificar límites de cantidad, plazo y revocación. Los datos de contacto nunca aparecen en la respuesta pública.
- **Calidad:** formato/lint, comprobación TypeScript, migraciones Prisma y build de frontend/backend cuando existan scripts de proyecto.

## Criterios de aceptación

1. Un organizador puede registrarse, iniciar/cerrar sesión y solo consultar o modificar sus propios eventos.
2. Un organizador puede crear varios eventos con nombre, fecha, portada y privacidad; los datos sobreviven reinicios de la API.
3. Cada invitación pertenece a un invitado y evento concretos; un enlace/QR válido habilita solo los permisos definidos para ese invitado. Enlaces inválidos, caducados o revocados se rechazan.
4. La primera aceptación de una invitación permite crear una cuenta global. Otra invitación puede vincularse a esa cuenta verificando su contraseña; una invitación con email asignado solo se acepta con ese correo.
5. Un invitado inicia sesión sin necesitar un enlace nuevo, ve sus eventos vinculados y puede elegir una membresía. No puede seleccionar una membresía de otra cuenta; revocar una membresía corta el acceso a ese evento y conserva los demás.
6. Un invitado activo puede subir hasta 30 fotos al evento. La foto 31 se rechaza en servidor con un error estable y sin URL firmada nueva.
7. La prueba de concurrencia lanza más solicitudes simultáneas que los espacios restantes para un mismo invitado y confirma que el total de reservas más fotos aceptadas nunca supera 30; las rechazadas no dejan reservas huérfanas.
8. Un fallo o expiración libera una reserva una sola vez; reintentos de finalización no duplican fotos ni contadores.
9. Solo los usuarios autorizados acceden a la galería según la privacidad del evento. Las URLs de lectura caducan y una clave de objeto no concede acceso por sí misma.
10. El organizador puede seleccionar portada, ocultar/restaurar y borrar fotos de un evento propio; borrar libera la cuota una vez. Un organizador distinto recibe rechazo y no obtiene objetos ni metadatos.
11. La exportación ZIP64 incluye solo fotos listas y visibles, puede descargarse con sesión del propietario, no se sirve a otro organizador y no se cachea ni publica en R2.
12. En móvil la galería presenta una cuadrícula de tres columnas; al abrir una foto el visor permite navegar con gestos y cerrar con controles visibles. El organizador conserva las acciones de moderación y el invitado no las ve.
13. El flujo principal permite abrir la cámara trasera y cargar automáticamente la foto tomada, además de selección múltiple con progreso, éxito y error.
14. Los secretos y credenciales no aparecen en repositorio, respuestas API ni logs; el bucket y los objetos no son de acceso público.
15. Solo el organizador dueño puede configurar la invitación y administrar familias. La página familiar muestra los nombres y datos del evento, pero no el contacto ni los QRs privados de Momentia.
16. El RSVP se guarda por familia; al aceptar, el backend registra el total de integrantes activos de esa familia sin aceptar una cantidad enviada por el navegador. Se rechaza si la invitación se revoca o termina el plazo configurado.
17. Rotar el QR de invitación familiar invalida su URL previa; renovar un QR personal cambia solo el acceso de esa persona y mantiene la cuota de 30 fotos individual.
18. La página familiar y el formulario RSVP se pueden usar en móvil y muestran horarios, ubicaciones, enlaces de mapa y estado de confirmación con controles legibles.

La suite existente cubre registro y login de organizador, eventos múltiples y aislamiento, invitaciones inválidas/rotadas/revocadas, enlaces de galería, contador compartido de rate limit, cuota concurrente, validación de firma, galería, moderación, portada, borrado y cuota, exportación ZIP64 y recuperación de contraseña del organizador con un mailer simulado. Aún hay que agregar pruebas automatizadas para las cuentas globales de invitado y las invitaciones de boda, y verificar sus vistas en teléfono. El usuario confirmó manualmente que captura y carga desde la cámara funcionan en su teléfono. Siguen pendientes R2 real, entrega real de correo, el resto del recorrido E2E móvil, accesibilidad y restauración/operación de producción.
