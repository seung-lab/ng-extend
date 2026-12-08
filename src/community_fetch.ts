import { functionUrl } from './functions_base';
// Preserve Supabase's response contract while protecting private reads and writes.
const ENDPOINT = functionUrl('ewCommunityData');
const PROTECTED = new Set(['users', 'admins', 'notifications', 'notification_reads', 'working_links', 'feedback_triage', 'site_issues', 'user_groups', 'user_group_members', 'chat_messages', 'pilot_members', 'user_settings', 'user_views', 'blog_posts', 'blog_authors', 'tutorial_step_events', 'tutorial_step_stats', 'access_hub_people', 'access_hub_activity', 'access_hub_recent_edits', 'access_hub_player_datasets', 'access_hub_tutorials', 'site_text_edits', 'team_time_days',
  // The lab's saved texts: the public key has no access to the table
  // (supabase-site-texts.sql), so a direct read was refused and every text
  // showed the code's wording (Ames 2026-12-08: Celia's edits "disappeared").
  'site_texts']);
const nativeFetch = window.fetch.bind(window);

export const communityFetch: typeof fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  const table = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
  const read = ['GET', 'HEAD'].includes(request.method);
  if (url.origin !== 'https://javthknksdcrlhiaaptj.supabase.co' || !table || (read && !PROTECTED.has(table))) return nativeFetch(request);
  let token: string | null = null;
  try { token = JSON.parse(localStorage.getItem('auth_token_v2_https://global.daf-apis.com/sticky_auth') || '{}').accessToken || null; } catch { /* anonymous read */ }
  const text = ['GET', 'HEAD'].includes(request.method) ? '' : await request.text();
  const response = await nativeFetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: request.signal,
    body: JSON.stringify({ table, method: request.method, query: url.search.slice(1), token,
      body: text ? JSON.parse(text) : undefined,
      accept: request.headers.get('accept'), prefer: request.headers.get('prefer'),
      range: request.headers.get('range'),
    }),
  });
  const envelope = await response.json();
  if (!response.ok) return new Response(JSON.stringify(envelope), { status: response.status, headers: { 'Content-Type': 'application/json' } });
  return new Response(request.method === 'HEAD' || envelope.status === 204 ? null : envelope.body, { status: envelope.status, headers: envelope.headers });
};
