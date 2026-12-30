import { FormEvent, Suspense, lazy, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Icon } from "./Icon";

const PhotoGallery = lazy(() => import("./PhotoGallery").then((module) => ({ default: module.PhotoGallery })));
const PublicWeddingInvitation = lazy(() => import("./WeddingInvitations").then((module) => ({ default: module.PublicWeddingInvitation })));
const WeddingInvitationManager = lazy(() => import("./WeddingInvitations").then((module) => ({ default: module.WeddingInvitationManager })));

type Organizer = { id: string; email: string; displayName: string };
type MomentEvent = {
  id: string;
  name: string;
  eventDate: string;
  coverPhotoId: string | null;
  galleryLinkActive: boolean;
  photoAccessOpen: boolean;
};
type EventInput = { name: string; eventDate: string };
type SharedEvent = {
  id: string;
  name: string;
  eventDate: string;
  access: { status: "open" | "locked"; opensOn?: string };
};

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers });
  const payload = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  if (!response.ok) throw new Error(payload?.error ?? "REQUEST_FAILED");
  return payload as T;
}

function errorMessage(code: string): string {
  const messages: Record<string, string> = {
    AUTH_REQUIRED: "Tu sesión terminó. Vuelve a iniciar sesión.",
    EMAIL_ALREADY_REGISTERED: "Ya existe una cuenta con ese correo.",
    INVALID_CREDENTIALS: "El correo o la contraseña no son correctos.",
    PASSWORD_RECOVERY_NOT_CONFIGURED: "La recuperación por correo no está configurada en este entorno.",
    PASSWORD_RESET_TOKEN_INVALID: "El enlace de recuperación venció o ya se utilizó. Solicita uno nuevo.",
    INVALID_INPUT: "Revisa los datos e inténtalo de nuevo.",
    TOO_MANY_ATTEMPTS: "Hubo demasiados intentos. Espera unos minutos y vuelve a probar.",
    TOO_MANY_REQUESTS: "Se alcanzó el límite temporal de solicitudes. Espera un momento y vuelve a probar.",
    EVENT_NOT_FOUND: "No se encontró ese evento.",
    ORIGIN_NOT_ALLOWED: "La solicitud no coincide con el origen permitido.",
    EVENT_ACCESS_NOT_FOUND: "Este QR venció o fue revocado. Pide al organizador el QR vigente.",
    EVENT_ACCESS_REQUIRED: "Vuelve a abrir el QR del evento para continuar.",
    EVENT_NOT_OPEN: "El álbum de este evento todavía está bloqueado.",
    GALLERY_LINK_NOT_FOUND: "Este evento no tiene un QR activo.",
    GALLERY_LINK_RECOVERY_REQUIRED: "Pega el enlace actual para volver a compartirlo sin cambiar el QR.",
    GALLERY_LINK_RECOVERY_NOT_CONFIGURED: "No se configuró la clave para guardar y recuperar QR activos.",
    GALLERY_LINK_RECOVERY_INVALID: "Ese enlace no coincide con el QR activo de este evento.",
    PHOTO_QUOTA_EXCEEDED: "Ya alcanzaste el máximo de 30 fotos desde este navegador para este evento.",
    PHOTO_TOO_LARGE: "Una de las fotos supera el tamaño máximo permitido.",
    PHOTO_STORAGE_NOT_CONFIGURED: "Las cargas de fotos todavía no están habilitadas en este entorno.",
    PHOTO_STORAGE_UNAVAILABLE: "No se pudo conectar con el almacenamiento. Inténtalo de nuevo.",
    PHOTO_OBJECT_INVALID: "El archivo no coincide con el formato o tamaño indicado.",
    PHOTO_UPLOAD_NOT_FOUND: "No se encontró el archivo cargado. Puedes volver a intentarlo.",
    PHOTO_NOT_FOUND: "La foto ya no está disponible o pertenece a otro evento.",
    GALLERY_NOT_FOUND: "Este enlace de galería no es válido o fue revocado.",
    INVALID_GALLERY_QUERY: "No se pudo cargar esta página del álbum.",
  };
  return messages[code] ?? "No se pudo completar la solicitud. Inténtalo de nuevo.";
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  const [organizer, setOrganizer] = useState<Organizer | null>(null);
  const [events, setEvents] = useState<MomentEvent[]>([]);
  const [eventsLoadFailed, setEventsLoadFailed] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">("register");
  const [passwordResetToken, setPasswordResetToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showNewEventForm, setShowNewEventForm] = useState(false);
  const [sharedEvent, setSharedEvent] = useState<SharedEvent | null>(null);
  const [legacyInviteLink, setLegacyInviteLink] = useState(false);
  const [galleryEventId, setGalleryEventId] = useState<string | null>(null);
  const [galleryRevision, setGalleryRevision] = useState(0);
  const [sharedGalleryRevision, setSharedGalleryRevision] = useState(0);
  const [galleryLink, setGalleryLink] = useState<{ eventId: string; url: string } | null>(null);
  const [weddingEventId, setWeddingEventId] = useState<string | null>(null);
  const [weddingInvitationToken, setWeddingInvitationToken] = useState<string | null>(null);
  const activeWorkspaceRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (galleryEventId || weddingEventId) {
      activeWorkspaceRef.current?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: "start",
      });
    }
  }, [galleryEventId, weddingEventId]);

  async function loadEvents() {
    setEventsLoadFailed(false);
    try {
      const result = await apiRequest<{ events: MomentEvent[] }>("/api/events");
      setEvents(result.events);
    } catch (caught) {
      setEventsLoadFailed(true);
      throw caught;
    }
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (window.location.pathname === "/reset-password") {
          const token = new URLSearchParams(window.location.search).get("token");
          setMode("reset");
          if (token && /^[A-Za-z0-9_-]{43}$/.test(token)) setPasswordResetToken(token);
          else setError(errorMessage("PASSWORD_RESET_TOKEN_INVALID"));
          if (active) setReady(true);
          return;
        }
        const eventShareMatch = window.location.pathname.match(/^\/(?:event|gallery)\/([A-Za-z0-9_-]{43})$/);
        if (eventShareMatch) {
          const access = await apiRequest<{ event: Omit<SharedEvent, "access">; access: SharedEvent["access"] }>(`/api/event-access/${encodeURIComponent(eventShareMatch[1]!)}`, { method: "POST" });
          if (active) setSharedEvent({ ...access.event, access: access.access });
          return;
        }
        const weddingInvitationMatch = window.location.pathname.match(/^\/wedding\/([A-Za-z0-9_-]{43})$/);
        if (weddingInvitationMatch) {
          setWeddingInvitationToken(weddingInvitationMatch[1]!);
          if (active) setReady(true);
          return;
        }
        if (/^\/invite\/[A-Za-z0-9_-]{43}$/.test(window.location.pathname)) {
          setLegacyInviteLink(true);
          if (active) setReady(true);
          return;
        }
        const result = await apiRequest<{ user: Organizer }>("/api/auth/me");
        if (!active) return;
        setOrganizer(result.user);
        try {
          const eventResult = await apiRequest<{ events: MomentEvent[] }>("/api/events");
          if (active) setEvents(eventResult.events);
        } catch (caught) {
          if (active) setEventsLoadFailed(true);
          throw caught;
        }
      } catch (caught) {
        if (active && caught instanceof Error && caught.message !== "AUTH_REQUIRED") {
          setError(errorMessage(caught.message));
        }
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const form = new FormData(event.currentTarget);
    if (mode === "forgot") {
      try {
        await apiRequest<{ message: string }>("/api/auth/forgot-password", {
          method: "POST",
          body: JSON.stringify({ email: String(form.get("email") ?? "") }),
        });
        setNotice("Si existe una cuenta con ese correo, enviaremos instrucciones para cambiar la contraseña.");
      } catch (caught) {
        setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === "reset") {
      try {
        if (!passwordResetToken) throw new Error("PASSWORD_RESET_TOKEN_INVALID");
        await apiRequest<void>("/api/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({
            token: passwordResetToken,
            password: String(form.get("password") ?? ""),
          }),
        });
        setMode("login");
        setPasswordResetToken(null);
        setNotice("Contraseña actualizada. Inicia sesión con la nueva contraseña.");
        window.history.replaceState(null, "", "/");
      } catch (caught) {
        setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      } finally {
        setBusy(false);
      }
      return;
    }

    const body: Record<string, string> = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };
    if (mode === "register") body.displayName = String(form.get("displayName") ?? "");

    try {
      const result = await apiRequest<{ user: Organizer }>(`/api/auth/${mode}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setOrganizer(result.user);
      await loadEvents();
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    try {
      await apiRequest<void>("/api/auth/logout", { method: "POST" });
      setOrganizer(null);
      setEvents([]);
      setNotice(null);
      setError(null);
      setMode("login");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function createEvent(input: EventInput) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest<{ event: MomentEvent }>("/api/events", {
        method: "POST",
        body: JSON.stringify(input),
      });
      await loadEvents();
      setShowNewEventForm(false);
      setNotice("El evento quedó guardado.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      throw caught;
    }
  }

  async function updateEvent(id: string, input: EventInput) {
    setError(null);
    setNotice(null);
    try {
      await apiRequest<{ event: MomentEvent }>(`/api/events/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      });
      await loadEvents();
      setGalleryLink(null);
      setEditingId(null);
      setNotice("Los cambios quedaron guardados.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
      throw caught;
    }
  }

  async function deleteEvent(event: MomentEvent) {
    if (!window.confirm(`¿Archivar “${event.name}”? Podrás volver a crear un evento con ese nombre.`)) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest<void>(`/api/events/${encodeURIComponent(event.id)}`, { method: "DELETE" });
      setEvents((current) => current.filter((item) => item.id !== event.id));
      setNotice("El evento fue archivado.");
    } catch (caught) {
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  async function createGalleryLink(eventId: string) {
    const result = await apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, {
      method: "POST",
    });
    setGalleryLink({ eventId, url: result.url });
    await loadEvents();
  }

  async function revokeGalleryLink(eventId: string) {
    if (!window.confirm("El enlace dejará de funcionar para todos. ¿Quieres revocarlo?")) return;
    await apiRequest<void>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, { method: "DELETE" });
    setGalleryLink(null);
    await loadEvents();
  }

  async function setCoverPhoto(eventId: string, photoId: string) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}/cover`, { method: "POST" });
    await loadEvents();
  }

  async function setPhotoHidden(eventId: string, photoId: string, hidden: boolean) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}`, {
      method: "PATCH",
      body: JSON.stringify({ hidden }),
    });
  }

  async function deletePhoto(eventId: string, photoId: string) {
    await apiRequest(`/api/events/${encodeURIComponent(eventId)}/photos/${encodeURIComponent(photoId)}`, { method: "DELETE" });
    await loadEvents();
  }

  function downloadAlbum(eventId: string) {
    window.location.assign(`/api/events/${encodeURIComponent(eventId)}/photos/export`);
  }

  const focusedEventId = galleryEventId ?? weddingEventId ?? editingId;
  const focusedEvent = events.find((item) => item.id === focusedEventId) ?? null;
  const displayedEvents = focusedEvent ? [focusedEvent] : events;

  function returnToEvents() {
    setGalleryEventId(null);
    setWeddingEventId(null);
    setEditingId(null);
    window.scrollTo({
      top: 0,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  }

  function toggleWeddingManager(eventId: string) {
    const isOpen = weddingEventId === eventId;
    setWeddingEventId(isOpen ? null : eventId);
    setGalleryEventId(null);
  }

  function toggleEventGallery(eventId: string) {
    setGalleryEventId(galleryEventId === eventId ? null : eventId);
    setWeddingEventId(null);
  }

  if (!ready) {
    return <main className="loading-dashboard" aria-busy="true"><aside className="loading-sidebar"><span className="brand-wordmark">Momentia<span>.</span></span><span className="skeleton-bar nav-skeleton" /></aside><section className="loading-content"><span className="skeleton-bar title-skeleton" /><span className="skeleton-bar subtitle-skeleton" /><div className="loading-card-grid">{[0, 1, 2].map((index) => <div className="loading-event-card" key={index}><span className="skeleton-bar loading-cover-skeleton" /><span className="skeleton-bar loading-date-skeleton" /><span className="skeleton-bar loading-name-skeleton" /><span className="skeleton-bar loading-actions-skeleton" /></div>)}</div><span className="sr-only">Cargando tu espacio…</span></section></main>;
  }

  if (weddingInvitationToken) return <Suspense fallback={<main className="app-loading">Preparando tu invitación…</main>}><PublicWeddingInvitation token={weddingInvitationToken} /></Suspense>;
  if (legacyInviteLink) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-stone-200 bg-white p-7 shadow-sm">
          <p className="text-xs font-semibold tracking-[0.2em] text-rose-700 uppercase">Momentia</p>
          <h1 className="mt-4 text-2xl font-semibold text-stone-900">Este QR individual ya no se usa</h1>
          <p className="mt-2 text-sm leading-6 text-stone-600">Los invitados ya no necesitan una cuenta. Pide el QR vigente del evento para ver el álbum y compartir fotos.</p>
        </section>
      </main>
    );
  }

  const eventSharePath = /^\/(?:event|gallery)\/[A-Za-z0-9_-]{43}$/.test(window.location.pathname);
  if (sharedEvent) {
    if (sharedEvent.access.status === "locked") {
      return (
        <main className="guest-page">
          <section className="guest-locked">
            <span className="guest-lock-icon" aria-hidden="true"><Icon name="lock" size={22} /></span>
            <p className="eyebrow">Momentia · Álbum privado</p>
            <h1>El álbum todavía está cerrado</h1>
            <p className="guest-locked-copy">El acceso se habilita el día del evento. Guarda este QR y vuelve a abrirlo en esa fecha.</p>
            <div className="guest-date">
              <p className="text-xs font-medium text-stone-500">{sharedEvent.name}</p>
              <p className="mt-1 font-semibold text-stone-900">{formatDate(sharedEvent.access.opensOn ?? sharedEvent.eventDate)}</p>
            </div>
          </section>
        </main>
      );
    }
    return (
        <main className="guest-page">
        <div className="guest-shell">
          <header className="guest-header">
            <a className="brand-wordmark" href="/">Momentia<span>.</span></a>
            <span className="guest-badge"><Icon name="qr" size={15} /> Álbum por QR · sin cuenta</span>
          </header>
          <section className="guest-event">
            <div className="guest-event-intro">
              <div><p className="eyebrow">El álbum del evento</p><h1>{sharedEvent.name}</h1><p>{formatDate(sharedEvent.eventDate)} <span aria-hidden="true">·</span> Guarda y comparte los momentos.</p></div>
              <div className="guest-camera-mark" aria-hidden="true"><Icon name="camera" size={23} /></div>
            </div>
            <PhotoUploader eventId={sharedEvent.id} onUploaded={() => setSharedGalleryRevision((current) => current + 1)} />
            <Suspense fallback={<p className="gallery-loading" role="status">Preparando el álbum…</p>}><PhotoGallery key={`${sharedEvent.id}-${sharedGalleryRevision}`} endpoint={`/api/events/${encodeURIComponent(sharedEvent.id)}/visitor/photos`} title="Todas las fotos" /></Suspense>
          </section>
        </div>
      </main>
    );
  }

  if (eventSharePath) return <main className="flex min-h-screen items-center justify-center px-5"><p className="max-w-sm text-center text-sm text-rose-800" role="alert">{error ?? errorMessage("EVENT_ACCESS_NOT_FOUND")}</p></main>;

  if (!organizer) {
    return (
      <main className="auth-layout">
        <section className="auth-story" aria-label="Momentia">
          <a className="brand-wordmark" href="/">Momentia<span>.</span></a>
          <div className="auth-story-content">
            <span className="auth-story-icon"><Icon name="image" size={24} /></span>
            <p className="eyebrow">Tus recuerdos, juntos</p>
            <h2>Cada momento merece ser recordado.</h2>
            <p>Un espacio privado para reunir las fotos de cada celebración.</p>
          </div>
          <span className="auth-story-foot">Álbumes compartidos, hechos para volver.</span>
        </section>
        <section className="auth-panel">
          <div className="auth-card">
            <a className="auth-mobile-brand brand-wordmark" href="/">Momentia<span>.</span></a>
            <p className="eyebrow auth-kicker">Tu espacio personal</p>
            <h1>{mode === "register" ? "Crea tu cuenta" : mode === "login" ? "Qué bueno verte" : mode === "forgot" ? "Recupera tu cuenta" : "Elige una contraseña nueva"}</h1>
            <p className="auth-subtitle">{mode === "register" ? "Empieza a reunir las fotos de tus eventos." : mode === "login" ? "Inicia sesión para volver a tus eventos." : mode === "forgot" ? "Te enviaremos un enlace para crear una contraseña nueva." : "El enlace de recuperación solo funciona una vez y vence en una hora."}</p>
            <form className="auth-form" onSubmit={submitAuth}>
              {mode === "register" && <label>Nombre<input name="displayName" autoComplete="name" maxLength={80} required /></label>}
              {mode !== "reset" && <label>Correo electrónico<input type="email" name="email" autoComplete="email" maxLength={254} required /></label>}
              {(mode === "register" || mode === "login" || mode === "reset") && <label>Contraseña {mode === "reset" ? "nueva" : ""}<input type="password" name="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "register" || mode === "reset" ? 12 : 1} maxLength={128} required />{(mode === "register" || mode === "reset") && <span className="field-hint">Usa al menos 12 caracteres.</span>}</label>}
              {error && <p className="status-box status-error" role="alert">{error}</p>}
              {notice && <p className="status-box status-success" role="status">{notice}</p>}
              <button className="button-primary auth-submit" type="submit" disabled={busy || (mode === "reset" && !passwordResetToken)}>{busy ? "Un momento…" : mode === "register" ? "Crear cuenta" : mode === "login" ? "Iniciar sesión" : mode === "forgot" ? "Enviar instrucciones" : "Guardar contraseña nueva"}</button>
            </form>
            {mode === "login" && <button className="auth-link auth-recovery" type="button" onClick={() => { setError(null); setNotice(null); setMode("forgot"); }}>¿Olvidaste tu contraseña?</button>}
            <p className="auth-switch">{mode === "register" ? "¿Ya tienes una cuenta?" : mode === "login" ? "¿Primera vez en Momentia?" : "¿Recordaste la contraseña?"}{" "}<button className="auth-link" type="button" onClick={() => { setError(null); setNotice(null); setMode(mode === "register" ? "login" : mode === "login" ? "register" : "login"); }}>{mode === "register" ? "Inicia sesión" : mode === "login" ? "Regístrate" : "Inicia sesión"}</button></p>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="dashboard-app">
      <aside className="sidebar" aria-label="Navegación principal">
        <a className="brand-wordmark" href="/">Momentia<span>.</span></a>
        <p className="sidebar-label">ESPACIO</p>
        <nav><a className="sidebar-link active" href="/" aria-current="page"><Icon name="image" size={18} />Eventos</a></nav>
        <div className="sidebar-bottom">
          <div className="profile-chip"><span className="profile-avatar" aria-hidden="true">{organizer.displayName.trim().charAt(0).toLocaleUpperCase("es-MX")}</span><span className="profile-copy"><strong>{organizer.displayName}</strong><small>{organizer.email}</small></span></div>
          <button className="sidebar-logout" type="button" onClick={logout} disabled={busy}><Icon name="logout" size={17} />Cerrar sesión</button>
        </div>
      </aside>
      <div className="dashboard-main">
        <header className="mobile-topbar"><a className="brand-wordmark" href="/">Momentia<span>.</span></a><button className="mobile-logout" type="button" onClick={logout} disabled={busy} aria-label="Cerrar sesión"><Icon name="logout" size={18} /></button></header>
        <div className="dashboard-content">
          <section className="page-heading">
            <div><p className="eyebrow">{focusedEvent ? "Evento seleccionado" : "Tu espacio"}</p><h1>{focusedEvent ? focusedEvent.name : "Tus eventos"}</h1><p className="page-subtitle">{focusedEvent ? "Administra el álbum y la invitación de este evento." : "Cada momento merece ser recordado."}</p></div>
            {focusedEvent ? <button className="button-secondary focused-back-button" type="button" onClick={returnToEvents}><span aria-hidden="true">←</span>Todos los eventos</button> : <button className="button-primary new-event-button" type="button" aria-expanded={showNewEventForm} aria-controls={showNewEventForm ? "new-event-form" : undefined} onClick={() => setShowNewEventForm(!showNewEventForm)}><Icon name={showNewEventForm ? "close" : "plus"} size={17} />{showNewEventForm ? "Cerrar" : "Nuevo evento"}</button>}
          </section>
          {error && <p className="status-box status-error dashboard-notice" role="alert">{error}</p>}
          {notice && <p className="status-box status-success dashboard-notice" role="status">{notice}</p>}
          {showNewEventForm && <section id="new-event-form" className="surface-card new-event-form"><div className="section-title-row"><div><p className="eyebrow">Un nuevo recuerdo</p><h2>Crear evento</h2><p>Añade los datos principales; después podrás compartir su QR.</p></div></div><EventForm key={`new-${events.length}`} onSubmit={createEvent} submitLabel="Crear evento" onCancel={() => setShowNewEventForm(false)} /></section>}
          <section className="events-section" aria-labelledby="event-list-title">
            <div className="events-section-heading"><div><h2 id="event-list-title">{focusedEvent ? "Evento abierto" : "Tus álbumes"}</h2><p>{focusedEvent ? formatDate(focusedEvent.eventDate) : `${events.length} ${events.length === 1 ? "evento" : "eventos"}`}</p></div></div>
            {eventsLoadFailed ? <div className="events-error-state"><div className="empty-state-icon"><Icon name="image" size={20} /></div><h3>No pudimos cargar tus eventos</h3><p>Revisa tu conexión e inténtalo otra vez.</p><button className="button-secondary" type="button" onClick={() => void loadEvents().catch(() => undefined)}>Intentar de nuevo</button></div> : events.length === 0 ? <div className="empty-state"><div className="empty-state-icon"><Icon name="spark" size={21} /></div><h3>Aún no tienes eventos</h3><p>Crea tu primer álbum para reunir fotos y compartir un QR privado con tus invitados.</p>{!showNewEventForm && <button className="button-primary" type="button" onClick={() => setShowNewEventForm(true)}><Icon name="plus" size={17} />Crear mi primer evento</button>}</div> : <ul className={`event-grid ${displayedEvents.length === 1 ? "single-event" : ""}`}>
              {displayedEvents.map((item) => <li key={item.id} className="event-grid-item"><article className="event-card">
                {editingId === item.id ? <div className="event-edit-body"><div className="card-edit-heading"><div><p className="eyebrow">Datos del evento</p><h3>Editar evento</h3></div><button className="icon-button" type="button" onClick={() => setEditingId(null)} aria-label="Cerrar edición"><Icon name="close" /></button></div><EventForm key={item.id} initial={item} onSubmit={(input) => updateEvent(item.id, input)} onCancel={() => setEditingId(null)} submitLabel="Guardar cambios" /></div> : <>
                  <div className="event-cover"><EventCover event={item} /><span className={`event-status ${item.photoAccessOpen ? "is-open" : "is-locked"}`}><span className="status-dot" />{item.photoAccessOpen ? "Álbum abierto" : `Abre ${formatShortDate(item.eventDate)}`}</span><details className="event-menu"><summary aria-label={`Opciones de ${item.name}`}><Icon name="more" size={19} /></summary><div className="event-menu-popover"><button className="archive-action" type="button" onClick={() => void deleteEvent(item)}>Archivar evento</button></div></details></div>
                  <div className="event-card-body"><div className="event-date-line"><Icon name="calendar" size={15} /><span>{formatDate(item.eventDate)}</span></div><h3>{item.name}</h3><p className="card-qr-state"><Icon name="qr" size={15} />{item.galleryLinkActive ? "QR activo" : "Todavía sin QR"}</p><div className="event-card-actions"><button className={`card-action ${galleryEventId === item.id ? "selected" : ""}`} type="button" aria-pressed={galleryEventId === item.id} onClick={() => toggleEventGallery(item.id)}><Icon name="image" size={17} /><span>{galleryEventId === item.id ? "Cerrar álbum" : "Álbum y QR"}</span></button><button className={`card-action ${weddingEventId === item.id ? "selected" : ""}`} type="button" aria-pressed={weddingEventId === item.id} onClick={() => toggleWeddingManager(item.id)}><Icon name="users" size={17} /><span>{weddingEventId === item.id ? "Cerrar invitación" : "Invitación"}</span></button><button className="card-action" type="button" onClick={() => { setGalleryEventId(null); setWeddingEventId(null); setEditingId(item.id); }}><Icon name="edit" size={16} /><span>Editar</span></button></div></div>
                </>}
              </article></li>)}
            </ul>}
            {events.find((item) => item.id === galleryEventId || item.id === weddingEventId) && (() => {
              const activeEvent = events.find((item) => item.id === galleryEventId || item.id === weddingEventId)!;
              const showingGallery = galleryEventId === activeEvent.id;
              return <section ref={activeWorkspaceRef} className="event-workspace" aria-label={`Administrar ${activeEvent.name}`}>
                <div className="workspace-heading">
                  <div className="workspace-title"><p className="eyebrow">Administrar evento</p><h2>{activeEvent.name}</h2><p>{showingGallery ? "Controla el acceso, las fotos y la descarga del álbum." : "Edita la invitación y administra la lista de familias."}</p></div>
                  <div className="workspace-heading-actions">
                    <div className="workspace-tabs" role="group" aria-label="Secciones del evento">
                      <button type="button" className={showingGallery ? "active" : ""} aria-pressed={showingGallery} onClick={() => { setGalleryEventId(activeEvent.id); setWeddingEventId(null); }}><Icon name="image" size={16} />Álbum y QR</button>
                      <button type="button" className={!showingGallery ? "active" : ""} aria-pressed={!showingGallery} onClick={() => { setWeddingEventId(activeEvent.id); setGalleryEventId(null); }}><Icon name="users" size={16} />Invitación</button>
                    </div>
                    <button className="button-secondary workspace-close" type="button" onClick={returnToEvents}>Volver a eventos</button>
                  </div>
                </div>
                {showingGallery ? <div className="workspace-body album-manager">
                  <GalleryLinkManager eventId={activeEvent.id} eventName={activeEvent.name} active={activeEvent.galleryLinkActive} url={galleryLink?.eventId === activeEvent.id ? galleryLink.url : null} onCreate={() => createGalleryLink(activeEvent.id)} onRevoke={() => revokeGalleryLink(activeEvent.id)} />
                  <div className="panel-divider" />
                  <PhotoUploader eventId={activeEvent.id} owner onUploaded={() => setGalleryRevision((current) => current + 1)} />
                  {activeEvent.photoAccessOpen ? <><div className="album-admin-heading"><div><h4>Administrar álbum</h4><p>Elige la portada, oculta o elimina fotos.</p></div><button className="button-secondary download-button" type="button" onClick={() => downloadAlbum(activeEvent.id)}><Icon name="download" size={16} />Descargar ZIP</button></div><Suspense fallback={<p className="gallery-loading" role="status">Preparando la galería…</p>}><PhotoGallery key={`${activeEvent.id}-${galleryRevision}`} endpoint={`/api/events/${encodeURIComponent(activeEvent.id)}/photos`} title="Fotos del evento" manager={{ coverPhotoId: activeEvent.coverPhotoId, onSetCover: (photoId) => setCoverPhoto(activeEvent.id, photoId), onSetHidden: (photoId, hidden) => setPhotoHidden(activeEvent.id, photoId, hidden), onDelete: (photoId) => deletePhoto(activeEvent.id, photoId) }} /></Suspense></> : <div className="locked-album-note" role="status"><span><Icon name="lock" size={17} /></span><p><strong>El álbum se abre el {formatDate(activeEvent.eventDate)}.</strong> Puedes agregar tus fotos ahora. La galería, moderación y descarga estarán disponibles cuando llegue la fecha.</p></div>}
                </div> : <div className="workspace-body wedding-manager"><Suspense fallback={<p className="gallery-loading" role="status">Preparando invitaciones…</p>}><WeddingInvitationManager eventId={activeEvent.id} eventName={activeEvent.name} key={`wedding-${activeEvent.id}`} /></Suspense></div>}
              </section>;
            })()}
          </section>
        </div>
      </div>
    </main>
  );
}

function EventCover({ event }: { event: MomentEvent }) {
  const [unavailable, setUnavailable] = useState(false);
  const showPhoto = Boolean(event.coverPhotoId && event.photoAccessOpen && !unavailable);
  return <div className={`event-cover-art ${showPhoto ? "has-photo" : ""}`}>
    {showPhoto && <img src={`/api/events/${encodeURIComponent(event.id)}/cover`} alt="" onError={() => setUnavailable(true)} />}
    {!showPhoto && <><span className="cover-orbit cover-orbit-one" /><span className="cover-orbit cover-orbit-two" /><span className="cover-photo-mark"><Icon name="image" size={27} /></span><span className="cover-caption">MOMENTIA · RECUERDOS EN COMÚN</span></>}
  </div>;
}

function PhotoUploader({ eventId, owner = false, onUploaded }: { eventId: string; owner?: boolean; onUploaded?: () => void }) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const busyRef = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const endpoint = owner
    ? `/api/events/${encodeURIComponent(eventId)}/photos`
    : `/api/events/${encodeURIComponent(eventId)}/visitor/photos`;

  async function putReservedPhoto(
    upload: { id: string; uploadUrl: string; headers: Record<string, string> },
    file: File,
  ) {
    try {
      const direct = await fetch(upload.uploadUrl, { method: "PUT", headers: upload.headers, body: file });
      if (direct.ok) return;
    } catch {
      // R2 may reject the browser's preflight when this app uses a temporary tunnel origin.
    }

    const proxied = await fetch(`${endpoint}/${encodeURIComponent(upload.id)}/content`, {
      method: "PUT",
      headers: upload.headers,
      body: file,
    });
    if (!proxied.ok) {
      const payload = await proxied.json().catch(() => undefined);
      throw new Error(payload?.error ?? "PHOTO_STORAGE_UNAVAILABLE");
    }
  }

  useEffect(() => {
    if (owner) return;
    let active = true;
    void apiRequest<{ remaining: number }>(`${endpoint}/quota`).then((result) => {
      if (active) setRemaining(result.remaining);
    }).catch((caught: unknown) => {
      if (active) setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    });
    return () => { active = false; };
  }, [endpoint, owner]);

  async function uploadFiles(selectedFiles: File[]) {
    const batch = selectedFiles.slice(0, 10);
    if (batch.length === 0 || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setStatus(null);
    setError(null);
    let uploads: Array<{ id: string; uploadUrl: string; headers: Record<string, string> }> = [];
    const completed = new Set<string>();
    try {
      const reservation = await apiRequest<{ uploads: typeof uploads }>(`${endpoint}/uploads`, {
        method: "POST",
        body: JSON.stringify({
          photos: batch.map((file) => ({ originalName: file.name, contentType: file.type, sizeBytes: file.size })),
        }),
      });
      uploads = reservation.uploads;
      for (const [index, upload] of uploads.entries()) {
        await putReservedPhoto(upload, batch[index]!);
        await apiRequest(`${endpoint}/${encodeURIComponent(upload.id)}/complete`, { method: "POST" });
        completed.add(upload.id);
        setStatus(`Foto ${index + 1} de ${uploads.length} guardada.`);
      }
      setFiles([]);
      setStatus(`Listo: ${uploads.length} ${uploads.length === 1 ? "foto guardada" : "fotos guardadas"}.`);
      onUploaded?.();
      if (!owner) {
        const quota = await apiRequest<{ remaining: number }>(`${endpoint}/quota`);
        setRemaining(quota.remaining);
      }
    } catch (caught) {
      await Promise.all(uploads.filter((upload) => !completed.has(upload.id)).map((upload) =>
        apiRequest<void>(`${endpoint}/${encodeURIComponent(upload.id)}/cancel`, { method: "POST" }).catch(() => undefined),
      ));
      setError(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      if (fileInput.current) fileInput.current.value = "";
      if (cameraInput.current) cameraInput.current.value = "";
      busyRef.current = false;
      setBusy(false);
    }
  }

  function uploadSelected(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void uploadFiles(files);
  }

  const quotaReached = !owner && remaining === 0;
  return (
    <section className="photo-uploader" aria-labelledby={`upload-title-${eventId}`}>
      <div className="uploader-heading">
        <div>
          <h2 id={`upload-title-${eventId}`}>{owner ? "Agrega tus fotos" : "Comparte tus fotos"}</h2>
          <p>{owner
            ? "Como organizador puedes subir fotos directamente al álbum."
            : "No necesitas cuenta. Toma una foto o elige imágenes de tu galería; este navegador puede aportar hasta 30 fotos al evento."}</p>
        </div>
        {!owner && remaining !== null && <span className="quota-label">{remaining} de 30 disponibles</span>}
      </div>
      <div className="uploader-actions">
      <button className="button-secondary camera-button" type="button" onClick={() => cameraInput.current?.click()} disabled={busy || quotaReached}>
        <Icon name="camera" size={17} />{busy ? "Subiendo…" : "Abrir cámara"}
      </button>
      <input className="sr-only" type="file" ref={cameraInput} accept="image/jpeg,image/png,image/webp" capture="environment" aria-label="Tomar una foto con la cámara trasera" disabled={busy || quotaReached} onChange={(event) => {
        const captured = event.currentTarget.files?.[0];
        if (captured) void uploadFiles([captured]);
      }} />
      <form className="uploader-form" onSubmit={uploadSelected}>
        <label className="file-picker" htmlFor={`upload-files-${eventId}`}><Icon name="image" size={17} /><span>Elegir fotos</span><small>{files.length ? `${files.length} seleccionadas` : "Desde este dispositivo"}</small>
          <input className="sr-only" id={`upload-files-${eventId}`} type="file" ref={fileInput} accept="image/jpeg,image/png,image/webp" multiple disabled={busy || quotaReached} onChange={(event) => {
            const selected = Array.from(event.currentTarget.files ?? []);
            setFiles(selected.slice(0, 10));
            setStatus(null);
            setError(selected.length > 10 ? "La tanda se limitó a las primeras 10 fotos." : null);
          }} />
        </label>
        {files.length > 0 && <p className="selected-files">{files.map((file) => file.name).join(" · ")}</p>}
        {error && <p className="status-box status-error" role="alert">{error}</p>}
        {status && <p className="status-box status-success" role="status" aria-live="polite">{status}</p>}
        {quotaReached && <p className="quota-reached">Este navegador ya llegó al límite de 30 fotos para el evento.</p>}
        <button className="button-primary upload-submit" type="submit" disabled={busy || files.length === 0 || quotaReached}><Icon name="upload" size={16} />{busy ? "Subiendo…" : "Subir fotos"}</button>
      </form>
      </div>
    </section>
  );
}

function GalleryLinkManager({
  eventId,
  eventName,
  active,
  url,
  onCreate,
  onRevoke,
}: {
  eventId: string;
  eventName: string;
  active: boolean;
  url: string | null;
  onCreate: () => Promise<void>;
  onRevoke: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [restoredUrl, setRestoredUrl] = useState<string | null>(null);
  const [recoveryUrl, setRecoveryUrl] = useState("");
  const [needsRecovery, setNeedsRecovery] = useState(false);
  const currentUrl = url ?? restoredUrl;

  useEffect(() => {
    if (!active || currentUrl) return;
    let mounted = true;
    void apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`).then((result) => {
      if (mounted) setRestoredUrl(result.url);
    }).catch((caught: unknown) => {
      if (!mounted) return;
      const code = caught instanceof Error ? caught.message : "REQUEST_FAILED";
      if (code === "GALLERY_LINK_RECOVERY_REQUIRED") {
        setNeedsRecovery(true);
        setMessage("Pega el enlace que ya compartiste para volver a mostrar este mismo QR; no lo cambia ni lo revoca.");
      } else {
        setMessage(errorMessage(code));
      }
    });
    return () => { mounted = false; };
  }, [active, currentUrl, eventId]);

  async function create() {
    if (active && !window.confirm("El enlace anterior dejará de funcionar. ¿Quieres generar otro?")) return;
    setBusy(true);
    setMessage(null);
    try {
      await onCreate();
      setNeedsRecovery(false);
      setRestoredUrl(null);
      setMessage("Enlace nuevo creado; el anterior quedó revocado.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    setBusy(true);
    setMessage(null);
    try {
      await onRevoke();
      setRestoredUrl(null);
      setMessage("Enlace revocado.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function recover(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await apiRequest<{ url: string }>(`/api/events/${encodeURIComponent(eventId)}/gallery-link`, {
        method: "PUT",
        body: JSON.stringify({ url: recoveryUrl }),
      });
      setRestoredUrl(result.url);
      setRecoveryUrl("");
      setNeedsRecovery(false);
      setMessage("QR activo recuperado. El enlace anterior sigue siendo el mismo.");
    } catch (caught) {
      setMessage(errorMessage(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    if (!currentUrl) return;
    try {
      await navigator.clipboard.writeText(currentUrl);
      setMessage("Enlace copiado.");
    } catch {
      setMessage("No se pudo copiar automáticamente; puedes seleccionar el enlace.");
    }
  }

  return (
    <section className="gallery-link-manager" aria-label="Enlace de galería">
      <div className="manager-section-heading"><div><p className="eyebrow">Acceso compartido</p><h3>QR del evento</h3></div><span className={`manager-qr-state ${active ? "active" : ""}`}><span className="status-dot" />{active ? "Activo" : "Sin crear"}</span></div>
      <p className="manager-description">Comparte este QR para que tus invitados abran el álbum el día del evento y aporten hasta 30 fotos desde su navegador. Renovarlo invalida el anterior.</p>
      <div className="manager-controls">
        <button className="button-secondary" type="button" onClick={() => void create()} disabled={busy}>
          {busy ? "Procesando…" : active ? "Renovar QR" : "Crear QR"}
        </button>
        {active && <button className="button-quiet danger-quiet" type="button" onClick={() => void revoke()} disabled={busy}>Revocar QR</button>}
      </div>
      {message && <p className="manager-feedback" role="status">{message}</p>}
      {needsRecovery && <form className="mt-4 flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void recover(event)}>
        <label className="sr-only" htmlFor={`recover-gallery-link-${eventId}`}>Enlace actual del QR</label>
        <input id={`recover-gallery-link-${eventId}`} className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-3 text-sm" type="url" required value={recoveryUrl} onChange={(event) => setRecoveryUrl(event.target.value)} placeholder={`Pega el enlace que compartiste para ${eventName}`} />
        <button className="rounded-xl border border-stone-300 px-4 py-3 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60" type="submit" disabled={busy}>{busy ? "Guardando…" : "Recuperar QR actual"}</button>
      </form>}
      {currentUrl && (
        <div className="qr-share-card">
          <div className="qr-share-image">
            <QRCodeSVG value={currentUrl} size={164} level="M" marginSize={2} title="Código QR del enlace de galería" />
          </div>
          <div className="qr-share-copy">
            <p className="qr-share-title"><Icon name="check" size={16} />QR listo para compartir</p>
            <code>{currentUrl}</code>
            <div className="qr-share-actions">
              <button className="button-secondary" type="button" onClick={() => void copy()}>Copiar enlace</button>
              <a className="button-secondary" href={currentUrl} target="_blank" rel="noreferrer">Probar QR</a>
              <a className="button-secondary whatsapp-link" href={`https://wa.me/?text=${encodeURIComponent(`Te comparto el QR del evento ${eventName}: ${currentUrl}`)}`} target="_blank" rel="noreferrer">Compartir por WhatsApp</a>
            </div>
            {message && <p className="qr-share-feedback" role="status">{message}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

function EventForm({
  initial,
  onSubmit,
  onCancel,
  submitLabel,
}: {
  initial?: MomentEvent;
  onSubmit: (input: EventInput) => Promise<void>;
  onCancel?: () => void;
  submitLabel: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(initial?.name ?? "");
  const [eventDate, setEventDate] = useState(initial?.eventDate.slice(0, 10) ?? today());

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ name, eventDate });
      if (!initial) {
        setName("");
        setEventDate(today());
      }
    } catch {
      setError("No pudimos guardar el evento. Revisa los datos e inténtalo otra vez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="event-form" onSubmit={submit}>
      <label>
        Nombre del evento
        <input value={name} onChange={(event) => setName(event.target.value)} minLength={1} maxLength={120} required />
      </label>
      <label>
        Fecha
        <input type="date" value={eventDate} onChange={(event) => setEventDate(event.target.value)} required />
        <span className="field-hint">El álbum se abre el día del evento a las 00:00, hora de Ciudad de México.</span>
      </label>
      {error && <p className="status-box status-error" role="alert">{error}</p>}
      <div className="event-form-actions">
        <button className="button-primary" type="submit" disabled={busy}>
          {busy ? "Guardando…" : submitLabel}
        </button>
        {onCancel && <button className="button-secondary" type="button" onClick={onCancel}>Cancelar</button>}
      </div>
    </form>
  );
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" }).format(date);
}

function formatShortDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}
