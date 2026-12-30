import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// An invitation's page from content/invitations/<folder>/ (null when there is none). Never in public/: Vercel serves a public file before
// any route, which would go round the switch. The files are packed with the two routes that read
// them through outputFileTracingIncludes in next.config.ts. `folder` comes from invitationFolder(), never straight from a request.
export const readInvitation = (folder: string): Promise<string | null> =>
  readFile(join(/*turbopackIgnore: true*/ process.cwd(), 'content', 'invitations', folder, 'index.html'), 'utf8').catch((err: NodeJS.ErrnoException) => {
    if (err.code === 'ENOENT') return null;
    throw err;
  });
