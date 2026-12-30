import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// An invitation's page from public/invitations/<folder>/ (null when there is none). The files are packed with the two routes that read
// them through outputFileTracingIncludes in next.config.ts. `folder` comes from invitationFolder(), never straight from a request.
export const readInvitation = (folder: string): Promise<string | null> =>
  readFile(join(/*turbopackIgnore: true*/ process.cwd(), 'public', 'invitations', folder, 'index.html'), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
