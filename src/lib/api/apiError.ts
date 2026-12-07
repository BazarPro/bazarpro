/**
 * Errors of the backend: a code the app translates (errors.json), its parameters and a
 * German message for logs. Apart from the client (./client.ts), so that pages which only
 * read public data (lib/api/publicApi.ts) need not load it.
 */

export type ErrorParams = Record<string, string | number>;

export type ApiErrorData = {
  code: string;
  params?: ErrorParams;
  /** German text, for logs and codes the app does not know */
  message: string;
  /** The error of one item when a whole cart fails */
  cause?: { code: string; params?: ErrorParams };
};

export class ApiError extends Error {
  readonly status: number;
  readonly data: ApiErrorData;

  constructor(status: number, data: ApiErrorData) {
    super(data.message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }

  get code() {
    return this.data.code;
  }
}

/** The error a failed response carries, also when it is no JSON (a proxy's error page). */
export async function readError(response: Response): Promise<ApiError> {
  let body: Partial<ApiErrorData> | null = null;
  try {
    body = (await response.json()) as Partial<ApiErrorData>;
  } catch {
    // not JSON, e.g. a proxy error page
  }
  return new ApiError(response.status, {
    code: typeof body?.code === 'string' ? body.code : 'internal',
    message: typeof body?.message === 'string' ? body.message : `HTTP ${response.status}`,
    ...(body?.params ? { params: body.params } : {}),
    ...(body?.cause ? { cause: body.cause } : {}),
  });
}
