import React, { useState } from 'react';
import { pictureSources } from '../../lib/pictures';

const ERROR_IMG_SRC =
  'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iODgiIGhlaWdodD0iODgiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgc3Ryb2tlPSIjMDAwIiBzdHJva2UtbGluZWpvaW49InJvdW5kIiBvcGFjaXR5PSIuMyIgZmlsbD0ibm9uZSIgc3Ryb2tlLXdpZHRoPSIzLjciPjxyZWN0IHg9IjE2IiB5PSIxNiIgd2lkdGg9IjU2IiBoZWlnaHQ9IjU2IiByeD0iNiIvPjxwYXRoIGQ9Im0xNiA1OCAxNi0xOCAzMiAzMiIvPjxjaXJjbGUgY3g9IjUzIiBjeT0iMzUiIHI9IjciLz48L3N2Zz4KCg==';

/**
 * A picture by its URL; a placeholder where it has none or does not load. With `sizes` a
 * stored picture is loaded as large as it is shown (lib/pictures.ts).
 */
export function FallbackImage(props: React.ImgHTMLAttributes<HTMLImageElement>) {
  // The picture that failed: another one in its place gets its own chance
  const [failed, setFailed] = useState<string>();
  const { src, alt, style, className, sizes, onError, ...rest } = props;

  return !src || failed === src ? (
    <div
      className={`inline-block bg-gray-100 text-center align-middle ${className ?? ''}`}
      style={style}
    >
      <div className="flex items-center justify-center w-full h-full">
        <img src={ERROR_IMG_SRC} alt={alt ?? ''} {...rest} data-original-url={src} />
      </div>
    </div>
  ) : (
    <img
      alt={alt}
      className={className}
      style={style}
      {...rest}
      // Last: `loading` must be known before the browser gets the address
      {...pictureSources(src, sizes)}
      onError={(event) => {
        setFailed(src);
        onError?.(event);
      }}
    />
  );
}
