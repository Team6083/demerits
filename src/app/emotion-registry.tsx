"use client";

import createCache, { type EmotionCache } from "@emotion/cache";
import { CacheProvider } from "@emotion/react";
import { useServerInsertedHTML } from "next/navigation";
import { useState } from "react";

/**
 * Collects the styles Emotion (Chakra UI) generates while the server renders, and streams them into the page through
 * Next.js instead of next to each component. Without this, Emotion writes its <style> tags inline in <body>, moves them
 * into <head> when it loads in the browser, and the production build then fails to hydrate (React error #418): the
 * page's elements no longer match what the server sent.
 */
export default function EmotionRegistry({ children }: { children: React.ReactNode }) {
  const [registry] = useState(() => {
    const cache: EmotionCache = createCache({ key: "css" });
    cache.compat = true;
    let inserted: { name: string; global: boolean }[] = [];
    const insert = cache.insert;
    cache.insert = (selector, serialized, sheet, shouldCache) => {
      if (cache.inserted[serialized.name] === undefined) inserted.push({ name: serialized.name, global: !selector });
      return insert(selector, serialized, sheet, shouldCache);
    };
    const flush = () => {
      const names = inserted;
      inserted = [];
      return names;
    };
    return { cache, flush };
  });

  useServerInsertedHTML(() => {
    const names = registry.flush();
    if (names.length === 0) return null;
    const globals: { name: string; css: string }[] = [];
    let css = "";
    let ids = "";
    for (const { name, global } of names) {
      const style = registry.cache.inserted[name];
      if (typeof style !== "string") continue;
      if (global) {
        globals.push({ name, css: style });
      } else {
        css += style;
        ids += ` ${name}`;
      }
    }
    // The data-emotion attributes let Emotion in the browser recognize these styles as already inserted.
    return (
      <>
        {globals.map((g) => (
          <style key={g.name} data-emotion={`${registry.cache.key}-global ${g.name}`} dangerouslySetInnerHTML={{ __html: g.css }} />
        ))}
        {css && <style data-emotion={`${registry.cache.key}${ids}`} dangerouslySetInnerHTML={{ __html: css }} />}
      </>
    );
  });

  return <CacheProvider value={registry.cache}>{children}</CacheProvider>;
}
