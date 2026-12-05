'use strict';

// Pure policy builder: tested without credentials, a database, or production writes.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Screenshots only ever point at our own public storage (ewSecureUpload output).
const OWN_STORAGE = 'https://javthknksdcrlhiaaptj.supabase.co/storage/v1/object/public/';
// Blog covers may also be images that ship with the public site itself.
const SITE_ASSETS = 'https://connectome.quest/assets/';
// Chat reactions on offer; keep in step with CHAT_REACTION_EMOJI in src/store.ts.
// The six quick ones, then the longer list behind the picker's "+" (Ames
// approved it 2026-10-11). Nothing outside this list is accepted.
const REACTION_EMOJI = new Set([
  ':pyr-gem:', // the Pyr gem, drawn as a picture by the game (Ames 2026-10-27)
  '👍', '❤️', '🔥', '😂', '🎉', '🧠',
  '👋', '👌', '👏', '🙌', '🙏', '💯', '✅', '🤝', '🫡', '😀', '😄', '😊', '😎', '🤩', '🥳', '😅', '🤗', '🤔', '👀', '😮', '🤯', '💡', '❓', '😢', '🫂', '💙', '💜', '🔬', '🧬', '🧪', '✂️', '🔗', '🧩', '🗺️', '🏆', '⭐', '✨', '🚀', '🌈',
]);
const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
/** Researchers from the labs (Ames 2026-11-21: "Make Jan's account gold - he
 *  is with a research lab"): a gold name in chat, rank 'researcher', with no
 *  admin powers. Kept in step with src/util/researchers.ts. */
const RESEARCHERS = new Set([
  '5bb0310a-b42d-4d13-937f-eab620794949',  // Jan Lause (jan_lause)
  '29d6ef4d-ba1c-44ef-aeeb-edfff3fda0b7',  // Eric Hammerschmith
]);
// users.last_edit_date and users.total_days are never writable from a browser:
// the database decides when a new day starts (supabase-days-need-action.sql),
// and a browser that could set the date back could count one day many times.
// favorite_badges_bronze and trophy_order need supabase-trophy-case-favorites.sql,
// and dataset_order supabase-dataset-order.sql,
// run BEFORE this is deployed: a select of a column that is not there fails,
// and every profile read uses this list.
const PUBLIC_USER_COLUMNS = 'id,display_name,flag,bio,total_edits,total_merges,total_splits,cells_completed,current_streak,longest_streak,last_edit_date,created_at,updated_at,favorite_badge,avatar_json,avatar_thumbnail_url,avatar_coins_spent,avatar_updated_at,tutorial_active,tutorial_1_step,tutorial_2_step,tutorial_3_step,cave_user_id,username,last_edit_at,last_cave_sync_at,total_annotations,favorite_badges,favorite_badges_bronze,trophy_order,dataset_order,total_days';
const columns = {
  users: PUBLIC_USER_COLUMNS+',middleauth_email',
  admins: 'id,user_id,email,created_at',
  // reply_* (supabase-report-replies.sql): only named here so they may be asked
  // for by name; a plain read (select *) never depends on them existing.
  notifications: 'id,title,body,image_url,thumbnail_url,send_at,expires_at,target_type,target_id,post_to_chat,created_at,created_by,chat_posted_at,reply_triage_id,reply_text,replied_at,reply_screenshot_url,reply_view_url,reply_dataset,reply_build',
  notification_reads: 'id,notification_id,user_id,read_at,dismissed,dismissed_at',
  working_links: 'id,user_id,title,note,starred,url,dataset,position_x,position_y,position_z,visible_segments,is_public,shared_group_id,created_at,updated_at,screenshot_url',
  // Who is in chat right now. Public: usernames are already public in chat.
  chat_presence: 'user_id,name,last_seen_at,joined_at,dataset',
  feedback_triage: 'id,source,source_id,source_excerpt,recommendation,rationale,proposed_message,spec,status,reviewed_by,reviewed_at,created_at,slack_channel,slack_ts,result_note,done_slack_ts,approver_slack_id,approver_note,decision_slack_ts,impl_state,impl_branch,impl_summary,impl_run_url,impl_attempts,impl_started_at,preview_url,feedback_log,last_reply_ts,last_nag_at,nag_count,tested_by,tested_at',
  // video_url, video_expired_at: supabase-report-videos.sql (report 644).
  site_issues: 'id,category,title,message,url,dataset,user_id,user_name,created_at,screenshot_url,console_log,video_url,video_expired_at',
  user_groups: 'id,name,description,color,created_at,created_by',
  user_group_members: 'id,group_id,user_id,added_at,added_by',
  chat_messages: 'id,user_id,name,rank,text,created_at,dataset,notification_id,reply_to',
  // Emoji reactions on chat messages. Public, like the messages themselves.
  chat_reactions: 'id,message_id,user_id,name,emoji,created_at',
  // A player's own app settings (toolbar, mutes, dataset start views), so
  // they follow the account across computers. Private: owner only, even for
  // admins.
  user_settings: 'user_id,settings,updated_at',
  // A player's autosaved viewer state per dataset. Private: owner only.
  user_views: 'user_id,dataset,state,updated_at',
  // The connectome.quest blog. Anyone reads published posts; only the people
  // listed in blog_authors read drafts or write (ctx.isBlogAuthor).
  blog_posts: 'id,slug,title,summary,body,cover_url,status,author_id,author_name,published_at,created_at,updated_at',
  // Who may write for the blog. You can see your own row; admins see all.
  blog_authors: 'user_id,added_at',
  // Instructions the lab edits in the game (supabase-site-texts.sql). Anyone
  // reads; admins write. A key with no row shows the text in the code.
  site_texts: 'key,body,updated_by,updated_by_name,updated_at',
  // Time on each tutorial box (supabase-tutorial-step-events.sql, Ames
  // 2026-10-29). Admins read; any signed in player adds their own rows.
  tutorial_step_events: 'id,user_id,tutorial,step,box,item,seconds,left_by,help,build,run,created_at',
  // Per box, across everyone (a view over the rows above). Admins only.
  tutorial_step_stats: 'tutorial,step,last_box,n,players,median_s,p90_s,help_rate,closes',
  // The Access page (supabase-access-hub.sql, Ames 2026-11-09). Admins only.
  access_hub_people: 'email,user_id,name,username,request_id,asked_at,from_site,gave_email,ew_name,ew_rank,found_us,their_note,pilot_enabled,let_in_at,from_list,joined_at,tutorial_active,tutorial_at,tutorials,first_edit_at,last_edit_at,edits,last_dataset,edits_30d,cells,cells_30d,chats,chats_30d,help_asked,help_answered_for,help_asked_30d,help_given,help_given_30d,is_admin,invited_at,invited_for,invited_role,invited_as,ew_name_set_at,ew_email',
  access_hub_recent_edits: 'user_id,at,dataset,operation,success',
  access_hub_player_datasets: 'user_id,dataset,edits,cells,chats,last_edit_at',
  access_hub_activity: 'dataset,edits,editors,cells,finishers,chats,chatters',
  access_hub_tutorials: 'user_id,tutorial,last_step,last_left,last_at,done_at',
  // Each admin edit of an in-game text, before and after, so Ames's note can put it back
  // (supabase-site-text-edits.sql, Ames 2026-11-09). Admins read; only the server writes.
  site_text_edits: 'id,key,old_body,new_body,editor_name,created_at',
  // Time in Pyr for team members, a day and an area a row (supabase-team-time.sql). Admins only.
  team_time_days: 'user_id,name,day,area,dataset,active_min,open_min,last_at',
};
const writable = {
  users: 'display_name,username,flag,bio,favorite_badge,avatar_json,avatar_thumbnail_url,avatar_coins_spent,avatar_updated_at,tutorial_active,tutorial_1_step,tutorial_2_step,tutorial_3_step,last_edit_at,updated_at,total_edits,total_merges,total_splits,cells_completed,current_streak,longest_streak,total_annotations,favorite_badges,favorite_badges_bronze,trophy_order,dataset_order',
  working_links: 'title,note,starred,url,dataset,position_x,position_y,position_z,visible_segments,is_public,shared_group_id,updated_at,screenshot_url',
  // Identity and time are set below from the verified sign-in. The one field
  // kept from the client is the dataset it has open, checked there as a tag.
  chat_presence: 'last_seen_at,dataset,area,active',
  notification_reads: 'notification_id,dismissed,dismissed_at',
  user_groups: 'name,description,color',
  user_group_members: 'group_id,user_id',
  site_issues: 'category,title,message,url,dataset,screenshot_url,console_log,video_url',
  chat_messages: 'text,dataset,notification_id,reply_to',
  chat_reactions: 'message_id,emoji',
  user_settings: 'settings,updated_at',
  user_views: 'dataset,state,updated_at',
  blog_posts: 'slug,title,summary,body,cover_url,status,published_at',
  site_texts: 'key,body',
  tutorial_step_events: 'tutorial,step,box,item,seconds,left_by,help,build,run',
};
const LEFT_BY = new Set(['next', 'back', 'close', 'auto', 'other']);
function authorizeData(input, ctx) {
  const {table} = input;
  if (!Object.hasOwn(columns, table)) fail(400, 'Unsupported table');
  const method = String(input.method || 'GET').toUpperCase();
  if (!['GET','HEAD','POST','PATCH','DELETE'].includes(method)) fail(405, 'Unsupported method');
  const read = method === 'GET' || method === 'HEAD';
  const query = new URLSearchParams(String(input.query || ''));
  if (query.toString().length > 12000) fail(400, 'Query too large');
  // PostgREST clients attach a columns hint for bulk inserts. Derive columns
  // from our sanitized body instead of trusting or forwarding that hint.
  query.delete('columns');
  const allowedColumns = new Set(columns[table].split(','));
  for (const [key,value] of query) {
    if (!['select','order','limit','offset','or','and','on_conflict'].includes(key) && !allowedColumns.has(key)) fail(400, 'Unsupported filter');
    if (value.length > 4096) fail(400, 'Filter too large');
  }
  let select = query.get('select') || '*';
  const adminMemberProjection = ctx.isAdmin && table === 'user_group_members' && select === 'user_id,added_at,users!user_group_members_user_id_fkey(display_name,middleauth_email)';
  if (!adminMemberProjection && select !== '*' && select.split(',').some(c => !allowedColumns.has(c))) fail(400, 'Unsupported projection');
  // Never merge caller-controlled logical syntax into an authorization expression.
  // Existing simple filters and OR searches still narrow these mandatory scopes.
  query.delete('and');
  const scope = (...clauses) => query.set('and', '('+clauses.join(',')+')');
  const me = ctx.me;
  const groups = (ctx.groups || []).map(String).filter(x => /^\d+$/.test(x));
  const own = () => { if (!me || !UUID.test(me.id)) fail(401, 'Sign in to EyeWire II first.'); return me.id; };
  const admin = () => { if (!ctx.isAdmin) fail(403, 'Admins only'); };
  if (read) {
    const limit = Number(query.get('limit') ?? 500);
    if (!Number.isInteger(limit) || limit < 0 || limit > 500) fail(400, 'Invalid limit');
    query.set('limit', String(limit));
    if (table === 'users' && !ctx.isAdmin) {
      if (select.includes('middleauth_email') || query.toString().includes('middleauth_email')) {
        if (!ctx.who) fail(401, 'Sign in to EyeWire II first.');
        scope(me ? 'id.eq.'+own() : 'id.is.null');
      }
      if (select === '*') select = PUBLIC_USER_COLUMNS;
    } else if (table === 'admins' && !ctx.isAdmin) {
      // Supports the existing maybeSingle admin-status check without exposing addresses.
      scope('id.is.null');
    } else if (table === 'feedback_triage' || table === 'tutorial_step_events' || table === 'tutorial_step_stats' || table === 'access_hub_people' || table === 'access_hub_activity' || table === 'access_hub_recent_edits' || table === 'access_hub_player_datasets' || table === 'access_hub_tutorials' || table === 'site_text_edits' || table === 'team_time_days') {
      admin();
    } else if (table === 'site_issues' && !ctx.isAdmin) {
      scope('user_id.eq.'+own());
    } else if (table === 'notification_reads' || table === 'user_settings' || table === 'user_views') {
      scope('user_id.eq.'+own());
    } else if (table === 'notifications' && !ctx.isAdmin) {
      const targets = ['target_type.eq.all'];
      if (me) targets.push(`and(target_type.eq.user,target_id.eq.${own()})`);
      if (groups.length) targets.push(`and(target_type.eq.group,target_id.in.(${groups.join(',')}))`);
      // "Stop sending at" stops a notification reaching anyone new; a player
      // who already has it asks for it by id and still gets it (2026-10-10).
      // Who it was meant for and when it was sent are checked either way.
      const byId = /^(?:eq\.\d+|in\.\(\d+(?:,\d+){0,199}\))$/.test(query.get('id') || '');
      scope(`or(${targets.join(',')})`, 'send_at.lte.'+ctx.now, ...(byId ? [] : [`or(expires_at.is.null,expires_at.gt.${ctx.now})`]));
    } else if (table === 'blog_posts' && !ctx.isBlogAuthor) {
      scope('status.eq.published');
    } else if (table === 'blog_authors' && !ctx.isAdmin) {
      scope(me ? 'user_id.eq.'+own() : 'user_id.is.null');
    } else if (table === 'working_links' && !ctx.isAdmin) {
      const visible = ['is_public.eq.true'];
      if (me) visible.push('user_id.eq.'+own());
      if (groups.length) visible.push(`shared_group_id.in.(${groups.join(',')})`);
      scope('or('+visible.join(',')+')');
    }
    query.set('select', select);
    query.delete('on_conflict');
    return {table,method,query,body:undefined};
  }
  if (!Object.hasOwn(writable, table)) fail(403, 'Use the verified action for this change.');
  if (['user_groups','user_group_members'].includes(table)) admin();
  else if (!(table === 'users' && method === 'POST' && ctx.who?.email)) own();
  if (table === 'site_issues' && method !== 'POST') admin();
  if (table === 'tutorial_step_events' && method !== 'POST') fail(403, 'This record is append only.');
  // Site texts: admins save (an upsert by key) or delete (back to the code's text).
  if (table === 'site_texts') {
    admin();
    if (method === 'PATCH') fail(405, 'Save the whole text.');
    if (method === 'DELETE' && !/^eq\.[a-z0-9_.-]{1,64}$/.test(query.get('key') || '')) fail(400, 'A text key is required.');
  }
  if (table === 'blog_posts') {
    if (!ctx.isBlogAuthor) fail(403, 'Only blog authors can write posts.');
    if (method !== 'POST' && !/^eq\.\d+$/.test(query.get('id') || '')) fail(400, 'A post id is required.');
  }
  if (table === 'chat_messages' && method !== 'POST') {
    if (!query.has('id')) fail(400,'A message id is required.');
    // Anyone may delete a message they wrote; only admins delete others' or edit.
    if (method === 'DELETE' && !ctx.isAdmin) scope('user_id.eq.'+own());
    else admin();
  }
  if (table === 'chat_reactions') {
    // Add your own reaction, or remove one of your own. Never edit.
    if (method === 'PATCH') fail(405, 'Reactions cannot be edited.');
    if (method === 'DELETE') {
      if (!query.has('message_id') || !query.has('emoji')) fail(400, 'A message and emoji are required.');
      scope('user_id.eq.'+own());
    }
  }
  if (table === 'chat_presence') {
    // Heartbeat upsert on the owner's own row, or DELETE of it on leave.
    if (method === 'PATCH') fail(405, 'Use the heartbeat.');
    if (method === 'POST' && query.get('on_conflict') !== 'user_id') fail(400, 'Unsupported conflict target');
    if (method === 'DELETE') scope('user_id.eq.'+own());
  }
  if (table === 'users') {
    if (method === 'DELETE') fail(403, 'Profile deletion is not supported here.');
    if (method !== 'POST') scope('id.eq.'+own());
    else if (!ctx.who?.email) fail(401, 'Verified identity required.');
  } else if (['working_links','notification_reads','user_settings','user_views'].includes(table)) scope('user_id.eq.'+own());
  if (table === 'user_settings' && method === 'DELETE') fail(405, 'Settings are replaced, not deleted.');
  const validConflict = (table === 'notification_reads' && query.get('on_conflict') === 'notification_id,user_id') ||
    (table === 'user_settings' && query.get('on_conflict') === 'user_id') ||
    (table === 'user_views' && query.get('on_conflict') === 'user_id,dataset') ||
    (table === 'chat_presence' && query.get('on_conflict') === 'user_id') ||
    (table === 'site_texts' && query.get('on_conflict') === 'key') ||
    (table === 'user_group_members' && ctx.isAdmin && query.get('on_conflict') === 'group_id,user_id');
  if (query.has('on_conflict') && !validConflict) fail(400, 'Unsupported conflict target');
  if (method === 'DELETE') return {table,method,query};
  const values = Array.isArray(input.body) ? input.body : [input.body];
  if (!values.length || values.length > 100) fail(400, 'Invalid row count');
  const fields = new Set(writable[table].split(','));
  const rows = values.map(value => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Invalid row');
    const row = Object.fromEntries(Object.entries(value).filter(([k]) => fields.has(k)));
    if (table === 'users') {
      if (typeof row.display_name === 'string' && /^(nurro|admin|administrator|moderator|staff)$/i.test(row.display_name.trim()) && !ctx.isAdmin) fail(400, 'That display name is reserved.');
      if (method === 'POST') {
        row.middleauth_email = ctx.who.email; row.cave_user_id = ctx.who.caveId || null;
        // A new profile starts at zero. Creating one is open to any signed in
        // person, so it must not be a way to arrive with a total.
        for (const field of ['total_edits','total_merges','total_splits','cells_completed','current_streak','longest_streak','last_edit_date','total_annotations']) delete row[field];
      }
      else if ('cave_user_id' in value) row.cave_user_id = ctx.who.caveId || null;
      // Compatibility: own counters remain client-reported until CAVE-authoritative
      // reconciliation is available. They can never be written for another user.
      if ('favorite_badges' in row) {
        const f = row.favorite_badges;
        if (!Array.isArray(f) || f.length > 5 || f.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(x))) fail(400, 'Invalid favorites');
      }
      // Bronze favorites: a second, longer strip (Ames 2026-10-09).
      if ('favorite_badges_bronze' in row) {
        const f = row.favorite_badges_bronze;
        if (!Array.isArray(f) || f.length > 10 || f.some(x => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(x))) fail(400, 'Invalid favorites');
      }
      // The order a player keeps their Trophy Case sections in.
      if ('trophy_order' in row) {
        const f = row.trophy_order;
        // Competitions (2026-11-04) and Quests (2026-12-05) are sections too:
        // without them here every reorder was refused once Competitions came.
        const known = ['competitions', 'cells', 'editor', 'quests', 'loyalty', 'special'];
        if (!Array.isArray(f) || f.length > known.length || new Set(f).size !== f.length || f.some(x => !known.includes(x))) fail(400, 'Invalid order');
      }
      // The order of a player's Datasets Unlocked emblems (Ames 2026-11-20).
      if ('dataset_order' in row) {
        const f = row.dataset_order;
        if (!Array.isArray(f) || f.length > 20 || new Set(f).size !== f.length || f.some(x => typeof x !== 'string' || !/^[a-z0-9_]{1,60}$/.test(x))) fail(400, 'Invalid order');
      }
      for (const field of ['total_edits','total_merges','total_splits','cells_completed','current_streak','longest_streak','total_annotations']) {
        if (field in row && (!Number.isSafeInteger(row[field]) || row[field]<0 || row[field]>1000000000)) fail(400,'Invalid counter');
      }
    }
    if (['working_links','notification_reads','user_settings','user_views'].includes(table)) row.user_id = own();
    if (table === 'user_views') {
      if (typeof row.dataset !== 'string' || !/^[A-Za-z0-9_.-]{1,100}$/.test(row.dataset)) fail(400, 'Invalid dataset.');
      const st = row.state;
      if (!st || typeof st !== 'object' || Array.isArray(st)) fail(400, 'A view must be a viewer state object.');
      if (JSON.stringify(st).length > 240 * 1024) fail(413, 'This view is too large to autosave.');
      row.updated_at = ctx.now;
    }
    if (table === 'blog_posts') {
      const text = (k, max, required) => {
        if (row[k] == null) { if (required && method === 'POST') fail(400, `A post needs a ${k}.`); return; }
        if (typeof row[k] !== 'string' || row[k].length > max || (required && !row[k].trim())) fail(400, `Invalid ${k}.`);
      };
      text('title', 160, true); text('summary', 400, false); text('body', 100000, true); text('slug', 80, true);
      if (row.slug != null && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(row.slug)) fail(400, 'The address may use lowercase letters, numbers and hyphens.');
      if (row.cover_url != null && row.cover_url !== '' &&
          (typeof row.cover_url !== 'string' || row.cover_url.length > 1024 ||
           !(row.cover_url.startsWith(OWN_STORAGE) || row.cover_url.startsWith(SITE_ASSETS)))) {
        fail(400, 'Images must be uploaded through EyeWire II.');
      }
      if (row.cover_url === '') row.cover_url = null;
      if (row.status != null && !['draft', 'published'].includes(row.status)) fail(400, 'Invalid status.');
      // Publishing stamps the time, unless the post already has an earlier one
      // (editing a published post keeps its date). Never a future date.
      if (row.status === 'published') {
        const t = Date.parse(row.published_at);
        row.published_at = Number.isFinite(t) && t <= Date.parse(ctx.now) ? new Date(t).toISOString() : ctx.now;
      } else delete row.published_at;
      if (method === 'POST') { row.author_id = own(); row.author_name = me.display_name || me.username || 'EyeWire team'; row.status = row.status || 'draft'; }
      row.updated_at = ctx.now;
    }
    if (table === 'user_settings') {
      const s = row.settings;
      if (!s || typeof s !== 'object' || Array.isArray(s)) fail(400, 'Settings must be an object.');
      if (JSON.stringify(s).length > 32 * 1024) fail(413, 'Settings are too large.');
      row.updated_at = ctx.now;
    }
    if (table === 'site_texts') {
      if (typeof row.key !== 'string' || !/^[a-z0-9_.-]{1,64}$/.test(row.key)) fail(400, 'Invalid text key.');
      if (typeof row.body !== 'string' || row.body.length > 20000) fail(400, 'A text must be under 20000 characters.');
      row.updated_by = own(); row.updated_by_name = me.display_name || me.username || 'Admin'; row.updated_at = ctx.now;
    }
    if (table === 'site_issues') {
      row.user_id=own(); row.user_name=me.display_name || 'Player';
      if (row.console_log != null && (typeof row.console_log !== 'string' || row.console_log.length > 40000)) fail(400, 'Console log too large.');
      if (row.title != null && (typeof row.title !== 'string' || row.title.length > 120)) fail(400, 'Title too long.');
      // A screen recording, uploaded through ewSecureUpload (kind help-video) only.
      if (row.video_url != null && (typeof row.video_url !== 'string' || row.video_url.length > 1024 ||
          !/^admin-uploads\/help-videos\/[a-f0-9]{24}\/[a-f0-9-]{36}\.(webm|mp4)$/.test(row.video_url.startsWith(OWN_STORAGE) ? row.video_url.slice(OWN_STORAGE.length) : ''))) {
        fail(400, 'Videos must be uploaded through Pyr.');
      }
    }
    if (table === 'chat_messages') {
      if (typeof row.text !== 'string' || !row.text.trim() || row.text.length > 5000) fail(400,'Message must contain 1–5000 characters.');
      if (row.notification_id != null && !ctx.isAdmin) fail(403,'Official announcements require an admin.');
      if (row.reply_to != null && (typeof row.reply_to !== 'string' || !UUID.test(row.reply_to))) fail(400,'Unknown message to reply to.');
      row.name=me.username || me.display_name || 'Player'; // The rank is the server's: 'admin'; 'eyewirer' with production access;
      // 'explorer' when CAVE says there is none; 'player' when it is not known.
      row.rank=ctx.isAdmin?'admin':RESEARCHERS.has(String(me && me.id).toLowerCase())?'researcher':ctx.production===true?'eyewirer':ctx.production===false?'explorer':'player'; row.user_id=own();
      row.dataset=typeof row.dataset==='string'?row.dataset.slice(0,128):null;
    }
    if (table === 'working_links' && row.shared_group_id != null && !ctx.isAdmin && !groups.includes(String(row.shared_group_id))) fail(403, 'You are not a member of that group.');
    if (table === 'working_links' && 'url' in row && !/^https:\/\//i.test(String(row.url))) fail(400, 'Saved links must use HTTPS.');
    if (table === 'working_links' && row.screenshot_url != null &&
        (typeof row.screenshot_url !== 'string' || !row.screenshot_url.startsWith(OWN_STORAGE) || row.screenshot_url.length > 1024)) {
      fail(400, 'Screenshots must be uploaded through EyeWire II.');
    }
    if (table === 'chat_reactions') {
      if (typeof row.message_id !== 'string' || !UUID.test(row.message_id)) fail(400, 'Unknown message.');
      if (!REACTION_EMOJI.has(row.emoji)) fail(400, 'Unsupported reaction.');
      row.user_id = own(); row.name = me.username || me.display_name || 'Player';
    }
    if (table === 'chat_presence') {
      // Identity and time are the server's; the client only says "I'm here".
      // The one thing it may add is which dataset it has open, shown beside
      // the name in the online list (Krzysztof Kruk 2026-10-11): a plain tag.
      const dataset = typeof row.dataset === 'string' && /^[A-Za-z0-9_]{1,48}$/.test(row.dataset) ? row.dataset : null;
      // Time in Pyr (supabase-team-time.sql): which part of Pyr is on screen
      // and whether the player used it lately. Plain tags only.
      const area = typeof row.area === 'string' && /^[a-z_]{1,24}$/.test(row.area) ? row.area : null;
      const active = row.active === true;
      for (const k of Object.keys(row)) delete row[k];
      row.user_id = own(); row.name = me.username || me.display_name || 'Player'; row.last_seen_at = ctx.now;
      if (dataset) row.dataset = dataset;
      if (area) { row.area = area; row.active = active; }
    }
    if (table === 'tutorial_step_events') {
      const int = (k, lo, hi) => { const v = Number(row[k]); if (!Number.isInteger(v) || v < lo || v > hi) fail(400, `Invalid ${k}.`); row[k] = v; };
      int('tutorial', 1, 50); int('step', 0, 200); int('seconds', 0, 3600); int('help', 0, 50);
      if (!LEFT_BY.has(row.left_by)) fail(400, 'Invalid left_by.');
      for (const [k, max] of [['box', 120], ['item', 80], ['build', 40], ['run', 40]]) {
        if (row[k] == null) { row[k] = null; continue; }
        if (typeof row[k] !== 'string') fail(400, `Invalid ${k}.`);
        row[k] = row[k].slice(0, max);
      }
      row.user_id = own();
    }
    if (table === 'user_groups' && method === 'POST') row.created_by = own();
    if (table === 'user_group_members' && method === 'POST') row.added_by = own();
    if (!Object.keys(row).length) fail(400, 'No permitted fields');
    return row;
  });
  query.set('select', select);
  return {table,method,query,body:Array.isArray(input.body) ? rows : rows[0]};
}
/**
 * Editing your own profile identity (username, display name, flag, bio,
 * avatar) is not pilot gameplay: any signed in player may do it. The pilot
 * gate still covers everything else, including the client-reported stats on
 * the same row. Ownership is enforced by authorizeData (id = own row).
 */
const PERSONAL_PROFILE_FIELDS = new Set(['username','display_name','flag','bio','favorite_badge','favorite_badges','favorite_badges_bronze','trophy_order','dataset_order','avatar_json',
  'avatar_thumbnail_url','avatar_coins_spent','avatar_updated_at','updated_at']);
function isPersonalProfileEdit(input) {
  if (!input || input.table !== 'users' || String(input.method || '').toUpperCase() !== 'PATCH') return false;
  const rows = Array.isArray(input.body) ? input.body : [input.body];
  return rows.length === 1 && rows[0] && typeof rows[0] === 'object'
    && Object.keys(rows[0]).length > 0 && Object.keys(rows[0]).every(k => PERSONAL_PROFILE_FIELDS.has(k));
}
module.exports={authorizeData,isPersonalProfileEdit,PUBLIC_USER_COLUMNS,RESEARCHERS};
