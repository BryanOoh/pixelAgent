/**
 * Loader for Next.js (`turbopack.rules`, or a webpack rule): the same source
 * stamp as `pixelagentSourcePlugin`, in `next dev` only. Paths are relative to
 * the directory `next dev` runs in. Plain CommonJS, because Turbopack loads
 * loaders with `require`.
 *
 * @this {{ resourcePath: string, async(): (error: unknown, code?: string) => void }}
 * @param {string} code
 */
module.exports = function pixelagentNextLoader(code) {
  if (process.env.NODE_ENV !== 'development') return code;
  const done = this.async();
  // Note: no source map; the stamp keeps every line where it was, so only columns shift
  import('./dist/source-plugin.js').then(
    ({ stampSource }) =>
      done(null, stampSource(code, this.resourcePath, process.cwd())?.code ?? code),
    done
  );
};
