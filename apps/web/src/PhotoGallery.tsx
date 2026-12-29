import { useEffect, useRef, useState } from "react";

type PhotoItem = {
  id: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  uploadedAt: string;
  hidden: boolean;
  url: string;
};

type PhotoManager = {
  coverPhotoId: string | null;
  onSetCover: (photoId: string) => Promise<void>;
  onSetHidden: (photoId: string, hidden: boolean) => Promise<void>;
  onDelete: (photoId: string) => Promise<void>;
};

function galleryError(code: string): string {
  const messages: Record<string, string> = {
    PHOTO_STORAGE_NOT_CONFIGURED: "El almacenamiento de fotos aún no está configurado.",
    PHOTO_STORAGE_UNAVAILABLE: "No se pudo abrir el álbum. Inténtalo de nuevo.",
    PHOTO_NOT_FOUND: "La foto ya no está disponible.",
    TOO_MANY_REQUESTS: "Se alcanzó el límite temporal de solicitudes. Espera un momento y vuelve a probar.",
    GALLERY_NOT_FOUND: "Este enlace de galería no es válido o fue revocado.",
    INVALID_GALLERY_QUERY: "No se pudo cargar esta página del álbum.",
  };
  return messages[code] ?? "No se pudo cargar el álbum.";
}

function uploadedLabel(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf())
    ? ""
    : new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

export function PhotoGallery({
  endpoint,
  title = "Galería",
  manager,
}: {
  endpoint: string;
  title?: string;
  manager?: PhotoManager;
}) {
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const touchStartX = useRef<number | null>(null);
  const selectedIndex = photos.findIndex((photo) => photo.id === selectedPhotoId);
  const selectedPhoto = selectedIndex >= 0 ? photos[selectedIndex] : null;

  async function loadPage(cursor: string | null, append: boolean) {
    if (append) setLoadingMore(true);
    else setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ limit: "24" });
      if (cursor) query.set("cursor", cursor);
      if (manager) query.set("includeHidden", "true");
      const response = await fetch(`${endpoint}?${query.toString()}`);
      const result = await response.json().catch(() => undefined);
      if (!response.ok) throw new Error(result?.error ?? "REQUEST_FAILED");
      const page = result as { photos: PhotoItem[]; nextCursor: string | null };
      setPhotos((current) => append ? [...current, ...page.photos] : page.photos);
      setNextCursor(page.nextCursor);
    } catch (caught) {
      setError(galleryError(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }

  async function runPhotoAction(action: () => Promise<void>) {
    setActionError(null);
    try {
      await action();
      await loadPage(null, false);
    } catch (caught) {
      setActionError(galleryError(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

  function moveSelection(direction: -1 | 1) {
    if (selectedIndex < 0 || photos.length < 2) return;
    const nextIndex = (selectedIndex + direction + photos.length) % photos.length;
    setSelectedPhotoId(photos[nextIndex]!.id);
  }

  useEffect(() => {
    setPhotos([]);
    setNextCursor(null);
    setSelectedPhotoId(null);
    void loadPage(null, false);
  }, [endpoint]);

  useEffect(() => {
    if (!selectedPhoto) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedPhotoId(null);
      if (event.key === "ArrowLeft") moveSelection(-1);
      if (event.key === "ArrowRight") moveSelection(1);
    };
    window.addEventListener("keydown", handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKey);
    };
  }, [selectedPhoto, selectedIndex, photos]);

  return (
    <section className="mt-7" aria-labelledby="photo-gallery-title">
      <div className="flex items-end justify-between gap-3 border-b border-stone-200 pb-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.18em] text-rose-700 uppercase">Momentia · Álbum</p>
          <h2 id="photo-gallery-title" className="mt-1 text-xl font-semibold tracking-tight text-stone-900">{title}</h2>
          {!loading && !error && <p className="mt-1 text-sm text-stone-500">{photos.length}{nextCursor ? "+" : ""} {photos.length === 1 && !nextCursor ? "foto" : "fotos"}</p>}
        </div>
        <button
          className="rounded-full border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-700 transition hover:border-stone-400 hover:bg-stone-50 disabled:opacity-60"
          type="button"
          onClick={() => void loadPage(null, false)}
          disabled={loading || loadingMore}
        >
          Actualizar
        </button>
      </div>

      {manager && <p className="mt-3 text-xs leading-5 text-stone-500">Las fotos ocultas solo aparecen en tu vista. Al borrar una foto se libera un espacio de carga.</p>}
      {error && <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {actionError && <p className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{actionError}</p>}
      {loading && <p className="mt-5 text-sm text-stone-600" role="status">Cargando fotos…</p>}
      {!loading && !error && photos.length === 0 && (
        <div className="mt-5 rounded-3xl border border-dashed border-stone-300 bg-stone-50 px-5 py-12 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-white text-xl shadow-sm" aria-hidden="true">✦</span>
          <p className="mt-3 font-semibold text-stone-900">Aquí empiezan los recuerdos</p>
          <p className="mt-1 text-sm text-stone-600">Las fotos compartidas aparecerán en este álbum.</p>
        </div>
      )}
      {photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-3 gap-1 sm:gap-2 lg:grid-cols-4">
          {photos.map((photo) => (
            <li key={photo.id} className="relative aspect-square overflow-hidden bg-stone-100">
              <button
                className="group block size-full overflow-hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-rose-600"
                type="button"
                onClick={() => setSelectedPhotoId(photo.id)}
                aria-label={`Abrir foto ${photo.originalName}`}
              >
                <img
                  className={`size-full object-cover transition duration-300 group-hover:scale-[1.04] ${photo.hidden ? "opacity-50" : ""}`}
                  src={photo.url}
                  alt={photo.originalName}
                  loading="lazy"
                />
                <span className="absolute inset-0 bg-black/0 transition group-hover:bg-black/10" aria-hidden="true" />
              </button>
              {manager && (photo.hidden || manager.coverPhotoId === photo.id) && (
                <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-black/65 px-2 py-1 text-[10px] font-semibold text-white backdrop-blur-sm">
                  {manager.coverPhotoId === photo.id ? "Portada" : "Oculta"}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {nextCursor && !error && (
        <button
          className="mt-4 w-full rounded-2xl border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-700 transition hover:bg-stone-50 disabled:opacity-60"
          type="button"
          onClick={() => void loadPage(nextCursor, true)}
          disabled={loadingMore}
        >
          {loadingMore ? "Cargando…" : "Ver más fotos"}
        </button>
      )}

      {selectedPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 p-3 text-white sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label={`Foto ${selectedIndex + 1} de ${photos.length}`}
          onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }}
          onTouchEnd={(event) => {
            const start = touchStartX.current;
            const end = event.changedTouches[0]?.clientX;
            touchStartX.current = null;
            if (start !== null && end !== undefined && Math.abs(end - start) > 55) moveSelection(end < start ? 1 : -1);
          }}
        >
          <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-4 py-4 sm:px-6">
            <div className="min-w-0 pr-4">
              <p className="text-sm font-semibold">{selectedIndex + 1} / {photos.length}{nextCursor ? "+" : ""}</p>
              <p className="mt-0.5 truncate text-xs text-white/70">{uploadedLabel(selectedPhoto.uploadedAt)}</p>
            </div>
            <button
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/15 text-2xl leading-none transition hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
              type="button"
              onClick={() => setSelectedPhotoId(null)}
              aria-label="Cerrar foto"
              autoFocus
            >×</button>
          </div>

          <button
            className="absolute left-2 z-10 hidden size-11 items-center justify-center rounded-full bg-white/15 text-2xl transition hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex"
            type="button"
            onClick={() => moveSelection(-1)}
            aria-label="Foto anterior"
          >‹</button>
          <img className="max-h-[78vh] max-w-full select-none object-contain sm:max-h-[82vh]" src={selectedPhoto.url} alt={selectedPhoto.originalName} draggable={false} />
          <button
            className="absolute right-2 z-10 hidden size-11 items-center justify-center rounded-full bg-white/15 text-2xl transition hover:bg-white/25 focus:outline-none focus-visible:ring-2 focus-visible:ring-white sm:flex"
            type="button"
            onClick={() => moveSelection(1)}
            aria-label="Siguiente foto"
          >›</button>

          <div className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/85 via-black/60 to-transparent px-4 pt-10 pb-5 sm:px-6 sm:pb-6">
            <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{selectedPhoto.originalName}</p>
                {manager && <p className="mt-1 text-xs text-white/60">{selectedPhoto.hidden ? "Oculta para invitados" : "Visible para invitados"}{manager.coverPhotoId === selectedPhoto.id ? " · Portada" : ""}</p>}
              </div>
              {manager && (
                <div className="flex flex-wrap gap-2">
                  {manager.coverPhotoId !== selectedPhoto.id && (
                    <button className="rounded-full bg-white px-3.5 py-2 text-xs font-semibold text-stone-900 transition hover:bg-stone-200" type="button" onClick={() => void runPhotoAction(() => manager.onSetCover(selectedPhoto.id))}>Usar como portada</button>
                  )}
                  <button className="rounded-full bg-white/15 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-white/25" type="button" onClick={() => void runPhotoAction(() => manager.onSetHidden(selectedPhoto.id, !selectedPhoto.hidden))}>
                    {selectedPhoto.hidden ? "Mostrar" : "Ocultar"}
                  </button>
                  <button
                    className="rounded-full bg-rose-500/20 px-3.5 py-2 text-xs font-semibold text-rose-100 transition hover:bg-rose-500/35"
                    type="button"
                    onClick={() => void runPhotoAction(() => {
                      if (!window.confirm("¿Borrar esta foto del álbum?")) return Promise.resolve();
                      return manager.onDelete(selectedPhoto.id);
                    })}
                  >Borrar</button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
