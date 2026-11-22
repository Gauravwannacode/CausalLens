import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseKey, supabaseUrl } from '../../../lib/supabase';

/** Verify an email token or exchange an OAuth PKCE code for a session. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  if ((code || tokenHash) && supabaseUrl && supabaseKey) {
    const jar = cookies();
    const client = createServerClient(supabaseUrl, supabaseKey, {
      cookies: {
        getAll: () => jar.getAll(),
        setAll: values => values.forEach(({ name, value, options }) => jar.set(name, value, options)),
      },
    });
    const { error } = tokenHash
      ? await client.auth.verifyOtp({ token_hash: tokenHash, type: 'email' })
      : await client.auth.exchangeCodeForSession(code!);
    if (!error) return NextResponse.redirect(new URL('/', request.url), { headers: { 'Cache-Control': 'no-store' } });
  }
  return NextResponse.redirect(new URL('/?auth=failed', request.url), { headers: { 'Cache-Control': 'no-store' } });
}
