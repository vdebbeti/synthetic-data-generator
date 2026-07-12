import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { NextResponse } from 'next/server';

export async function GET() {
  const scriptPath = join(process.cwd(), 'scripts', 'core-local-service.py');
  const script = await readFile(scriptPath, 'utf8');

  return new NextResponse(script, {
    headers: {
      'Content-Type': 'text/x-python; charset=utf-8',
      'Content-Disposition': 'attachment; filename="core-local-service.py"',
      'Cache-Control': 'no-store',
    },
  });
}
