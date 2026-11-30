import React, { useEffect, useState } from 'react';
import { fetchPrivateFileBlob, isPrivateFileUrl, openPrivateDocument, resolveImageUrl } from '../../services/api';

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

/**
 * Resolves an image URL for rendering. Public media is returned as-is; private identity
 * documents (/api/files/private/...) are fetched with Authorization + X-API-Key and exposed
 * as a blob: object URL that is revoked when the source changes or the component unmounts.
 */
export function usePrivateObjectUrl(src?: string | null): { url: string | null; state: LoadState; error: string | null } {
  const isPrivate = isPrivateFileUrl(src);
  const publicUrl = isPrivate ? null : resolveImageUrl(src);
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isPrivate || !src) {
      setObjectUrl(null);
      setState('idle');
      setError(null);
      return undefined;
    }

    const controller = new AbortController();
    let createdUrl: string | null = null;
    setState('loading');
    setError(null);

    fetchPrivateFileBlob(src, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setState('ready');
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setObjectUrl(null);
        setState('error');
        setError(err instanceof Error ? err.message : 'Gagal memuat dokumen.');
      });

    return () => {
      controller.abort();
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [src, isPrivate]);

  if (!isPrivate) {
    return { url: publicUrl, state: publicUrl ? 'ready' : 'idle', error: null };
  }
  return { url: objectUrl, state, error };
}

interface PrivateImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  /** Rendered while there is no image (no source, loading failed, or access denied). */
  fallback?: React.ReactNode;
}

/** <img> that transparently loads authenticated private documents. */
export const PrivateImage: React.FC<PrivateImageProps> = ({ src, fallback = null, alt = '', className, ...rest }) => {
  const { url, state, error } = usePrivateObjectUrl(src);

  if (state === 'loading') {
    return <div className={`${className || ''} animate-pulse bg-lt-surface-canvas`} aria-busy="true" aria-label={alt} />;
  }
  if (!url) {
    return <>{fallback ?? (error ? <span className="text-[11px] text-lt-error">{error}</span> : null)}</>;
  }
  return <img src={url} alt={alt} className={className} {...rest} />;
};

interface PrivateDocumentLinkProps {
  url?: string | null;
  label?: string;
  className?: string;
}

/**
 * Shows a document reference. Private documents open in a new tab via an authenticated
 * fetch (never a bare link, which would be rejected); other values are shown as text.
 */
export const PrivateDocumentLink: React.FC<PrivateDocumentLinkProps> = ({ url, label = 'Lihat berkas', className }) => {
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!url) return <span className={className}>-</span>;
  if (!isPrivateFileUrl(url)) return <span className={className}>{url}</span>;

  const handleOpen = async () => {
    setOpening(true);
    setError(null);
    try {
      await openPrivateDocument(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuka berkas.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <span className={className}>
      <button
        type="button"
        onClick={handleOpen}
        disabled={opening}
        className="font-semibold text-lt-primary hover:underline disabled:opacity-60"
      >
        {opening ? 'Membuka…' : label}
      </button>
      {error && <span className="ml-1 text-lt-error">({error})</span>}
    </span>
  );
};

export default PrivateImage;
