# Pruebas y criterios de aceptación

## Criterios de aceptación

1. Un organizador inicia sesión y solo ve o administra sus propios eventos.
2. Un evento permite crear, editar y archivar su nombre/fecha, y administra un solo QR de fotos activo.
3. Crear o renovar el QR devuelve un enlace `/event/:token`; la base guarda el hash y el token cifrado. Volver a abrir el panel recupera el mismo QR sin rotarlo. Renovar invalida el QR y las sesiones previas.
4. Antes del día del evento, el QR muestra una pantalla de bloqueo, no crea sesión y no permite leer ni cargar fotos. El organizador puede aportar fotos, pero no ver la galería ni descargar el ZIP. El acceso abre a las 00:00 de la fecha del evento en `America/Mexico_City`.
5. Abrir un QR vigente en un teléfono desde la fecha del evento permite ver la galería sin registrarse, escribir nombre o facilitar correo.
6. Una misma sesión de navegador puede subir hasta 30 fotos por evento. La siguiente carga falla desde el backend y no genera una URL firmada nueva.
7. Reservas concurrentes del mismo navegador no pueden hacer que fotos reservadas más aceptadas superen 30. Cancelar o dejar vencer una reserva devuelve el espacio disponible.
8. Las fotos aceptadas se listan en una galería común. Fotos ocultas no aparecen a participantes y una foto borrada deja de estar en R2.
9. El organizador puede tomar/subir una foto desde su panel. Esa foto aparece en el álbum y no consume la cuota de 30 de los participantes.
10. El organizador puede escoger portada, ocultar/restaurar, borrar y descargar el álbum visible como ZIP64 autenticado.
11. El QR revocado o anterior tras una renovación no abre la galería ni permite cargar. Quien entra con el QR vigente recibe una sesión anónima sin PII.
12. Los enlaces de QR de evento y las invitaciones familiares activos se pueden volver a mostrar y compartir por WhatsApp sin renovarlos. Para enlaces antiguos sin token cifrado, pegar la URL ya compartida recupera el mismo token; una URL que no corresponda al hash activo se rechaza.
13. La cuota se limita por sesión anónima de navegador, no por identidad humana. Un navegador distinto o sin cookie obtiene otra cuota; esto evita recopilar/seguir invitados. Dentro de cada sesión la cuota se valida estrictamente en servidor.
14. La invitación de boda conserva su diseño, nombres y contactos familiares, QR propio por familia y RSVP. La familia puede confirmar cualquier cantidad entre 1 y las personas activas de su lista; el backend rechaza cantidades superiores. Al declinar, se guarda 0. Ese QR no crea una cuenta ni una sesión de fotos y sigue disponible antes del día del evento.
15. El panel del organizador tiene acciones claras para editar evento, abrir álbum/QR, configurar invitación de boda y archivar; se puede usar con teclado y en ancho móvil.
16. Migrar elimina cuentas/sesiones/enlaces fotográficos individuales antiguos, borra los QR previos, mantiene fotos y RSVP, y anonimiza registros fotográficos sin relación familiar.

## Recorrido manual local

1. Configurar `.env`, PostgreSQL y R2 de prueba de acuerdo con [ENVIRONMENT.md](ENVIRONMENT.md).
2. Aplicar migraciones y generar el cliente Prisma.
3. Iniciar API y web; entrar como organizador.
4. Crear/abrir un evento, emitir el QR y escanearlo desde otro navegador/dispositivo.
5. Confirmar entrada anónima, cámara, selección de fotos, galería común y el corte en 30 para una sesión. Abrir también la app desde un origen temporal que no esté en CORS de R2 y comprobar que el reintento por la API completa la carga.
6. Probar cargas paralelas para esa misma cookie, recargar la galería, luego probar el panel con una foto del organizador.
7. Rotar y revocar el QR; revisar que el enlace antiguo deje de funcionar y que el QR nuevo permita reingresar.
8. Configurar una invitación de boda, modificar una familia y enviar un RSVP; verificar que los datos y el QR familiar permanezcan separados de las fotos.
9. Probar moderación, portada, borrado y exportación ZIP desde la sesión de organizador.

## Verificaciones automatizadas recomendadas

- API: aislamiento por propietario, tokens de evento inválidos/revocados/rotados, cookie por evento y separación de sesiones entre eventos.
- Concurrencia: varias reservas de fotos que compiten por cuota; el total debe permanecer en 30 o menos.
- Cargas R2: MIME, tamaño, firma binaria, URL vencida, fallo de almacenamiento, cancelación y reintento idempotente.
- Fotos de organizador: autorización cruzada, límites de request, cuota no incrementada y exportación con ambos orígenes.
- Boda: alta/edición/revocación de familia, RSVP con conteo dentro de la lista vigente (incluido el rechazo de un conteo mayor), y no exposición de datos de contacto.
- Web móvil: formularios, lector/descarga QR, cámara, galería, estados de error y navegación con teclado.

La aceptación final con R2 real, teléfonos y respaldo/restauración de datos queda pendiente antes de producción. No ejecutar pruebas con claves, usuarios o fotos reales de producción.

El feed debe incorporar una foto nueva en un máximo de 15 segundos mientras la página permanece visible. Desde la cuadrícula y el visor debe poder descargarse una sola foto con su nombre original; fotos ocultas solo deben permitir esa descarga desde la sesión del organizador.
