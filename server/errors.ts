export class ApiError extends Error {
  code: number;
  http: number;
  data?: unknown;
  detail?: string;
  constructor(code: number, message: string, http = 400, data?: unknown, detail?: string) {
    super(message);
    this.code = code;
    this.http = http;
    this.data = data;
    this.detail = detail;
  }
}

export const Errors = {
  badRequest: (msg = '请求参数错误', detail?: string) => new ApiError(40001, msg, 400, undefined, detail),
  forbidden: (msg = '权限不足') => new ApiError(40101, msg, 403),
  notFound: (msg = '资源不存在') => new ApiError(40401, msg, 404),
  conflict: (msg: string, data?: unknown) => new ApiError(40901, msg, 409, data),
  validation: (msg: string, data?: unknown) => new ApiError(42201, msg, 422, data),
  notImplemented: (msg = '功能未接入') => new ApiError(50101, msg, 501),
  connectFailed: (msg: string, detail?: string) => new ApiError(50201, msg, 502, undefined, detail),
  authFailed: (msg: string) => new ApiError(50202, msg, 502),
  internal: (msg = '服务器内部错误', detail?: string) => new ApiError(50000, msg, 500, undefined, detail),
};
