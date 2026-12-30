# Plan de seguridad para publicar Momentia

## Objetivo

Reducir el riesgo de toma de cuentas, acceso entre eventos, abuso de cargas y exposición de fotos o datos familiares. No existe una web imposible de vulnerar; la salida pública requiere controles en capas, observabilidad y una prueba externa.

## Controles que ya existen

- Contraseñas con scrypt, sesiones aleatorias almacenadas como hash y cookies `HttpOnly`/`SameSite`; en producción las cookies incluyen `Secure`.
- Los QR se validan por hash y se cifran al guardarlos para que el organizador pueda volver a compartirlos.
- Las rutas de organización verifican pertenencia al evento. El límite de fotos por sesión anónima se reserva en una transacción de PostgreSQL.
- Límites de solicitudes compartidos en PostgreSQL, validación Zod, errores públicos genéricos, R2 privado y URLs firmadas de corta duración.
- CORS de la API restringido por origen y cabeceras `nosniff`, `X-Frame-Options`, `Referrer-Policy` y `Permissions-Policy`.

## Fase 1 — protección del navegador y de cuentas

- [x] Rechazar solicitudes marcadas como `Sec-Fetch-Site: cross-site` y conservar la validación exacta de `Origin` cuando el navegador lo envía.
- [ ] Añadir MFA con passkey o TOTP para organizadores y flujo de recuperación de MFA.
- [ ] Permitir ver y revocar sesiones del organizador; pedir autenticación reciente para cambiar contraseña, rotar QR, borrar fotos o exportar.
- [ ] Verificar el correo del organizador antes de habilitar funciones sensibles. El remitente de producción requiere un dominio verificado en Resend.
- [ ] Añadir límites de login por IP y por identificador de cuenta, respuestas uniformes y métricas de intentos fallidos.

## Fase 2 — fotos y prevención de abuso

- [ ] Decodificar/re-encodar imágenes en servidor, quitar EXIF y rechazar dimensiones/píxeles excesivos, formatos corruptos y contenido no imagen.
- [ ] Limitar concurrencia y bytes por ventana y por evento; mantener límites por IP y reserva atómica por sesión. El límite de 30 por navegador no detiene abuso distribuido con el QR.
- [ ] Revisar específicamente los endpoints de carga directa y reintento por API para limitar memoria, duración y cargas incompletas.
- [ ] Confirmar descarga individual autorizada, URLs cortas y privacidad de fotos ocultas.

## Fase 3 — navegador, datos e infraestructura

- [ ] Publicar una CSP estricta desde el hosting real del frontend, con una política compatible con Vite en desarrollo y los dominios de R2 en producción.
- [ ] Usar HTTPS estable, secretos inyectados desde un gestor, PostgreSQL privado con TLS y una credencial R2 limitada al bucket del proyecto.
- [ ] Configurar Cloudflare WAF/mitigación de bots y alertas de picos de acceso/carga, sin bloquear el flujo QR normal.
- [ ] Cifrar y probar respaldos de PostgreSQL y R2; documentar restauración e incidentes.
- [ ] Definir retención y eliminación permanente de eventos archivados, fotos y contactos familiares.

## Fase 4 — verificación previa a publicación

- [ ] Pruebas de autorización cruzada entre organizadores, sesión/QR revocados, fotos ocultas, recuperación de contraseña y RSVP.
- [ ] Pruebas de CSRF/origen, abuso de límites, carga inválida, imagen bomba, descarga individual y exportación ZIP grande.
- [ ] CI con compilación, suite de seguridad, auditoría de dependencias y escaneo de secretos.
- [ ] Revisión de configuración de producción y prueba de penetración externa antes de abrir registros al público.

## Condiciones de salida

No publicar hasta que estén verificados los controles de Fases 1 a 3 que dependen del producto y del hosting, exista un respaldo restaurable y se hayan cerrado los hallazgos críticos de la Fase 4. Las cuentas de invitado no se agregan: el QR compartido sigue siendo una credencial tipo bearer; su rotación/revocación y el límite de sesión forman parte del modelo de privacidad elegido.
