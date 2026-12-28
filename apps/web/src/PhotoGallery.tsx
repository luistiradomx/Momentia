import { useEffect, useState } from "react";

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

  async function runPhotoAction(action: () => Promise<void>) {
    setActionError(null);
    try {
      await action();
      await loadPage(null, false);
    } catch (caught) {
      setActionError(galleryError(caught instanceof Error ? caught.message : "REQUEST_FAILED"));
    }
  }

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

  useEffect(() => {
    setPhotos([]);
    setNextCursor(null);
    void loadPage(null, false);
  }, [endpoint]);

  return (
    <section className="mt-7" aria-labelledby="photo-gallery-title">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="photo-gallery-title" className="text-lg font-semibold text-stone-900">{title}</h2>
          {!loading && !error && <p className="mt-1 text-sm text-stone-500">{photos.length} {photos.length === 1 ? "foto" : "fotos"} en esta página</p>}
          {manager && <p className="mt-1 text-xs text-stone-500">Las fotos ocultas solo aparecen en esta vista. Borrar una foto libera un espacio de carga.</p>}
        </div>
        <button
          className="rounded-xl border border-stone-300 px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-60"
          type="button"
          onClick={() => void loadPage(null, false)}
          disabled={loading || loadingMore}
        >
          Actualizar
        </button>
      </div>

      {error && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {actionError && <p className="mt-4 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{actionError}</p>}
      {loading && <p className="mt-5 text-sm text-stone-600" role="status">Cargando fotos…</p>}
      {!loading && !error && photos.length === 0 && (
        <div className="mt-4 rounded-2xl border border-dashed border-stone-300 px-5 py-8 text-center">
          <p className="font-medium text-stone-800">El álbum todavía está vacío</p>
          <p className="mt-1 text-sm text-stone-600">Las fotos nuevas aparecerán aquí cuando se carguen.</p>
        </div>
      )}
      {photos.length > 0 && (
        <ul className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-4">
          {photos.map((photo) => (
            <li key={photo.id} className={`overflow-hidden rounded-2xl border bg-stone-100 ${photo.hidden ? "border-amber-300" : "border-stone-200"}`}>
              <a className="block focus:outline-none focus:ring-2 focus:ring-inset focus:ring-rose-600" href={photo.url} target="_blank" rel="noreferrer">
                <img className={`aspect-square w-full object-cover ${photo.hidden ? "opacity-60" : ""}`} src={photo.url} alt={photo.originalName} loading="lazy" />
              </a>
              <p className="truncate px-2.5 py-2 text-xs text-stone-600" title={photo.originalName}>{photo.originalName}</p>
              {manager && (
                <div className="flex flex-wrap gap-1.5 px-2.5 pb-2">
                  {photo.hidden && <span className="mr-auto self-center text-[11px] font-medium text-amber-800">Oculta</span>}
                  {manager.coverPhotoId === photo.id && <span className="mr-auto self-center text-[11px] font-medium text-rose-800">Portada</span>}
                  {manager.coverPhotoId !== photo.id && (
                    <button className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void runPhotoAction(() => manager.onSetCover(photo.id))}>Usar portada</button>
                  )}
                  <button className="rounded-lg border border-stone-300 px-2 py-1.5 text-xs font-medium text-stone-700 hover:bg-white" type="button" onClick={() => void runPhotoAction(() => manager.onSetHidden(photo.id, !photo.hidden))}>
                    {photo.hidden ? "Mostrar" : "Ocultar"}
                  </button>
                  <button
                    className="rounded-lg px-2 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                    type="button"
                    onClick={() => void runPhotoAction(() => {
                      if (!window.confirm("¿Borrar esta foto del álbum?")) return Promise.resolve();
                      return manager.onDelete(photo.id);
                    })}
                  >Borrar</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {nextCursor && !error && (
        <button
          className="mt-4 w-full rounded-xl border border-stone-300 px-4 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-60 sm:w-auto"
          type="button"
          onClick={() => void loadPage(nextCursor, true)}
          disabled={loadingMore}
        >
          {loadingMore ? "Cargando…" : "Ver más fotos"}
        </button>
      )}
    </section>
  );
}
