'use client';

import { PixelAgent } from 'pixelagent';

export function PixelAgentDev() {
  return process.env.NODE_ENV !== 'production' ? <PixelAgent applyEndpoint="/api/pixelagent" /> : null;
}
