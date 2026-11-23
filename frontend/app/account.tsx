'use client';
import { useEffect, useRef, useState } from 'react';
import { Github, LogIn, X } from 'lucide-react';
import { browserClient } from '../lib/supabase';

export function Account({ open, setOpen }: { open: boolean; setOpen: (open: boolean) => void }) {
  const [client] = useState(browserClient);
  const [email, setEmail] = useState('');
  const [user, setUser] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(location.search).get('auth') === 'failed') {
      setMessage('The sign-in link could not be verified. Request a new link.');
      setOpen(true);
    }
    if (!client) return;
    const { data } = client.auth.onAuthStateChange((_, session) => setUser(session ? session.user.email || 'Your account' : undefined));
    return () => data.subscription.unsubscribe();
  }, [client, setOpen]);

  useEffect(() => {
    const panel = dialog.current;
    if (open && !panel?.open) panel?.showModal();
    if (!open && panel?.open) panel.close();
  }, [open]);

  async function signIn(provider: 'email' | 'github') {
    if (!client) return;
    setBusy(true);
    setMessage('');
    const redirectTo = location.origin + '/auth/callback';
    try {
      const result = provider === 'github'
        ? await client.auth.signInWithOAuth({ provider, options: { redirectTo } })
        : await client.auth.signInWithOtp({ email, options: { emailRedirectTo: redirectTo } });
      setMessage(result.error?.message || (provider === 'email' ? 'Check your inbox for a sign-in link.' : 'Opening GitHub…'));
    } catch {
      setMessage('Sign-in is temporarily unavailable.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button className="button account-button" title={user || 'Sign in'} onClick={() => setOpen(true)}><LogIn size={16}/><span>{user || 'Sign in'}</span></button>
    <dialog ref={dialog} className="card modal" aria-label="Account" onClose={() => setOpen(false)}>
        <button className="icon-button modal-close" aria-label="Close account" onClick={() => setOpen(false)}><X size={20}/></button>
        <h2>{user ? 'Your account' : 'Sign in to CausalLens'}</h2>
        {user ? <><p>{user}</p><button className="button" onClick={async () => {
          const { error } = await client!.auth.signOut();
          if (error) setMessage(error.message); else location.assign('/');
        }}>Sign out</button></> : client ? <>
          <form onSubmit={event => { event.preventDefault(); void signIn('email'); }}>
            <label>Email address<input type="email" required value={email} onChange={event => setEmail(event.target.value)}/></label>
            <button className="button primary" disabled={busy}>Send sign-in link</button>
          </form>
          <button className="button" disabled={busy} onClick={() => void signIn('github')}><Github size={17}/> Continue with GitHub</button>
        </> : <><p>This preview uses the sample study. Connect a Supabase project to enable private uploads and email or GitHub sign-in.</p><button className="button primary" onClick={() => setOpen(false)}>Continue with sample</button></>}
        {message && <p role="status">{message}</p>}
    </dialog>
  </>;
}
