/* ============================================================
   NearMe — Store (Supabase Backend)
   All CRUD operations talk to Supabase Postgres + Realtime
   ============================================================ */

import { supabase } from './supabase.js';

/* ============================================================
   Activities
   ============================================================ */

/**
 * Fetch all activities with host username & participant count.
 */
export async function fetchActivities() {
  const { data, error } = await supabase
    .from('activities')
    .select(`
      *,
      host:profiles!host_id ( id, username, avatar_color ),
      participants ( id, user_id, profiles:profiles!user_id ( id, username, avatar_color ) ),
      comments ( id )
    `)
    .order('created_at', { ascending: false });

  if (error) throw error;

  // Transform to app-friendly shape
  return (data || []).map(transformActivity);
}

/**
 * Fetch a single activity with full details (participants + comments).
 */
export async function fetchActivity(activityId) {
  const { data, error } = await supabase
    .from('activities')
    .select(`
      *,
      host:profiles!host_id ( id, username, avatar_color ),
      participants ( id, user_id, joined_at, profiles:profiles!user_id ( id, username, avatar_color ) ),
      comments ( id, body, created_at, user_id, profiles:profiles!user_id ( id, username, avatar_color ) )
    `)
    .eq('id', activityId)
    .single();

  if (error) throw error;
  return transformActivity(data);
}

/**
 * Create a new activity. Returns the inserted row.
 */
export async function createActivity({ category, title, description, date, time, maxParticipants, lat, lng, locationName, hostId }) {
  const { data, error } = await supabase
    .from('activities')
    .insert({
      host_id: hostId,
      category,
      title,
      description: description || '',
      activity_date: date,
      activity_time: time,
      max_participants: maxParticipants || null,
      lat,
      lng,
      location_name: locationName || null,
    })
    .select(`
      *,
      host:profiles!host_id ( id, username, avatar_color ),
      participants ( id, user_id, profiles:profiles!user_id ( id, username, avatar_color ) ),
      comments ( id )
    `)
    .single();

  if (error) throw error;

  // Auto-join as participant (the host)
  await joinActivity(data.id, hostId);

  return transformActivity(data);
}

/**
 * Delete an activity (host only — enforced by RLS).
 */
export async function deleteActivity(activityId) {
  const { error } = await supabase
    .from('activities')
    .delete()
    .eq('id', activityId);
  if (error) throw error;
}

/* ============================================================
   Participants
   ============================================================ */

/**
 * Join an activity.
 */
export async function joinActivity(activityId, userId) {
  const { error } = await supabase
    .from('participants')
    .upsert({ activity_id: activityId, user_id: userId }, { onConflict: 'activity_id,user_id' });
  if (error) throw error;
}

/**
 * Leave an activity.
 */
export async function leaveActivity(activityId, userId) {
  const { error } = await supabase
    .from('participants')
    .delete()
    .eq('activity_id', activityId)
    .eq('user_id', userId);
  if (error) throw error;
}

/* ============================================================
   Comments
   ============================================================ */

/**
 * Post a comment on an activity.
 */
export async function addComment(activityId, userId, body) {
  const { data, error } = await supabase
    .from('comments')
    .insert({ activity_id: activityId, user_id: userId, body })
    .select(`
      id, body, created_at, user_id,
      profiles:profiles!user_id ( id, username, avatar_color )
    `)
    .single();
  if (error) throw error;
  return transformComment(data);
}

/**
 * Fetch comments for an activity.
 */
export async function fetchComments(activityId) {
  const { data, error } = await supabase
    .from('comments')
    .select(`
      id, body, created_at, user_id,
      profiles:profiles!user_id ( id, username, avatar_color )
    `)
    .eq('activity_id', activityId)
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data || []).map(transformComment);
}

/* ============================================================
   Realtime Subscriptions
   ============================================================ */

/**
 * Subscribe to changes on activities, participants, and comments.
 * Calls onUpdate() whenever anything changes.
 */
export function subscribeToChanges(onUpdate) {
  const channel = supabase
    .channel('nearme-realtime')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'activities' }, () => onUpdate('activities'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'participants' }, () => onUpdate('participants'))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'comments' }, () => onUpdate('comments'))
    .subscribe();

  return () => supabase.removeChannel(channel);
}

/* ============================================================
   Transformers — normalize Supabase rows into app shapes
   ============================================================ */

function transformActivity(row) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    description: row.description,
    host: row.host?.username || 'Unknown',
    hostId: row.host_id,
    hostColor: row.host?.avatar_color || '#6C5CE7',
    date: row.activity_date,
    time: row.activity_time,
    maxParticipants: row.max_participants,
    lat: row.lat,
    lng: row.lng,
    locationName: row.location_name,
    createdAt: row.created_at,
    participants: (row.participants || []).map(p => ({
      userId: p.user_id,
      username: p.profiles?.username || 'Unknown',
      avatarColor: p.profiles?.avatar_color || '#6C5CE7',
    })),
    commentCount: Array.isArray(row.comments) ? row.comments.length : 0,
    // Full comments only fetched for detail view
    comments: Array.isArray(row.comments) && row.comments[0]?.body !== undefined
      ? row.comments.map(transformComment)
      : [],
  };
}

function transformComment(c) {
  return {
    id: c.id,
    userId: c.user_id,
    author: c.profiles?.username || 'Unknown',
    authorColor: c.profiles?.avatar_color || '#6C5CE7',
    text: c.body,
    time: new Date(c.created_at).getTime(),
  };
}
