/**
 * Health Check Links API
 * Checks all site links for broken routes
 *
 * Admins only. It makes the server fetch pages, so it never takes the
 * address to fetch from the caller: it checks this site and nothing
 * else.
 */

import { NextRequest, NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import {
  createSuccessResponse,
  withErrorHandling,
} from '@/lib/errors';
import { checkLinksTool } from '@/lib/tools';
import { verifyAdminToken } from '@/lib/auth';

async function handler(request: NextRequest): Promise<NextResponse> {
  const method = 'GET';
  const path = '/api/health/links';

  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  logger.apiRequest(method, path);

  const { searchParams } = new URL(request.url);
  const includeApi = searchParams.get('includeApi') === 'true';
  const timeoutParam = searchParams.get('timeout');
  const timeout = timeoutParam ? parseInt(timeoutParam, 10) : undefined;

  // Use the WAT tool to check links
  const result = await checkLinksTool({
    includeApi,
    timeout,
  });

  if (!result.success) {
    logger.error('Link health check failed', { error: result.error });
    return NextResponse.json(
      { success: false, error: result.error },
      { status: 500 }
    );
  }

  logger.info('Link health check completed', {
    total: result.data?.summary.total,
    healthy: result.data?.summary.healthy,
    broken: result.data?.summary.broken,
  });

  logger.apiResponse(method, path, 200);

  // Return different status based on results
  const status = result.data?.summary.broken === 0 ? 200 : 207; // 207 = Multi-Status

  return NextResponse.json(
    {
      success: true,
      data: result.data,
      healthy: result.data?.summary.broken === 0,
    },
    { status }
  );
}

export const GET = withErrorHandling(handler, 'GET', '/api/health/links');
