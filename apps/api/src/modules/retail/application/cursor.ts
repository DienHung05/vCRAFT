import { AppError } from '../../../common/errors/app-error';

/** A position in a newest-first list: the row's creation time and id. */
export interface CursorValue {
  t: string;
  id: string;
}

export function encodeCursor(row: { createdAt: Date; id: string } | undefined): string | null {
  if (!row) return null;
  const value: CursorValue = { t: row.createdAt.toISOString(), id: row.id };
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

export function decodeCursor(raw: string): CursorValue {
  try {
    const value = JSON.parse(
      Buffer.from(raw, 'base64url').toString('utf8'),
    ) as Partial<CursorValue>;
    if (
      typeof value.t === 'string' &&
      typeof value.id === 'string' &&
      !Number.isNaN(Date.parse(value.t))
    ) {
      return { t: value.t, id: value.id };
    }
  } catch {
    // Falls through to the error below.
  }
  throw new AppError('VALIDATION_MALFORMED_REQUEST', 'cursor is not valid');
}
