import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function sendErrorResponse(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  const errorPayload: {
    code: string;
    message: string;
    details?: Record<string, unknown>;
  } = {
    code,
    message,
  };
  if (details !== undefined) {
    errorPayload.details = details;
  }
  return res.status(statusCode).json({
    success: false,
    error: errorPayload,
  });
}

export function notFoundHandler(req: Request, res: Response): Response {
  return sendErrorResponse(
    res,
    404,
    'ROUTE_NOT_FOUND',
    `Không tìm thấy đường dẫn ${req.method} ${req.path}.`,
  );
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): Response {
  if (err instanceof AppError) {
    return sendErrorResponse(res, err.statusCode, err.code, err.message, err.details);
  }

  if (err instanceof ZodError) {
    return sendErrorResponse(res, 400, 'VALIDATION_ERROR', 'Dữ liệu đầu vào không hợp lệ.', {
      issues: err.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    });
  }

  const bodyParserErr = err as { type?: string; status?: number; statusCode?: number };
  if (bodyParserErr?.type === 'entity.too.large' || bodyParserErr?.status === 413) {
    return sendErrorResponse(
      res,
      413,
      'PAYLOAD_TOO_LARGE',
      'Kích thước dữ liệu gửi lên vượt quá giới hạn 100KB.',
    );
  }

  if (err instanceof SyntaxError && bodyParserErr?.status === 400) {
    return sendErrorResponse(res, 400, 'INVALID_JSON', 'Định dạng JSON không hợp lệ.');
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return sendErrorResponse(
        res,
        409,
        'UNIQUE_CONSTRAINT_VIOLATION',
        'Dữ liệu bị trùng lặp với bản ghi đã tồn tại.',
      );
    }
    if (err.code === 'P2025') {
      return sendErrorResponse(res, 404, 'RECORD_NOT_FOUND', 'Không tìm thấy bản ghi yêu cầu.');
    }
    if (err.code === 'P2034') {
      return sendErrorResponse(
        res,
        409,
        'TRANSACTION_CONFLICT',
        'Hệ thống đang xử lý giao dịch đồng thời, vui lòng thử lại.',
      );
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    console.error('[unhandled-error]', err);
  } else {
    const safeMsg = err instanceof Error ? err.message : 'Unknown error';
    console.error('[unhandled-error]', safeMsg);
  }

  return sendErrorResponse(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.',
  );
}
