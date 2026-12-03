import { useEffect, useState } from 'react';
import { resolveCmsImageDisplayUrl } from '../../services/storage';

interface MemberPhotoDisplayProps {
  stored: string | null;
  alt: string;
  size?: number;
  style?: React.CSSProperties;
}

/** Renders a private member-photos object via a short-lived signed URL. */
export function MemberPhotoDisplay({ stored, alt, size = 40, style }: MemberPhotoDisplayProps) {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!stored) {
        setSrc(null);
        return;
      }
      const url = await resolveCmsImageDisplayUrl('member-photos', stored);
      if (!cancelled) setSrc(url);
    })();
    return () => {
      cancelled = true;
    };
  }, [stored]);

  if (!stored) {
    return null;
  }

  if (!src) {
    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: '50%',
          background: 'rgba(62,200,200,0.12)',
          flexShrink: 0,
          ...style,
        }}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        objectFit: 'cover',
        flexShrink: 0,
        ...style,
      }}
    />
  );
}