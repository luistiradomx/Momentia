# Operación y endurecimiento

Guía inicial para desarrollo y despliegues de Momentia. Los pasos marcados como pendientes requieren infraestructura real y aún no se consideran verificados.

## Límites de solicitudes

La API aplica límites por IP con contadores compartidos en PostgreSQL:

| Flujo | Límite inicial |
| --- | --- |
| Registro e inicio de sesión | 10 en 15 minutos |
| Acceso anónimo por QR de evento | 80 en 15 minutos |
| Crear, editar o archivar eventos | 30 en 15 minutos |
| Crear, rotar o revocar invitaciones | 40 en 15 minutos |
| Crear o revocar enlaces de galería | 20 en 15 minutos |
| Solicitar reservas de carga | 30 en 15 minutos |
| Confirmar o cancelar reservas | 120 en 15 minutos |
| Moderar, cambiar portada o borrar fotos | 60 en 15 minutos |
| Leer galerías de invitado, propietario o con enlace | 120 en 15 minutos |
| Exportar un álbum | 5 por hora |

Los contadores guardan un hash del bucket y la IP normalizada; no almacenan la IP directamente. Si hay un proxy inverso, configurar `API_TRUST_PROXY_HOPS` con el número exacto de saltos controlados. No establecer `trust proxy` como `true`. Los contadores vencidos se limpian cada hora y las réplicas comparten el estado mediante PostgreSQL.

Las respuestas API llevan `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` y `Referrer-Policy: no-referrer`. La API compara `Origin` con una lista exacta y rechaza solicitudes marcadas como `Sec-Fetch-Site: cross-site`; las cookies de sesión usan `SameSite=Lax`. En producción se agrega HSTS. Los errores al cliente usan códigos estables; los logs actuales registran mensajes operativos y tipo de error, nunca tokens ni credenciales. La política CSP del documento debe configurarse también en el hosting del frontend.

## Sesiones y enlaces

- Sesión de organizador: 14 días; cookie `HttpOnly`, `SameSite=Lax`, `Secure` en producción.
- Sesión anónima de foto: 14 días por evento; la rotación o revocación del QR la invalida antes.
- Un proceso periódico elimina sesiones vencidas cada hora; las reservas de carga vencidas se barren cada minuto.
- El QR de fotos no caduca automáticamente en esta versión; el organizador lo puede revocar o rotar. Los QR de invitación de boda tienen ciclo de vida independiente.
- Las URLs firmadas de R2 duran hasta 15 minutos según configuración; el valor predeterminado es 5 minutos.

## Restablecer contraseña en desarrollo local

Las contraseñas se guardan como hashes scrypt y no se pueden descifrar. Para cambiar una contraseña olvidada en la base PostgreSQL local, ejecuta `npm run auth:reset-local-password` desde la raíz. El comando lista las cuentas locales, pide la nueva contraseña dos veces sin mostrarla y actualiza el hash; también invalida las sesiones y tokens de recuperación anteriores. Rechaza `NODE_ENV=production` y bases de datos que no estén en `localhost`.

## Retención y eliminación

Archivar un evento lo oculta de la lista y bloquea nuevos accesos, pero conserva el evento y sus fotos. No existe purga automática de eventos archivados: se retendrán hasta que se defina una política de eliminación permanente y su período. Esta decisión evita borrar álbumes sin una regla aprobada. El borrado individual de fotos sí es inmediato: requiere que R2 confirme la eliminación, cambia el estado en PostgreSQL y devuelve una unidad de cuota.

Antes de habilitar la purga de eventos, definir un plazo de retención, el aviso a organizadores, la política de recuperación y la eliminación coordinada de objetos R2 y filas de PostgreSQL. Una copia de seguridad no debe restaurarse de forma pública ni fuera de un entorno aislado.

## PostgreSQL y R2

- Restringir el acceso de red de PostgreSQL al servicio de la API y mantener copias cifradas y periódicas fuera del entorno de ejecución.
- Ensayar restauraciones de PostgreSQL y de objetos R2 en un entorno de prueba; conservar claves compatibles con la restauración en el gestor de secretos.
- La credencial R2 de la API debe estar limitada al bucket del proyecto y a lectura/escritura de objetos necesarios para `GetObject`, `HeadObject`, `PutObject` y `DeleteObject`. No necesita permisos de administración de cuenta ni acceso a otros buckets.
- Mantener el bucket privado. Configurar CORS solo para el origen real de la app, método `PUT` y `Content-Type`.
- Rotar claves R2 reemplazando primero el secreto desplegado y verificar las operaciones antes de revocar la clave anterior.

## Pendiente antes de producción

- Elegir y probar el período de retención para eventos archivados y una tarea de purga idempotente.
- Configurar credenciales R2 en el gestor de secretos, CORS del bucket, backups y restauración.
- Ejecutar los criterios de `TESTING.md`, incluida la autorización cruzada y la descarga ZIP64 grande, contra PostgreSQL y R2 de prueba.
- Ajustar límites y revisar alertas después de medir uso real, manteniendo logs sin datos personales innecesarios.
