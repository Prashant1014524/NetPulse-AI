import fs from 'fs/promises';
import path from 'path';

const dataDirectory = path.join(__dirname, '..', '..', 'data', 'runtime');
const writeQueues = new Map<string, Promise<void>>();

export const reviewFile = path.join(dataDirectory, 'reviews.json');
export const auditFile = path.join(dataDirectory, 'audit.json');

export async function readRecords<T>(filePath: string): Promise<T[]> {
  try {
    const value = JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
    return Array.isArray(value) ? value as T[] : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

export async function appendRecord<T>(filePath: string, record: T): Promise<void> {
  const previous = writeQueues.get(filePath) || Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const current = await readRecords<T>(filePath);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    const temporaryPath = `${filePath}.${process.pid}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify([record, ...current], null, 2), 'utf8');
    await fs.rename(temporaryPath, filePath);
  });
  writeQueues.set(filePath, next);
  await next;
}
