# Pruebas y criterios de aceptación

Estas pruebas son el plan para las fases de implementación; todavía no hay una suite automatizada ejecutable en el repositorio. Se deben usar cuentas y archivos ficticios, base de datos de prueba y un bucket R2 de prueba o un doble compatible. No usar datos ni credenciales de producción.

## Capas de prueba

- **Unitarias:** validación de datos, políticas de privacidad, autorización de propietario/invitado, caducidad y revocación de invitaciones, estados de carga y cálculo de cuota.
- **Integración API + PostgreSQL:** rutas Express, restricciones y transacciones Prisma, aislamiento entre organizadores/eventos y acceso usando invitaciones válidas e inválidas.
- **Integración de almacenamiento:** doble de R2 o bucket de prueba para comprobar firma, objeto inexistente, metadatos/tamaño incorrectos, borrado y caducidad. No simular como aprobado un acceso de R2 que no se ejecutó.
- **Cuota concurrente:** para un invitado con espacios restantes, reservar más fotos simultáneas que su saldo y comprobar en PostgreSQL que reservas más aceptadas nunca superan 30.
- **E2E móvil:** crear evento, abrir QR/enlace de invitado, seleccionar y subir fotos, navegar galería privada y administrar/descargar álbum desde móvil.
- **Calidad:** formato/lint, comprobación TypeScript, migraciones Prisma y build de frontend/backend cuando existan scripts de proyecto.

## Criterios de aceptación

1. Un organizador puede registrarse, iniciar/cerrar sesión y solo consultar o modificar sus propios eventos.
2. Un organizador puede crear varios eventos con nombre, fecha, portada y privacidad; los datos sobreviven reinicios de la API.
3. Cada invitación pertenece a un invitado y evento concretos; un enlace/QR válido habilita solo los permisos definidos para ese invitado. Enlaces inválidos, caducados o revocados se rechazan.
4. Un invitado activo puede subir hasta 30 fotos al evento. La foto 31 se rechaza en servidor con un error estable y sin URL firmada nueva.
5. La prueba de concurrencia lanza más solicitudes simultáneas que los espacios restantes para un mismo invitado y confirma que el total de reservas más fotos aceptadas nunca supera 30; las rechazadas no dejan reservas huérfanas.
6. Un fallo o expiración libera una reserva una sola vez; reintentos de finalización no duplican fotos ni contadores.
7. Solo los usuarios autorizados acceden a la galería según la privacidad del evento. Las URLs de lectura caducan y una clave de objeto no concede acceso por sí misma.
8. El organizador puede seleccionar portada, ocultar/restaurar y borrar fotos de un evento propio; borrar libera la cuota una vez. Un organizador distinto recibe rechazo y no obtiene objetos ni metadatos.
9. La exportación ZIP64 incluye solo fotos listas y visibles, puede descargarse con sesión del propietario, no se sirve a otro organizador y no se cachea ni publica en R2.
10. El flujo principal es usable en viewport móvil, admite selección múltiple y muestra progreso, éxito y error de carga de forma clara.
11. Los secretos y credenciales no aparecen en repositorio, respuestas API ni logs; el bucket y los objetos no son de acceso público.

Antes de publicar cada fase, enlazar los criterios aplicables con pruebas concretas y registrar las pruebas ejecutadas y su resultado. No considerar aprobada una capa que quedó sin ejecutar.
