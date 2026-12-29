# Plan de implementación

Plan incremental derivado de [la arquitectura](ARCHITECTURE.md) y [el roadmap](../ROADMAP.md). Se avanza por entregas pequeñas, manteniendo `main` fuera de las ramas de trabajo.

## Orden y estado

### P0 — Base de proyecto · completada

- [x] Crear workspaces npm para `apps/api` y `apps/web` con scripts comunes.
- [x] Agregar configuración segura de variables locales y `.gitignore`.
- [x] Preparar PostgreSQL local con Docker Compose, solo accesible por loopback.
- [x] Crear API Express/TypeScript con `/api/health` y verificación de conexión a DB.
- [x] Crear shell React/Vite/Tailwind adaptable a móvil y proxy de API.
- [x] Definir el esquema Prisma inicial para organizadores, eventos, invitados, enlaces y fotos.
- [x] Arrancar PostgreSQL local y confirmar que el contenedor queda saludable.
- [x] Instalar dependencias con lockfile y compilar los workspaces API y web.
- [x] Generar el cliente Prisma y aplicar la migración inicial con la restricción de cuota en PostgreSQL.

**Resultado de P0:** cliente Prisma generado, PostgreSQL local y migraciones aplicadas. La compilación de API/web y la suite de aceptación de API pasan en el entorno local.

### P1 — Autenticación y gestión de eventos · en curso

Decisión inicial: contraseña con `scrypt`, sesión opaca almacenada como hash en PostgreSQL y cookie `HttpOnly`, `SameSite=Lax` y `Secure` en producción. La recuperación usa Resend; los tokens de uso único se almacenan como hash y vencen en una hora.

- [x] Implementar registro, login, logout y consulta de sesión actual.
- [x] Proteger rutas y limitar intentos en endpoints de autenticación.
- [x] Implementar CRUD de eventos con nombre, fecha y privacidad; la portada se añadirá cuando existan cargas de fotos.
- [x] Aislar consultas por `ownerId`.
- [x] Implementar y ejecutar pruebas de autenticación, aislamiento entre organizadores y persistencia.
- [x] Implementar recuperación de contraseña mediante Resend con token hasheado de un solo uso.
- [ ] Configurar `RESEND_API_KEY` y `RESEND_FROM_EMAIL` para comprobar entrega real.
- [ ] Verificar el flujo principal en ejecución local.

**Entrega:** organizador administra sus eventos desde móvil y no puede consultar eventos ajenos.

### P2 — Invitados y acceso por QR · en curso

Decisión inicial: los enlaces no expiran automáticamente y se pueden revocar o rotar desde el evento. Al abrir una invitación, el invitado crea una cuenta global o usa la que ya tiene; esa cuenta puede guardar membresías en varios eventos. Después puede volver con su correo y contraseña sin pedir un enlace nuevo. Las sesiones persistentes duran 14 días; la invitación sigue siendo necesaria para vincular cada evento por primera vez. El organizador ve el token/QR al crearlo o rotarlo, y la base conserva solo el hash.

- [x] Generar tokens por invitado/evento y persistir solo su hash.
- [x] Crear, listar, rotar y revocar invitaciones solo para el evento dueño.
- [x] Generar QR individuales y asociar cada invitación a un invitado/evento.
- [x] Permitir crear o iniciar una cuenta global al aceptar una invitación.
- [x] Permitir iniciar sesión después y elegir entre eventos vinculados a la cuenta.
- [x] Mantener el acceso acotado a cada membresía de evento y respetar revocaciones del organizador.
- [x] Verificar enlaces inválidos/revocados y aislamiento de sesiones entre eventos.

**Entrega:** enlace/QR abre el evento autorizado y no permite suplantar a otro invitado.

### P3 — Carga con cuota concurrente y R2 · implementación inicial

Decisiones iniciales: JPEG/PNG/WebP, 20 MiB máximos por imagen, hasta 10 archivos por solicitud, URL PUT de 5 minutos y reserva de 15 minutos. El tamaño se puede ajustar por entorno; el límite de 30 es fijo.

- [x] Documentar e integrar configuración R2 opcional, sin credenciales en el repositorio.
- [x] Reservar cuota atómicamente antes de firmar URLs para R2.
- [x] Confirmar objetos inspeccionando tamaño, MIME y firma; transición idempotente a aceptada.
- [x] Cancelar reservas y liberar automáticamente las expiradas con limpieza de objetos.
- [x] Probar solicitudes paralelas en PostgreSQL: total pendiente + aceptado nunca mayor a 30.
- [ ] Verificar firma, carga y borrado contra bucket R2 de prueba.
- [x] Conectar selección y carga por tandas desde la interfaz móvil.
- [x] Agregar captura desde la cámara trasera del teléfono con carga automática al tomar la foto.
- [x] Confirmar manualmente en un teléfono que la captura y la carga automática funcionan.

**Entrega:** cada invitado puede cargar hasta 30 fotos, incluso con solicitudes simultáneas.

### P4 — Galería privada y UX móvil · implementación inicial

- [x] Listar fotos READY con cursor y límite por invitado y propietario.
- [x] Emitir URLs GET firmadas cortas; no devolver claves de objeto.
- [x] Habilitar lectura con enlace cuando la privacidad sea `GALLERY_LINK`; guardar solo el hash y permitir rotación/revocación por el dueño.
- [x] Mostrar cuadrícula móvil de tres columnas y visor inmersivo con navegación táctil/teclado.
- [x] Mantener portada, ocultar y borrar dentro del visor del organizador.
- [x] Revisar acceso cruzado y enlaces de galería inválidos/revocados con la suite API.
- [ ] Verificar expiración de URLs con R2 y revisar el flujo en viewports móviles.
- [ ] Conectar R2 real y comprobar navegación/carga en navegador.

**Entrega:** invitados ven y suben fotos solo según la privacidad del evento.

**Pendiente de cierre de P2/P4:** automatizar los casos de cuenta de invitado (crear cuenta desde invitación, aceptar otra invitación con la misma cuenta, login sin enlace, seleccionar evento y revocación) y revisar el nuevo diseño visual en teléfono.

### P5 — Administración y exportación · implementación inicial

- [x] Permitir al organizador elegir una foto `READY` de su evento como portada.
- [x] Ocultar y restaurar fotos; las fotos ocultas dejan de aparecer a invitados y enlaces de lectura.
- [x] Borrar fotos del álbum, eliminar su objeto de R2 y devolver una unidad a la cuota del invitado.
- [x] Exportar el álbum visible como ZIP64 transmitido desde R2 a través de la API; solo el directorio ZIP usa un temporal privado y efímero.
- [x] Limitar exportación al propietario, evitar caché y seleccionar las fotos listas al comienzo de la solicitud.
- [x] Verificar portada, moderación, eliminación/cuota y autorización cruzada con PostgreSQL y almacenamiento simulado.
- [ ] Verificar ZIP64 con un cliente de archivo y descarga de un álbum grande.

**Decisión de exportación:** ZIP64 sin compresión, con fotos transmitidas por streaming autenticado. Solo el directorio ZIP se guarda temporalmente con permisos privados; se borra al terminar o fallar la respuesta. La descarga no genera un enlace independiente: depende de la sesión vigente del propietario y solo vive durante la respuesta; se envía `Cache-Control: private, no-store`. La selección inicial queda limitada a fotos listas y visibles al comenzar la solicitud; si almacenamiento falla después de iniciar la transmisión, la descarga se interrumpe y se puede repetir.

**Entrega:** el organizador administra y descarga el álbum visible de su evento. Las verificaciones funcionales y de R2 quedan pendientes.

### P6 — Preparación de producción · endurecimiento inicial

- [x] Aplicar límites por IP a registro/login, invitaciones, cargas, galerías y exportaciones.
- [x] Agregar cabeceras de seguridad, respuestas API sin caché y configuración explícita de saltos de proxy confiables.
- [x] Limpiar sesiones vencidas periódicamente y documentar sesiones, logs y permisos mínimos de R2.
- [x] Definir el comportamiento de retención conservador: archivar oculta el evento; no existe purga automática hasta aprobar el plazo.
- [x] Guardar contadores de límites por IP en PostgreSQL para que las réplicas compartan el estado.
- [ ] Configurar R2 real, copias de seguridad/restauración y monitoreo del entorno de despliegue.
- [ ] Ejecutar aceptación funcional, accesibilidad y prueba de carga concurrente de `docs/TESTING.md`.

**Entrega:** endurecimiento base codificado y operación inicial documentada en [OPERATIONS.md](OPERATIONS.md); faltan validaciones de infraestructura antes de producción.

### P7 — Invitaciones digitales de boda · implementación inicial

- [x] Configurar contenido de invitación por evento con diseño editorial adaptable a móvil.
- [x] Agrupar miembros y contactos por familia; crear una página dinámica pública por grupo.
- [x] Guardar RSVP familiar con cantidad fijada al total de miembros activos, plazo opcional y nota.
- [x] Generar QR/enlace familiar y QR/enlace individual de Momentia para cada integrante.
- [x] Preparar enlaces para compartir por WhatsApp o correo sin enviar mensajes automáticamente.
- [x] Permitir rotar/revocar la página familiar y renovar accesos individuales de Momentia.
- [ ] Revisar los flujos en móvil y agregar cobertura de integración para creación, privacidad, RSVP, límites y revocación.
- [ ] Importar la lista real de invitados cuando esté disponible y comprobar duplicados/contactos.

**Entrega:** el organizador mantiene sus familias y comparte invitaciones personalizadas; cada invitado puede confirmar asistencia y usar su QR individual de Momentia.

## Decisiones que bloquean fases

- **P1:** proveedor de email decidido: Resend. La entrega real necesita una clave y remitente verificado en `.env` local o en un gestor de secretos.
- **Antes de P2:** duración/expiración de invitaciones y semántica final de privacidad.
- **Antes de P3:** tamaño/tipos máximos y duración de URLs firmadas. **P5:** se adoptó la propuesta de que borrar correctamente una foto elimina su objeto y libera su unidad de cuota.
- **P7:** la respuesta RSVP es por familia y el backend fija asistentes al total de integrantes activos de la lista. No se envían invitaciones desde el servidor; se preparan los mensajes en WhatsApp o email.
- **P4:** semántica inicial fijada: `INVITE_ONLY` es organizador/invitados activos; `GALLERY_LINK` permite lectura de solo lectura a quien tenga el enlace revocable, pero subir siempre requiere invitación individual. **P6:** los eventos archivados se conservan sin purga automática hasta definir un período de retención.
- **P5:** formato ZIP64, transmisión en streaming, sin enlace temporal reutilizable ni archivo exportado persistente; el borrado correcto libera una unidad de cuota.

Las decisiones que no bloquean el esqueleto técnico se pueden cerrar al llegar a su fase; no se agregan credenciales al repositorio.
