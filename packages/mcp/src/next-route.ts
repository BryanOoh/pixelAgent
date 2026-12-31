import type { ApplyPayload } from '@pixelagent/shared';
import { applyVisualDiff } from './tools.js';

const LOCAL_HOST = /^(localhost|[^:]+\.localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

function refuse(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message, retryable: false } }, { status });
}

/**
 * Next.js route handler: POST ApplyPayload JSON → apply_visual_diff result, in
 * `next dev` only. Re-export it from `app/api/pixelagent/route.ts` and pass
 * `applyEndpoint="/api/pixelagent"` to `<PixelAgent />`.
 *
 * Note: a route handler cannot see the caller's address, so unlike the Vite
 * middleware this trusts the Host header; start `next dev -H 127.0.0.1` on a
 * network you do not trust.
 */
export async function POST(request: Request): Promise<Response> {
  if (process.env.NODE_ENV !== 'development') return new Response(null, { status: 404 });

  const host = (request.headers.get('host') ?? '').toLowerCase();
  if (!LOCAL_HOST.test(host)) return refuse(403, 'FORBIDDEN', `Host ${host} is not localhost`);

  const origin = request.headers.get('origin');
  if (origin !== null && origin.toLowerCase().replace(/^https?:\/\//, '') !== host) {
    return refuse(403, 'FORBIDDEN', `Origin ${origin} is not this dev server`);
  }

  if (!/^application\/json\b/i.test(request.headers.get('content-type') ?? '')) {
    return refuse(415, 'UNSUPPORTED_MEDIA_TYPE', 'Apply expects Content-Type: application/json');
  }

  try {
    const body = (await request.json()) as { payload?: ApplyPayload };
    return Response.json(await applyVisualDiff(process.cwd(), body.payload ?? (body as ApplyPayload)));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ success: false, error: message }, { status: 500 });
  }
}
