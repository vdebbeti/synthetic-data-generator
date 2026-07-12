import { NextResponse } from 'next/server';
import { IG_VERSIONS, SDTM_REFERENCE_SOURCE, getTemplatesForIg } from '@/lib/syntheticData/sdtmReference';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const igVersion = searchParams.get('igVersion') || IG_VERSIONS[0];
  const versions = [...IG_VERSIONS];
  const selectedIg = versions.includes(igVersion as typeof IG_VERSIONS[number]) ? igVersion : IG_VERSIONS[0];

  return NextResponse.json({
    schema: 'SyntheticSDTMReference.v0.1',
    igVersion: selectedIg,
    source: SDTM_REFERENCE_SOURCE,
    availableIgVersions: versions,
    domains: getTemplatesForIg(selectedIg),
  });
}
